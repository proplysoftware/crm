import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Inspection, type TenancySnapshot, type Action } from "@proply/contracts/lettings"
import {
  and,
  Database,
  eq,
  inArray,
  lettingInvoices,
  lettingMoveIns,
  sql,
  tenancies,
  tenancyParties,
} from "@proply/db"
import { recordReceipt, remitDeposit } from "../accounting"
import { londonDate } from "../appraisal/domain/dates"
import { encodeStored, now, requireRole } from "../platform"
import { checkoutTenancyKeys, keySetAvailable } from "../viewing"
import { account, activationReadiness } from "./lifecycle"
import { liable } from "./people"
import { retire, schedule, startProtection } from "./reminders"
import {
  blocked,
  conflict,
  corporate,
  invalid,
  link,
  people,
  record,
  stringValue,
  today,
} from "./shared"

type MoveIn = typeof lettingMoveIns.$inferSelect
export const moveInRecord = Effect.fn("Lettings.moveInRecord")(function* (tenancyId: string) {
  return yield* (yield* Database).query.lettingMoveIns
    .findFirst({ where: { tenancyId } })
    .pipe(Effect.orDie)
})

export const openingBills = Effect.fn("Lettings.bills")(function* (
  t: TenancySnapshot,
  m: MoveIn,
  lock = false,
) {
  const db = yield* Database
  const ids = [m.depositInvoiceId, m.rentInvoiceId].flatMap((id) => (id ? [id] : []))
  if (!ids.length) return []
  const q = db
    .select()
    .from(lettingInvoices)
    .where(
      and(
        eq(lettingInvoices.tenancyId, t.id),
        eq(lettingInvoices.branchId, t.branchId),
        eq(lettingInvoices.organisationId, t.organisationId),
        inArray(lettingInvoices.id, ids),
      ),
    )
  return yield* (lock ? q.for("update") : q).pipe(Effect.orDie)
})

const receipt = Effect.fn("Lettings.receipt")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  m: MoveIn,
  action: Action<"recordFunds">,
  key: string,
) {
  const db = yield* Database
  const { kind, payerPartyId, paidOn, amountPence, paymentReference } = action
  const deposit = kind === "deposit"
  const invoiceId = deposit ? m.depositInvoiceId : m.rentInvoiceId
  if (!invoiceId || t.serviceLevel === "let_only")
    return yield* blocked("No agency charge to collect.")
  const bill = (yield* openingBills(t, m, true)).find((i) => i.id === invoiceId)
  if (!bill || bill.status === "cancelled" || bill.balancePence < amountPence)
    return yield* blocked("Check the balance on the opening invoice.")
  if (!deposit && (!t.activatedAt || paidOn < londonDate(new Date(t.activatedAt))))
    return yield* invalid("Record rent only after the signed agreement is confirmed.")
  yield* people(actor, [payerPartyId])
  const thirdParty = !t.parties.some((p) => liable(p) && p.partyId === payerPartyId)
  if (deposit && thirdParty && t.depositPayerPartyId && payerPartyId !== t.depositPayerPartyId)
    return yield* blocked(
      "Review the existing third-party payer before recording another contribution.",
    )
  if (deposit && t.depositReceivedAt && paidOn < londonDate(new Date(t.depositReceivedAt)))
    return yield* invalid("Check the original deposit receipt date.")
  const payment = yield* recordReceipt(actor, {
    ...account(t),
    idempotencyKey: key,
    kind: deposit ? "deposit_receipt" : "rent_receipt",
    paymentDate: paidOn,
    amountPence,
    reference: paymentReference,
    allocations: [{ invoiceId, amountPence }],
  })
  if (deposit && thirdParty)
    yield* db
      .update(tenancies)
      .set({ depositPayerPartyId: payerPartyId })
      .where(eq(tenancies.id, t.id))
      .pipe(Effect.orDie)
  if (deposit && !corporate(t) && !t.depositReceivedAt) yield* startProtection(t, paidOn)
  return yield* record(
    actor,
    t.branchId,
    link("tenancy", t.id),
    "tenancy.funds.received",
    stringValue({ payerPartyId, kind, paymentId: payment.id }),
  )
})

const protect = Effect.fn("Lettings.protect")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  m: MoveIn,
  action: Action<"protectDeposit" | "servePI">,
  key: string,
) {
  const db = yield* Database
  const invoiceId = m.depositInvoiceId
  if (
    !invoiceId ||
    t.depositHeldBy !== "agent" ||
    corporate(t) ||
    !t.depositReceivedAt ||
    !t.tdpDeadlineAt ||
    t.prescribedInfoServedAt ||
    ["none", "deposit_replacement_scheme"].includes(t.tdpScheme)
  )
    return yield* blocked("Confirm the outstanding deposit, receipt and scheme.")
  const pi = action["_tag"] === "servePI"
  const reference = pi ? t.tdpReference : action.tdpReference
  if (!reference || pi !== Boolean(t.depositProtectedAt))
    return yield* blocked("Protect the deposit once before serving prescribed information.")
  if (pi) {
    const required = new Set(t.parties.filter(liable).map((p) => p.partyId))
    if (t.depositPayerPartyId) required.add(t.depositPayerPartyId)
    if (
      required.size !== action.recipients.length ||
      [...required].some((id) => !action.recipients.includes(id))
    )
      return yield* blocked("Serve every tenant and the relevant third-party payer.")
  }
  yield* remitDeposit(actor, {
    branchId: t.branchId,
    idempotencyKey: key,
    invoiceId,
    scheme: t.tdpScheme.startsWith("dps")
      ? "DPS"
      : t.tdpScheme.startsWith("tds")
        ? "TDS"
        : "mydeposits",
    reference,
    insured: t.tdpScheme.endsWith("_insured"),
    informationServed: pi,
  })
  yield* db
    .update(lettingMoveIns)
    .set(
      pi
        ? { piProof: action.evidence, piRecipients: [...action.recipients] }
        : { depositProof: action.evidence },
    )
    .where(eq(lettingMoveIns.tenancyId, t.id))
    .pipe(Effect.orDie)
  if ((yield* today) > t.tdpDeadlineAt)
    yield* db
      .update(tenancies)
      .set({ section21Blocked: true, tdpStatutoryBreach: true })
      .where(eq(tenancies.id, t.id))
      .pipe(Effect.orDie)
  if (pi) yield* retire(t.id, ["protection", "breach"])
  return yield* record(
    actor,
    t.branchId,
    link("tenancy", t.id),
    pi ? "deposit.pi_served" : "deposit.protected",
    invoiceId,
  )
})

const checkIn = Effect.fn("Lettings.checkIn")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  m: MoveIn,
  inspection: typeof Inspection.Type,
) {
  const db = yield* Database
  if (m.keysReleasedAt) return yield* conflict("Keys have already been issued.")
  const {
    date,
    keySetId,
    managementKeyId,
    recipientPartyId,
    inventory,
    readings,
    overrideReason,
    landlordReceipt,
  } = inspection
  if (date !== t.startDate || date !== (yield* today))
    return yield* invalid("Test alarms and hand over keys on the tenancy start date.")
  const { issues, adultPartyIds } = yield* activationReadiness(actor, t)
  if (!adultPartyIds.includes(recipientPartyId))
    issues.push("Release keys to a named adult occupier.")
  if (issues.length) return yield* blocked("Review the move-in checks.", issues)
  if (new Set(readings.map((r) => r.utility)).size !== readings.length)
    return yield* invalid("Enter each utility reading once.")
  const property = { branchId: t.branchId, blockId: null, propertyId: t.propertyId }
  if (t.serviceLevel === "fully_managed") {
    if (!inventory || !readings.length)
      return yield* blocked("Add signed inventory and meter evidence.")
    if (
      !managementKeyId ||
      managementKeyId === keySetId ||
      !(yield* keySetAvailable(actor, { ...property, keySetId: managementKeyId }))
    )
      return yield* blocked("Retain a separate management set at the branch.")
  }
  const bills = yield* openingBills(t, m, true)
  const cleared = (id: string | null, amount: bigint) =>
    bills.some(
      (i) => i.id === id && i.status === "paid" && i.totalPence === amount && i.balancePence === 0n,
    )
  const paid =
    t.serviceLevel === "let_only"
      ? Boolean(landlordReceipt)
      : cleared(m.rentInvoiceId, t.rentPence) &&
        (t.depositPence === 0n || cleared(m.depositInvoiceId, t.depositPence))
  if (!paid && !overrideReason)
    return yield* blocked("Confirm cleared move-in funds or record a manager override.")
  if (overrideReason) yield* requireRole(actor, ["admin", "manager"])
  const { checkoutId } = yield* checkoutTenancyKeys(actor, {
    ...property,
    tenancyId: t.id,
    holderPartyId: recipientPartyId,
    keySetId,
  })
  const stored = yield* encodeStored(Inspection, { table: "letting_move_ins", rowId: t.id })(
    inspection,
  ).pipe(Effect.orDie)
  yield* db
    .update(lettingMoveIns)
    .set({ inspection: stored, keysReleasedAt: yield* now })
    .where(eq(lettingMoveIns.tenancyId, t.id))
    .pipe(Effect.orDie)
  yield* db
    .update(tenancyParties)
    .set({ movedInDate: date })
    .where(
      and(
        eq(tenancyParties.tenancyId, t.id),
        inArray(tenancyParties.role, ["lead_tenant", "tenant", "permitted_occupier"]),
      ),
    )
    .pipe(Effect.orDie)
  yield* retire(t.id, ["check_in"])
  if (readings.length)
    yield* schedule(
      t,
      "utilities",
      date,
      "Notify utility suppliers and confirm opening readings.",
      false,
    )
  return yield* record(
    actor,
    t.branchId,
    link("tenancy", t.id),
    "inspection.completed",
    stringValue({ checkoutId, recipientPartyId, overrideReason, paid }),
  )
})

export const postMoveIn = Effect.fn("Lettings.postMoveIn")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  action: Action<"recordFunds" | "protectDeposit" | "servePI" | "checkIn">,
  key: string,
) {
  const db = yield* Database
  const move = yield* moveInRecord(t.id)
  if (!move?.agreementId) return yield* blocked("The signed move-in record is missing.")
  const result =
    action["_tag"] === "checkIn"
      ? yield* checkIn(actor, t, move, action.inspection)
      : action["_tag"] === "recordFunds"
        ? yield* receipt(actor, t, move, action, key)
        : yield* protect(actor, t, move, action, key)
  yield* db
    .update(tenancies)
    .set({ version: sql`${tenancies.version}+1` })
    .where(and(eq(tenancies.id, t.id), eq(tenancies.version, t.version)))
    .pipe(Effect.orDie)
  return result
})
