import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Posting, type WorkOrder } from "@proply/contracts/maintenance"
import {
  Database,
  maintenancePostings,
  complianceEvents,
  complianceProgrammes,
  eq,
  and,
} from "@proply/db"
import {
  postMaintenanceInvoice,
  adjustMaintenanceRecharge,
  disputeMaintenanceRecharge,
} from "../accounting"
import { londonDate } from "../appraisal/domain/dates"
import { Ids } from "../platform"
import {
  budget,
  checkSupplier,
  fail,
  forbidden,
  note,
  payable,
  price,
  setOrder,
  type Repair,
} from "./domain"
import type { Action } from "./dispatch"
import { getSupplier } from "./registry"
import { attach, finance, lock, manager, publish, scopeOf, task, type Principal } from "./store"
import { orderFor } from "./work"

type Bill = Action<"invoice" | "approveInvoice" | "returnInvoice" | "dispute" | "resolve">
const record = Effect.fn("Repair.posting")(function* (
  p: Principal,
  i: Repair,
  o: WorkOrder,
  input: Posting,
  at: Date,
  accountingId: string,
  tenantInvoiceId: string | null,
) {
  const db = yield* Database
  const state = yield* Schema.encodeEffect(Posting)(input).pipe(
    Effect.mapError(() => fail("Check the posting details.", "INVALID")),
  )
  const rows = yield* db
    .insert(maintenancePostings)
    .values({
      ...scopeOf(p),
      id: input.idempotencyKey,
      issueId: i.id,
      workOrderId: o.id,
      tenancyId: i.target.terms.tenancyId,
      contractorId: o.contractorId,
      invoiceNumber: "supplierInvoiceNumber" in input ? input.supplierInvoiceNumber : null,
      actorId: p.actorId,
      state,
      tenantPence: "tenantPence" in input ? input.tenantPence : input.creditPence,
      postedAt: at,
      accountingId,
      tenantInvoiceId,
    })
    .onConflictDoNothing()
    .returning()
    .pipe(Effect.orDie)
  if (!rows.length) return yield* fail("This supplier invoice has already been posted.", "CONFLICT")
})
const accountingFailure = (e: { message: string }) => fail(e.message, "CONFLICT")
export const billing = Effect.fn("Repair.billing")(function* (
  p: Principal,
  i: Repair,
  c: Bill,
  at: Date,
  staff?: StaffActor,
) {
  const o = yield* orderFor(i, p, c.orderId)
  const t = i.target.terms
  if (c["_tag"] === "invoice") {
    if (!staff && p.role !== "contractor") return yield* forbidden()
    if (o.status !== "confirmed" || o.warranty || o.invoice)
      return yield* fail("Verify the work before submitting an invoice.")
    if (c.file.mediaType !== "application/pdf")
      return yield* fail("Attach the supplier invoice PDF.")
    const number = c.number.trim().toUpperCase()
    const amounts = price(c.lines, o.allocation, t.markupBps)
    if (!amounts || payable(amounts) > o.authorisedLimitPence || budget(amounts) > o.committedPence)
      return yield* fail("The invoice exceeds the approved spend.")
    const document = yield* attach(p, { issueId: i.id }, c.file)
    setOrder(i, {
      ...o,
      status: "invoice_submitted",
      invoice: {
        number,
        amounts,
        document,
        postingId: null,
        tenantInvoiceId: null,
        dispute: null,
        creditPence: 0,
        pendingAction: null,
      },
    })
    yield* task(
      p,
      i.id,
      "invoice:" + o.id + ":" + i.version,
      "Check supplier invoice for " + o.reference,
      false,
    )
    return
  }
  const invoice = o.invoice
  if (!invoice) return yield* fail("Submit a supplier invoice first.")
  if (c["_tag"] === "returnInvoice") {
    if (!finance(p) || o.status !== "invoice_submitted") return yield* forbidden()
    setOrder(i, { ...o, status: "confirmed", invoice: null })
    note(i, at, "contractor_visible", c.reason, o.contractorId)
    return
  }
  const a = invoice.amounts
  if (t.tenancyId && a.tenantPence) yield* lock("recharge:" + t.tenancyId)
  if (c["_tag"] === "approveInvoice") {
    if (!staff || !finance(p)) return yield* forbidden()
    if (o.status !== "invoice_submitted")
      return yield* fail("Check the invoice status before approval.")
    if (i.source === "compliance" && i.sourceId.endsWith(":planned")) {
      const eventId = /^compliance:([^:]+):planned$/.exec(i.sourceId)?.[1]
      if (!eventId) return yield* fail("Check the planned compliance reference.")
      const db = yield* Database
      const e = complianceEvents,
        programme = complianceProgrammes
      const [review] = yield* db
        .select({ status: e.status, propertyId: programme.propertyId, blockId: programme.blockId })
        .from(e)
        .innerJoin(programme, eq(programme.id, e.programmeId))
        .where(
          and(
            eq(e.id, eventId),
            eq(programme.organisationId, p.organisationId),
            eq(programme.branchId, p.branchId),
          ),
        )
        .for("share")
        .pipe(Effect.orDie)
      if (
        !review ||
        review.propertyId !== i.target.propertyId ||
        review.blockId !== i.target.blockId ||
        !["complete", "completed_remedials_raised"].includes(review.status)
      )
        return yield* fail("Complete the compliance review before approving this invoice.")
    }
    const supplier = yield* getSupplier(p, o.contractorId)
    yield* checkSupplier(i, supplier, o.trade, at)
    const input = {
      branchId: i.branchId,
      propertyId: i.target.propertyId,
      blockId: i.target.blockId,
      tenancyId: t.tenancyId,
      landlordId: t.landlordId,
      workOrderId: o.id,
      contractorId: o.contractorId,
      supplierInvoiceNumber: invoice.number,
      documentId: invoice.document.id,
      idempotencyKey: "wf06:" + o.id,
      entryDate: londonDate(at),
      costCodeId: o.allocation.costCodeId,
      netPence: BigInt(a.netPence),
      vatPence: BigInt(a.vatPence),
      landlordPence: BigInt(a.landlordPence - a.markupNetPence - a.markupVatPence),
      tenantPence: BigInt(a.tenantPence),
      agencyPence: BigInt(a.agencyPence),
      blockPence: BigInt(a.blockPence),
      markupNetPence: BigInt(a.markupNetPence),
      markupVatPence: BigInt(a.markupVatPence),
    }
    const posted = yield* postMaintenanceInvoice(staff, input).pipe(
      Effect.mapError(accountingFailure),
    )
    if (a.tenantPence && !posted.tenantInvoiceId)
      return yield* fail("Missing recharge invoice.", "UNAVAILABLE")
    yield* record(p, i, o, input, at, posted.id, posted.tenantInvoiceId)
    setOrder(i, {
      ...o,
      status: "invoiced",
      invoice: { ...invoice, postingId: posted.id, tenantInvoiceId: posted.tenantInvoiceId },
    })
    yield* publish(p, i.id, "maintenance.work_order.invoiced")
    if (a.tenantPence) {
      yield* publish(p, i.id, "maintenance.tenant_recharge.created")
      note(i, at, "tenant_visible", "A repair charge is ready for review.")
    }
    if (a.landlordPence) note(i, at, "landlord_visible", "The repair invoice has been posted.")
    return
  }
  if (!invoice.tenantInvoiceId || !t.tenancyId || o.status !== "invoiced")
    return yield* fail("No tenant recharge exists.")
  if (c["_tag"] === "dispute") {
    if (invoice.dispute || !(p.role === "tenant" || finance(p))) return yield* forbidden()
    if (c.evidence) i.files = [...i.files, yield* attach(p, { issueId: i.id }, c.evidence)]
    note(i, at, "internal", "Recharge disputed for " + o.reference + ". " + c.reason)
  } else {
    if (!manager(p) || invoice.dispute !== "disputed") return yield* forbidden()
    if (c.action === "reduced" && (c.creditPence <= 0 || c.creditPence >= a.tenantPence))
      return yield* fail("Enter a partial credit.")
  }
  const action = c["_tag"] === "dispute" ? "disputed" : c.action
  const creditPence =
    c["_tag"] === "dispute" || c.action === "upheld"
      ? 0
      : c.action === "waived"
        ? a.tenantPence
        : c.creditPence
  const input = {
    branchId: i.branchId,
    tenantInvoiceId: invoice.tenantInvoiceId,
    action,
    creditPence: BigInt(creditPence),
    reason: c.reason.trim(),
    idempotencyKey: yield* (yield* Ids).make("repair"),
  } satisfies Posting
  const posted = staff
    ? yield* adjustMaintenanceRecharge(staff, input).pipe(Effect.mapError(accountingFailure))
    : p.role === "tenant" && p.partyId && c["_tag"] === "dispute"
      ? yield* disputeMaintenanceRecharge({
          ...scopeOf(p),
          partyId: p.partyId,
          tenancyId: t.tenancyId,
          tenantInvoiceId: invoice.tenantInvoiceId,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        }).pipe(Effect.mapError(accountingFailure))
      : yield* forbidden()
  yield* record(p, i, o, input, at, posted.id, invoice.tenantInvoiceId)
  setOrder(i, { ...o, invoice: { ...invoice, creditPence, dispute: action } })
  if (action === "disputed")
    yield* task(p, i.id, "dispute:" + o.id, "Review disputed recharge " + o.reference)
  note(i, at, "tenant_visible", "Recharge decision recorded as " + action + ".")
})
