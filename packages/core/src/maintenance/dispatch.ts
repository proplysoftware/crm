import { Effect } from "effect"
import type { Issue, Quote, RepairAction, WorkOrder } from "@proply/contracts/maintenance"
import { Database } from "@proply/db"
import { Ids, References } from "../platform"
import {
  active,
  budget,
  checkAllocation,
  checkSupplier,
  committed,
  covered,
  directCommitment,
  fail,
  forbidden,
  missing,
  note,
  payable,
  price,
  type Repair,
  wal,
} from "./domain"
import { getSupplier, verifyCurrent } from "./registry"
import { audit, deskUser, manager, pin, type Principal, publish, scopeOf, task } from "./store"

export type Action<K extends RepairAction["_tag"]> = Extract<RepairAction, { _tag: K }>
export const escalate = Effect.fn("Repair.escalate")(function* (p: Principal, i: Repair, at: Date) {
  if (i.escalated) return
  i.escalated = true
  yield* task(p, i.id, "escalate", "Urgent hazard review for " + i.reference)
  yield* pin(p, i)
  yield* audit(p, i.id, "maintenance.hazard.escalated")
  note(i, at, "tenant_visible", "A senior manager is reviewing this repair urgently.")
})
export const authorised = Effect.fn("Repair.authorised")(function* (p: Principal, i: Issue) {
  if (i.authority === "unverified" || i.authority === "landlord_self_managed")
    return yield* fail("Obtain written authority before dispatch.")
  yield* verifyCurrent(p, i.target)
})
export const supplierGate = Effect.fn("Repair.supplierGate")(function* (
  p: Principal,
  i: Repair,
  contractorId: string,
  trade: WorkOrder["trade"],
  at: Date,
  through: Date,
  reason: string | null,
) {
  if (reason && (!manager(p) || i.priority !== "emergency")) return yield* forbidden()
  const supplier = yield* getSupplier(p, contractorId)
  yield* checkSupplier(i, supplier, trade, through, !!reason)
  if (reason) {
    yield* task(p, i.id, "renew:" + contractorId, "Renew contractor credentials before payment")
    yield* audit(p, i.id, "maintenance.compliance_override", reason)
    note(i, at, "contractor_visible", "Upload renewed credentials before payment.", contractorId)
  }
})
export const instruct = Effect.fn("Repair.instruct")(function* (
  p: Principal,
  i: Repair,
  c: Action<"instruct">,
  at: Date,
  quote?: Quote,
) {
  if (!deskUser(p) && !(quote && p.role === "landlord")) return yield* forbidden()
  yield* authorised(p, i)
  const t = i.target.terms
  if (!checkAllocation(i, c.allocation))
    return yield* fail("Check the payer, evidence and cost allocation.")
  if (i.target.blockId) {
    const db = yield* Database
    if (
      !(yield* db.query.complianceBlocks
        .findFirst({
          where: { ...scopeOf(p), id: i.target.blockId, costCode: c.allocation.costCodeId ?? "" },
        })
        .pipe(Effect.orDie))
    )
      return yield* fail("Choose the block's service charge code.")
  }
  if (c.dependsOn && !i.orders.some((o) => o.id === c.dependsOn && active(o)))
    return yield* missing()
  if (c.estimate && Date.parse(c.estimate) <= at.getTime())
    return yield* fail("Choose a future completion estimate.")
  const warranty = covered(i, at)
  const limit = c.authorisedLimitPence
  if (warranty && (c.contractorId !== warranty || limit !== 0 || quote))
    return yield* fail("Contact the warranty provider first at zero cost.")
  if (!warranty && limit === 0) return yield* fail("Enter a positive instruction limit.")
  if (!warranty && !quote && t.requiresQuote && !c.emergencyReason)
    return yield* fail("A quote is required.")
  const spend = quote?.amounts
    ? budget(quote.amounts)
    : directCommitment(limit, c.allocation, t.markupBps)
  const signedQuote =
    quote &&
    i.signedAuthorities?.some((record) => record.quoteId === quote.id && record.wal >= spend)
  if (c.emergencyReason) {
    if (!manager(p) || i.priority !== "emergency" || !t.emergencyAuthority)
      return yield* forbidden()
    yield* audit(p, i.id, "maintenance.emergency_authority", c.emergencyReason)
  } else if (
    !warranty &&
    p.role !== "landlord" &&
    ((!signedQuote && committed(i) + spend > wal(i)) || committed(i) + spend > p.limit)
  )
    return yield* fail(
      "Cumulative spend exceeds the authorised limit. Obtain approval for a quote.",
    )
  yield* supplierGate(p, i, c.contractorId, c.trade, at, at, c.override)
  const order: WorkOrder = {
    id: yield* (yield* Ids).make("workOrder"),
    reference: yield* (yield* References).next(p.organisationId, "PO"),
    contractorId: c.contractorId,
    trade: c.trade,
    quoteId: quote?.id ?? null,
    authorisedLimitPence: limit,
    committedPence: spend,
    allocation: c.allocation,
    warranty: !!warranty,
    dependsOn: c.dependsOn,
    estimatedCompletion: c.estimate,
    status: "instructed",
    visits: [],
    completedAt: null,
    completionNotes: null,
    completionFile: null,
    signOffDueAt: null,
    signedAt: null,
    rating: null,
    invoice: null,
  }
  i.orders = [...i.orders, order]
  note(
    i,
    at,
    "tenant_visible",
    "A contractor has been instructed for " + order.trade.replaceAll("_", " ") + " work.",
  )
  note(
    i,
    at,
    "contractor_visible",
    "Work order " + order.reference + " is ready to schedule.",
    c.contractorId,
  )
  yield* publish(p, i.id, "maintenance.work_order.instructed")
  return order.id
})

export const quoteAction = Effect.fn("Repair.quote")(function* (
  p: Principal,
  i: Repair,
  c: Action<"requestQuotes" | "submitQuote" | "requestApproval" | "decide">,
  at: Date,
) {
  yield* authorised(p, i)
  if (covered(i, at)) return yield* fail("Resolve the warranty claim before requesting quotes.")
  if (c["_tag"] === "requestQuotes") {
    if (!deskUser(p)) return yield* forbidden()
    if (
      !checkAllocation(i, c.allocation) ||
      Date.parse(c.deadline) <= at.getTime() ||
      new Set(c.contractorIds).size !== c.contractorIds.length
    )
      return yield* fail("Check the quote deadline, allocation and suppliers.")
    const ids = yield* Ids
    const tenderId = yield* ids.make("quote")
    for (const contractorId of c.contractorIds) {
      yield* supplierGate(p, i, contractorId, c.trade, at, at, c.override)
      i.quotes = [
        ...i.quotes,
        {
          id: yield* ids.make("quote"),
          tenderId,
          contractorId,
          trade: c.trade,
          deadline: c.deadline,
          allocation: c.allocation,
          lines: [],
          amounts: null,
          status: "requested",
          decidedAt: null,
          decidedBy: null,
        },
      ]
      note(
        i,
        at,
        "contractor_visible",
        "Please quote for the requested " + c.trade.replaceAll("_", " ") + " work.",
        contractorId,
      )
    }
    note(i, at, "tenant_visible", "We have requested quotes for this repair.")
    return
  }
  const q = i.quotes.find((row) => row.id === c.quoteId)
  if (!q) return yield* missing()
  if (Date.parse(q.deadline) <= at.getTime())
    return yield* fail("The quote has expired. Request another quote.")
  const replace = (next: Quote) => {
    i.quotes = i.quotes.map((row) => (row.id === q.id ? next : row))
  }
  if (c["_tag"] === "submitQuote") {
    if (!(
      deskUser(p) ||
      (p.role === "contractor" && p.partyId === q.contractorId && p.subjectId === q.id)
    ))
      return yield* forbidden()
    if (q.status !== "requested") return yield* fail("This quote is no longer open.")
    const amounts = price(c.lines, q.allocation, i.target.terms.markupBps)
    if (!amounts) return yield* fail("Check the quoted amounts.")
    replace({ ...q, amounts, lines: c.lines, status: "submitted" })
    yield* publish(p, i.id, "maintenance.quote.submitted")
    return
  }
  if (!q.amounts) return yield* fail("A submitted quote is required.")
  if (c["_tag"] === "requestApproval") {
    if (!deskUser(p) || !i.target.terms.landlordId) return yield* forbidden()
    if (
      q.status !== "submitted" ||
      i.quotes.some((row) => row.tenderId === q.tenderId && row.status === "awaiting_approval")
    )
      return yield* fail("Check the outstanding approval for this tender.")
    if (q.allocation.kind === "agency" || q.allocation.kind === "tenant_recharge")
      return yield* fail("This quote requires internal approval.")
    replace({ ...q, status: "awaiting_approval" })
    note(i, at, "landlord_visible", "A quote is ready for your decision.")
    return
  }
  if (p.role === "landlord") {
    if (
      q.status !== "awaiting_approval" ||
      p.partyId !== i.target.terms.landlordId ||
      p.subjectId !== q.id
    )
      return yield* forbidden()
  } else if (!deskUser(p) || q.status !== "submitted") return yield* forbidden()
  const approved = c.decision === "approve"
  if (approved) {
    yield* instruct(
      p,
      i,
      {
        _tag: "instruct",
        contractorId: q.contractorId,
        trade: q.trade,
        authorisedLimitPence: payable(q.amounts),
        allocation: q.allocation,
        estimate: null,
        dependsOn: null,
        emergencyReason: null,
        override: null,
      },
      at,
      q,
    )
    i.quotes = i.quotes.map((row) =>
      row.tenderId === q.tenderId && row.id !== q.id && row.status !== "declined"
        ? { ...row, status: "withdrawn" }
        : row,
    )
  } else if (i.hazard !== "none" && p.role === "landlord" && c.decision === "reject")
    yield* escalate(p, i, at)
  replace({
    ...q,
    status: approved ? "approved" : "declined",
    decidedAt: at.toISOString(),
    decidedBy: p.actorId,
  })
  if (!approved)
    note(
      i,
      at,
      "internal",
      c.decision === "alternative"
        ? "An alternative quote was requested."
        : "The quote was declined.",
    )
  yield* publish(p, i.id, approved ? "maintenance.quote.approved" : "maintenance.quote.rejected")
})
