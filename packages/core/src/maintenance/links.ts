import { Effect } from "effect"
import type { LinkRequest, Issue, Target, RepairAction } from "@proply/contracts/maintenance"
import { Database, maintenanceGrants } from "@proply/db"
import { publicLinks, queueMessages } from "../appraisal/services/messages"
import { OutboundMessaging } from "../integrations/messaging"
import { Ids } from "../platform"
import { REPAIRS as C } from "./config"
import { active, fail, forbidden, missing } from "./domain"
import { audit, hash, task, type Principal } from "./store"

export const contractorOrigin = () =>
  process.env.CONTRACTOR_APP_URL?.trim() || "http://localhost:3001"
export const onceOnly = (kind: string) =>
  kind === "quote" || kind === "approve" || kind === "confirm-limits"
export function eligible(target: Target, l: LinkRequest, i: Issue | null) {
  if (i && (i.target.id !== target.id || i.target.version !== target.version || i.mergedInto))
    return false
  const terms = target.terms
  if (l.kind === "report") return !i && !l.subjectId && terms.occupiers.includes(l.partyId)
  if (!i) return false
  switch (l.kind) {
    case "notice":
      return (
        terms.landlordId === l.partyId && !!i.landlordNotices?.some((f) => f.id === l.subjectId)
      )
    case "track":
      return !l.subjectId && terms.occupiers.includes(l.partyId)
    case "jobs":
      return i.orders.some((o) => o.id === l.subjectId && o.contractorId === l.partyId && active(o))
    case "quote":
      return (
        !i.closedReason &&
        i.quotes.some(
          (q) => q.id === l.subjectId && q.contractorId === l.partyId && q.status === "requested",
        )
      )
    case "approve":
      return (
        !i.closedReason &&
        terms.landlordId === l.partyId &&
        i.quotes.some((q) => q.id === l.subjectId && q.status === "awaiting_approval")
      )
    case "confirm-limits":
      return (
        !i.closedReason &&
        !l.subjectId &&
        terms.landlordId === l.partyId &&
        i.authority === "landlord_self_managed"
      )
  }
}

export const grantLink = Effect.fn("Repair.grantLink")(function* (
  p: Principal,
  target: Target,
  l: LinkRequest,
  i: Issue | null,
  at: Date,
  automatic: boolean,
) {
  const db = yield* Database
  if (!eligible(target, l, i)) return yield* forbidden()
  const ids = yield* Ids
  const token = yield* ids.token
  const id = yield* ids.make("repair")
  const expiresAt = new Date(
    Math.min(
      at.getTime() + (onceOnly(l.kind) ? C.decisionTtl : C.linkTtl),
      Date.parse(i?.quotes.find((q) => q.id === l.subjectId)?.deadline ?? "") || Infinity,
    ),
  )
  if (expiresAt <= at) return yield* fail("The quote deadline has passed.")
  const who = yield* db.query.parties
    .findFirst({ where: { organisationId: p.organisationId, id: l.partyId } })
    .pipe(Effect.orDie)
  if (!who) return yield* missing()
  if (automatic && (!who.email?.trim() || !(yield* OutboundMessaging).isEmailEnabled)) return null
  yield* db
    .insert(maintenanceGrants)
    .values({
      ...l,
      organisationId: p.organisationId,
      id,
      tokenHash: hash(token),
      expiresAt,
      targetVersion: target.version,
    })
    .pipe(Effect.orDie)
  yield* audit(p, id, "maintenance.link_created", l.kind + " " + l.partyId)
  const path = "/" + l.kind + "/" + token
  const origin =
    l.kind === "jobs" || l.kind === "quote" ? contractorOrigin() : (yield* publicLinks).residentUrl
  yield* queueMessages([who], ["email"], {
    organisationId: p.organisationId,
    template: "maintenance_update",
    relatedEntity: "maintenance",
    relatedId: id,
    subject: "Your private repair link",
    body: "Open your repair securely. Keep this link private.\n" + origin.replace(/\/$/, "") + path,
  })
  return { path, token }
})

export const inviteParticipants = Effect.fn("Repair.invite")(function* (
  p: Principal,
  i: Issue,
  at: Date,
  action?: RepairAction,
) {
  const invite = (kind: LinkRequest["kind"], partyId: string, subjectId: string | null = null) =>
    grantLink(
      p,
      i.target,
      { kind, partyId, subjectId, branchId: i.branchId, issueId: i.id, targetId: i.target.id },
      i,
      at,
      true,
    )
  const t = i.target.terms
  if (
    !action ||
    action["_tag"] === "refreshAuthority" ||
    action["_tag"] === "complete" ||
    action["_tag"] === "book" ||
    action["_tag"] === "approveInvoice"
  ) {
    for (const party of t.occupiers) {
      if (i.target.blockId && party !== i.reportedBy) continue
      if (
        action?.["_tag"] === "approveInvoice" &&
        !i.orders.find((o) => o.id === action.orderId)?.invoice?.tenantInvoiceId
      )
        continue
      yield* invite("track", party)
    }
  }
  if (
    (!action || action["_tag"] === "refreshAuthority") &&
    i.authority === "landlord_self_managed" &&
    t.landlordId
  )
    yield* invite("confirm-limits", t.landlordId)
  const notice = i.landlordNotices?.at(-1)
  if (action?.["_tag"] === "landlordNotice" && notice && t.landlordId) {
    const link = yield* invite("notice", t.landlordId, notice.id)
    if (!link)
      yield* task(
        p,
        i.id,
        "notice:" + notice.id,
        "Deliver landlord notice for " + i.reference + " manually",
      )
  }
  if (action?.["_tag"] === "requestQuotes") {
    for (const q of i.quotes.slice(-action.contractorIds.length))
      yield* invite("quote", q.contractorId, q.id)
  }
  if (action?.["_tag"] === "requestApproval" && t.landlordId)
    yield* invite("approve", t.landlordId, action.quoteId)
  if (action?.["_tag"] === "refreshAuthority") {
    for (const order of i.orders.filter(active)) yield* invite("jobs", order.contractorId, order.id)
  }
  const latest = i.orders.at(-1)
  if (
    latest &&
    (!action ||
      action["_tag"] === "instruct" ||
      (action["_tag"] === "decide" && action.decision === "approve"))
  )
    yield* invite("jobs", latest.contractorId, latest.id)
})
