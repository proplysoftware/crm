import { activateScheduledAbatement } from "../accounting"
import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  Action,
  LinkKind,
  Reply,
  type DecantCase,
  type LinkRequest,
  type ResidentExpense,
  type ResidentOffer,
} from "@proply/contracts/decants"
import {
  and,
  Database,
  decantCases,
  decantLinks,
  eq,
  inArray,
  isNull,
  parties,
  tenancies,
  tenancyParties,
  sql,
} from "@proply/db"
import { londonDate } from "../appraisal/domain/dates"
import { publicLinks, queueMessages } from "../appraisal/services/messages"
import { Audit, Ids, now, type SessionUser } from "../platform"
import { changeCase } from "./case"
import {
  activeLink,
  pendingOffer,
  currentPlacement,
  fail,
  later,
  schedule,
  senior,
  summarise,
  terminal,
  timing,
  type Draft,
} from "./rules"
import {
  atomic,
  byId,
  conflict,
  decide,
  decodeCase,
  denied,
  hash,
  persist,
  replay,
  writeFor,
} from "./store"

const inactive = () =>
  fail("LINK_INACTIVE", "This link has expired, was used or has been replaced.")
const recipient = Effect.fn("Decants.recipient")(function* (
  item: DecantCase,
  kind: LinkKind,
  lock: boolean,
) {
  const db = yield* Database
  const owner = kind === "authorisation" || kind === "extension"
  const { tenancy: t } = item
  const partyId = owner ? t.landlordPartyId : t.adultPartyIds[0]
  if (!partyId) return yield* inactive()
  const today = londonDate(yield* now)
  const query = db
    .select({ email: parties.email })
    .from(tenancies)
    .innerJoin(
      parties,
      and(
        eq(parties.organisationId, tenancies.organisationId),
        eq(parties.id, owner ? tenancies.landlordPartyId : tenancies.leadTenantId),
      ),
    )
    .innerJoin(
      tenancyParties,
      and(
        eq(tenancyParties.tenancyId, tenancies.id),
        eq(tenancyParties.partyId, tenancies.leadTenantId),
        eq(tenancyParties.role, "lead_tenant"),
      ),
    )
    .where(
      and(
        eq(tenancies.id, item.tenancyId),
        eq(tenancies.organisationId, t.organisationId),
        eq(tenancies.branchId, item.branchId),
        eq(tenancies.propertyId, item.propertyId),
        eq(tenancies.status, "active"),
        isNull(tenancies.archivedAt),
        eq(tenancies.serviceLevel, t.serviceLevel),
        eq(tenancies.landlordPartyId, t.landlordPartyId),
        eq(tenancies.leadTenantId, t.adultPartyIds[0] ?? ""),
        eq(parties.id, partyId),
        sql`coalesce(${tenancyParties.movedInDate},${tenancies.startDate})<=${today}`,
        sql`(${tenancyParties.movedOutDate} IS NULL OR ${tenancyParties.movedOutDate}>=${today})`,
        sql`(${tenancies.vacateDate} IS NULL OR ${tenancies.vacateDate}>=${today})`,
      ),
    )
  const [row] = yield* (lock ? query.for("update") : query).pipe(Effect.orDie)
  const email = row?.email?.trim().toLowerCase()
  if (!email || email !== (owner ? t.landlordEmail : t.adultEmails[0])) return yield* inactive()
  return email
})
export const issueLink = (actor: StaffActor, input: LinkRequest) =>
  atomic(
    Effect.gen(function* () {
      const item = yield* byId(input.id, true, actor)
      if (!senior(actor)) return yield* denied()
      if (item.version !== input.expectedVersion) return yield* conflict()
      if (!activeLink(item, input.kind))
        return yield* fail("INVALID_TRANSITION", "This case is no longer waiting for that reply.")
      const db = yield* Database
      const email = yield* recipient(item, input.kind, true).pipe(
        Effect.mapError(() =>
          fail("EVIDENCE_REQUIRED", "Review the current recipient and tenancy contact details."),
        ),
      )
      const token = yield* (yield* Ids).token
      const at = yield* now
      const expiresAt = later(at, timing.linkTtlMs)
      yield* db
        .update(decantLinks)
        .set({ usedAt: at })
        .where(
          and(
            eq(decantLinks.caseId, item.id),
            eq(decantLinks.kind, input.kind),
            isNull(decantLinks.usedAt),
          ),
        )
        .pipe(Effect.orDie)
      yield* db
        .insert(decantLinks)
        .values({
          caseId: item.id,
          version: item.version,
          hash: hash(token),
          kind: input.kind,
          expiresAt: new Date(expiresAt),
        })
        .pipe(Effect.orDie)
      const url = (yield* publicLinks).residentUrl + "/decants/" + token
      const queued = yield* queueMessages([{ email, phone: null }], ["email"], {
        organisationId: item.tenancy.organisationId,
        relatedEntity: "decant",
        relatedId: item.id,
        template: "decant_notice",
        subject: `${item.reference} reply requested`,
        body: `Please review the accommodation request for ${item.reference}. This link expires on ${expiresAt}.\n${url}`,
      })
      yield* (yield* Audit).record({
        organisationId: item.tenancy.organisationId,
        actorUserId: actor.userId,
        entityId: item.id,
        entityType: "decant",
        action: "decant.link.issued",
        detail: input.kind,
      })
      return { url, expiresAt, queued: queued > 0 }
    }),
  )
const activeGrant = Effect.fn("Decants.grant")(function* (token: string, lock: boolean) {
  const db = yield* Database
  const at = yield* now
  const tokenHash = hash(token)
  const grant = yield* db.query.decantLinks
    .findFirst({ where: { hash: tokenHash } })
    .pipe(Effect.orDie)
  if (!grant || grant.usedAt || grant.expiresAt <= at) return yield* inactive()
  const item = yield* byId(grant.caseId, lock).pipe(Effect.mapError(inactive))
  const kind = yield* Schema.decodeUnknownEffect(LinkKind)(grant.kind).pipe(
    Effect.mapError(inactive),
  )
  if (item.version !== grant.version || !activeLink(item, kind)) return yield* inactive()
  yield* recipient(item, kind, lock)
  if (lock) {
    const used = yield* db
      .update(decantLinks)
      .set({ usedAt: at })
      .where(and(eq(decantLinks.hash, tokenHash), isNull(decantLinks.usedAt)))
      .returning({ id: decantLinks.caseId })
      .pipe(Effect.orDie)
    if (!used.length) return yield* inactive()
  }
  return { kind, item, expiresAt: grant.expiresAt.toISOString(), at }
})
export const publicView = Effect.fn("Decants.public")(function* (token: string) {
  const { item, kind, expiresAt } = yield* activeGrant(token, false)
  const stay =
    kind === "offer"
      ? pendingOffer(item)
      : (item.offers.find((o) => o.status === "accepted") ?? currentPlacement(item))
  return {
    kind,
    expiresAt,
    reference: item.reference,
    address: item.address,
    status: item.status,
    unit: stay?.unit ?? null,
    checkInDate: stay?.checkInDate ?? item.request?.displacementStartDate ?? null,
    checkoutDate: item.extension?.requestedNewCheckoutDate ?? stay?.checkoutDate ?? null,
    requestedCapPence:
      kind === "extension"
        ? item.committedSpendPence + (item.extension?.incrementalCostPence ?? 0n)
        : kind === "authorisation"
          ? (item.request?.estimatedCostPence ?? null)
          : null,
    rentAbatementBps: item.request?.rentAbatementBps ?? 0,
  }
})
export const publicReply = (token: string, reply: Reply) =>
  atomic(
    Effect.gen(function* () {
      const { item, kind, at } = yield* activeGrant(token, true)
      if (!reply.accept && !reply.reason)
        return yield* fail("EVIDENCE_REQUIRED", "Give a reason for declining.")
      const write = writeFor(
        "link:" + kind,
        hash(token),
        kind + "Reply",
        Schema.encodeSync(Reply)(reply),
        [reply.accept ? "Accepted" : "Declined", reply.name, reply.reason]
          .filter(Boolean)
          .join(" — ")
          .slice(0, 500),
      )
      const offer = pendingOffer(item)
      const action: Action | null =
        kind === "offer" && offer
          ? {
              _tag: "respondToOffer",
              offerId: offer.id,
              accepted: reply.accept,
              reason: reply.reason,
            }
          : kind === "authorisation" &&
              reply.accept &&
              item.request &&
              item.request.funding === "landlord"
            ? {
                _tag: "recordAuthorisation",
                approvedBudgetCapPence: item.request.estimatedCostPence,
                approvalRef: reply.name,
                insurerApproval: null,
              }
            : null
      if (action) {
        const result = yield* decide(() => changeCase(item, action, at))
        if (result.item.abatement && !item.abatement)
          yield* activateScheduledAbatement(result.item.abatement).pipe(
            Effect.mapError(() =>
              fail("LEDGER_BLOCKED", "Contact the agency to review rent before approval."),
            ),
          )
        return yield* persist(item, result.item, write, result.topics)
      }
      const updated: Draft = { ...item, version: item.version + 1, updatedAt: at.toISOString() }
      if (kind === "consent" && reply.accept) updated.interimConsent = reply.name
      else
        schedule(
          updated,
          kind === "extension" ? "escalation" : "authorisation",
          reply.accept
            ? "Verify insurer and booking before commitment"
            : "Review declined accommodation request",
          at.toISOString(),
        )
      return yield* persist(item, summarise(updated), write, ["decant.reply.recorded"])
    }),
  )
const residentRows = Effect.fn("Decants.residentScope")(function* (
  session: SessionUser,
  id?: string,
) {
  const db = yield* Database
  const today = londonDate(yield* now)
  const verified = yield* db.query.user
    .findFirst({ where: { id: session.userId, emailVerified: true } })
    .pipe(Effect.orDie)
  if (!verified || verified.email.toLowerCase() !== session.email.toLowerCase())
    return yield* denied()
  const query = db
    .selectDistinct({ record: decantCases })
    .from(decantCases)
    .innerJoin(
      tenancies,
      and(
        eq(tenancies.id, decantCases.tenancyId),
        eq(tenancies.branchId, decantCases.branchId),
        eq(tenancies.organisationId, decantCases.organisationId),
        eq(tenancies.propertyId, decantCases.propertyId),
      ),
    )
    .innerJoin(tenancyParties, eq(tenancyParties.tenancyId, tenancies.id))
    .innerJoin(
      parties,
      and(
        eq(parties.id, tenancyParties.partyId),
        eq(parties.organisationId, tenancies.organisationId),
      ),
    )
    .where(
      and(
        id ? eq(decantCases.id, id) : undefined,
        eq(decantCases.active, true),
        isNull(tenancies.archivedAt),
        eq(tenancies.status, "active"),
        inArray(tenancyParties.role, ["tenant", "lead_tenant"]),
        sql`lower(${parties.email})=${session.email.toLowerCase()}`,
        sql`coalesce(${tenancyParties.movedInDate},${tenancies.startDate})<=${today}`,
        sql`(${tenancyParties.movedOutDate} IS NULL OR ${tenancyParties.movedOutDate}>=${today})`,
      ),
    )
  const rows = yield* query.pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (r) => decodeCase(r.record))
})
export const residentCases = Effect.fn("Decants.residentCases")(function* (session: SessionUser) {
  const rows = yield* residentRows(session)
  return rows.map((item) => {
    const stay = currentPlacement(item)
    const offer = item.status === "SourcingAccommodation" ? pendingOffer(item) : undefined
    return {
      id: item.id,
      version: item.version,
      reference: item.reference,
      address: item.address,
      status: item.status,
      agreementSigned: !!item.agreementRef,
      canClaim: !!item.approvedAt && item.status !== "CostReconciliation",
      unit: stay?.unit ?? null,
      checkInDate: stay?.checkInDate ?? null,
      checkoutDate: item.checkoutDate,
      returnDate: item.returnDate,
      rentAbatementBps: item.abatement && !item.abatement.endDate ? item.abatement.percentBps : 0,
      offer: offer
        ? {
            id: offer.id,
            unit: offer.unit,
            checkInDate: offer.checkInDate,
            checkoutDate: offer.checkoutDate,
          }
        : null,
    }
  })
})
export const residentItem = Effect.fn("Decants.residentItem")(function* (
  session: SessionUser,
  id: string,
) {
  const [item] = yield* residentRows(session, id)
  if (!item) return yield* denied()
  return item
})
export const residentChange = (session: SessionUser, input: ResidentExpense | ResidentOffer) =>
  atomic(
    Effect.gen(function* () {
      const scoped = yield* residentItem(session, input.id)
      const action: Action =
        "offerId" in input
          ? {
              _tag: "respondToOffer",
              offerId: input.offerId,
              accepted: input.accepted,
              reason: input.reason,
            }
          : { ...input, _tag: "logExpense", payee: session.userId, tenantReimbursement: true }
      const write = writeFor("tenant:" + session.userId, input.idempotencyKey, action._tag, {
        id: input.id,
        version: input.expectedVersion,
        action: Schema.encodeSync(Action)(action),
      })
      const prior = yield* replay(scoped.tenancy.organisationId, write)
      if (prior) return prior
      const before = yield* byId(input.id, true)
      if (before.version !== input.expectedVersion) return yield* conflict()
      if (terminal(before) || !before.approvedAt || before.status === "CostReconciliation")
        return yield* denied()
      if (action._tag === "respondToOffer" && before.status !== "SourcingAccommodation")
        return yield* denied()
      if (action._tag === "logExpense") {
        const db = yield* Database
        const receipt = yield* db.query.documents
          .findFirst({
            where: {
              id: action.receipt,
              linkedEntityId: before.id,
              branchId: before.branchId,
              organisationId: before.tenancy.organisationId,
              createdBy: session.userId,
              category: "decant_receipt",
            },
          })
          .pipe(Effect.orDie)
        if (!receipt) return yield* fail("EVIDENCE_REQUIRED", "Upload your receipt first.")
      }
      const at = yield* now
      const result = yield* decide(() => changeCase(before, action, at))
      return yield* persist(before, result.item, write, result.topics)
    }),
  )
