import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Action, Source, State } from "@proply/contracts/tenancy"
import { and, Database, eq, isNull, ne, tenancies, tenancyParties } from "@proply/db"
import { addLondonDays as days } from "../appraisal/domain/dates"
import { requireRole } from "../platform"
import { checkoutTenancyKeys, returnTenancyKeys } from "../viewing"
import { applyAgreement } from "./agreements"
import { finishChecks } from "./checks"
import { issuedKeys } from "./move"
import { TENANCY_LIFECYCLE_CONFIG as C } from "./lifecycle-config"
import { LifecycleDependencies, scopeOf } from "./ports"
import { evidence, failure, invalid } from "./rules"
import { cancelPrompts, digest, prompt } from "./store"

export const piRoster = Effect.fn("Tenancy.piRoster")(function* (s: Source, state: State) {
  if (!state.piDue) return []
  const ids = new Set(
    state.piTenantIds ??
      s.parties
        .filter((p) => !p.movedOutDate && (p.role === "lead_tenant" || p.role === "tenant"))
        .map((p) => p.partyId),
  )
  if (!ids.size) return yield* evidence("Reconcile the tenant roster for prescribed information.")
  if (s.depositPayerPartyId) ids.add(s.depositPayerPartyId)
  const db = yield* Database
  const rows = yield* db.query.parties
    .findMany({
      where: { organisationId: s.organisationId, id: { in: [...ids] } },
      orderBy: { id: "asc" },
    })
    .pipe(Effect.orDie)
  if (rows.length !== ids.size)
    return yield* evidence("Verify the deposit payer and tenant roster.")
  return rows.map((p) => ({ partyId: p.id, name: p.displayName }))
})

export const fee = Effect.fn("Tenancy.charge")(function* (
  actor: StaffActor,
  s: Source,
  amountPence: bigint,
  landlord: boolean,
  today: string,
) {
  if (!amountPence) return
  yield* requireRole(actor, ["admin", "manager", "accounts"])
  const deps = yield* LifecycleDependencies
  const kind = landlord ? "landlord_invoice" : "tenant_invoice"
  yield* deps.createCharge(actor, {
    ...scopeOf(s),
    amountPence,
    kind,
    dueDate: today,
    description: landlord ? "Renewal fee" : "Tenancy variation",
    vat: "standard",
    inclusive: true,
    idempotencyKey: digest(["wf05", s.tenancyId, s.version, kind].join("/")),
  })
})

export const validateSwap = Effect.fn("Tenancy.validateSwap")(function* (
  s: Source,
  state: State,
  c: NonNullable<State["swap"]>,
) {
  const db = yield* Database
  const current = s.parties.filter((p) => !p.movedOutDate)
  const outgoing = current.find((p) => p.partyId === c.outgoingId)
  const company = s.tenancyType === "company_let"
  if (
    !outgoing ||
    s.roomId ||
    (company
      ? outgoing.role !== "permitted_occupier"
      : outgoing.role !== "tenant" && outgoing.role !== "lead_tenant")
  )
    return yield* invalid(
      "Choose a current sharer. A room or whole household change needs a new tenancy.",
    )
  const continuing = current.filter(
    (p) => p.partyId !== c.outgoingId && (p.role === "tenant" || p.role === "lead_tenant"),
  )
  if (
    !continuing.length ||
    !continuing.some((p) => p.partyId === c.leadTenantId) ||
    (s.leadTenantId !== c.outgoingId && s.leadTenantId !== c.leadTenantId)
  )
    return yield* failure(
      "LEAD_TENANT_REASSIGNMENT_REQUIRED",
      "Select a continuing tenant as lead.",
    )
  if (s.landlordPartyId === c.incomingId || s.parties.some((p) => p.partyId === c.incomingId))
    return yield* evidence("Select a new occupier.")
  const person = yield* db.query.parties
    .findFirst({ where: { id: c.incomingId, organisationId: s.organisationId, kind: "person" } })
    .pipe(Effect.orDie)
  if (!person) return yield* evidence("The incoming person is not in this organisation.")
  if (s.isHmo) {
    const h = state.handover
    if (
      !h?.licenceLimit ||
      !h.householdLimit ||
      current.filter((p) => p.role !== "guarantor").length > h.licenceLimit ||
      c.households > h.householdLimit
    )
      return yield* failure(
        "HMO_OCCUPANCY_LIMIT_EXCEEDED",
        "Check the licensed occupier and household limits.",
      )
  }
  if (
    c.feePence > 0n &&
    (!c.tenantRequest || (c.feePence > C.variationCapPence && !c.reasonableCost))
  )
    return yield* evidence("Attach the tenant request and evidence of any costs over £50.")
  return outgoing
})

export const completeSwap = Effect.fn("Tenancy.completeSwap")(function* (
  actor: StaffActor,
  s: Source,
  state: State,
  c: Action<"completeSwap">,
  today: string,
) {
  const swap = state.swap
  if (!swap || state.stage !== "sharer_swap_in_progress")
    return yield* invalid("Start a sharer change first.")
  const outgoing = yield* validateSwap(s, state, swap)
  const db = yield* Database
  const needsPI = s.depositPence > 0n && s.tenancyType !== "company_let"
  if (needsPI && !c.depositTransfer)
    return yield* evidence("Record the share transfer and notify the scheme.")
  if (c.expiresOn && c.expiresOn <= today)
    return yield* evidence("The incoming person's Right to Rent has expired.")
  yield* applyAgreement(actor, s, c.deed, "tenancy_assignment_deed", s.tenancyId, swap)
  const entrant = yield* finishChecks(actor, s, swap, c, today)
  yield* fee(actor, s, swap.feePence, false, today)
  const member = (partyId: string) =>
    and(
      eq(tenancyParties.tenancyId, s.tenancyId),
      eq(tenancyParties.partyId, partyId),
      isNull(tenancyParties.movedOutDate),
    )
  yield* db
    .update(tenancyParties)
    .set({ movedOutDate: today })
    .where(member(outgoing.partyId))
    .pipe(Effect.orDie)
  if (outgoing.role === "lead_tenant") {
    const changed = yield* db
      .update(tenancyParties)
      .set({ role: "lead_tenant" })
      .where(and(member(swap.leadTenantId), eq(tenancyParties.role, "tenant")))
      .returning()
      .pipe(Effect.orDie)
    if (!changed.length) return yield* evidence("The replacement lead is no longer a tenant.")
  }
  yield* db
    .insert(tenancyParties)
    .values({
      tenancyId: s.tenancyId,
      ...entrant,
      movedInDate: today,
      shareBps: outgoing.shareBps,
    })
    .pipe(Effect.orDie)
  const keys = (yield* issuedKeys(actor, s.tenancyId)).filter(
    (k) => k.holderPartyId === swap.outgoingId,
  )
  if (keys.length !== c.keyTransfers.length)
    return yield* evidence("Confirm the handover of each key set held by the departing sharer.")
  for (const key of keys) {
    const item = c.keyTransfers.find((i) => i.keySetId === key.keySetId)
    if (!item)
      return yield* evidence("The outgoing key register has changed. Verify each handover.")
    const details = { ...key, blockId: null, tenancyId: s.tenancyId }
    yield* returnTenancyKeys(actor, { ...details, lost: false, reason: item.proof }).pipe(
      Effect.mapError(() => invalid("Check the departing sharer’s key record.")),
    )
    yield* checkoutTenancyKeys(actor, { ...details, holderPartyId: swap.incomingId }).pipe(
      Effect.mapError(() => invalid("Cannot issue the keys to the incoming sharer.")),
    )
  }
  yield* db
    .update(tenancies)
    .set({
      leadTenantId: swap.leadTenantId,
      ...(needsPI ? { prescribedInfoServedAt: null, section21Blocked: true } : {}),
    })
    .where(eq(tenancies.id, s.tenancyId))
    .pipe(Effect.orDie)
  const active = yield* db
    .select()
    .from(tenancyParties)
    .where(
      and(
        eq(tenancyParties.tenancyId, s.tenancyId),
        isNull(tenancyParties.movedOutDate),
        eq(tenancyParties.role, "lead_tenant"),
        ne(tenancyParties.partyId, swap.outgoingId),
      ),
    )
    .pipe(Effect.orDie)
  if (active.length !== 1 || active[0]?.partyId !== swap.leadTenantId)
    return yield* evidence("A single current lead tenant is required.")
  yield* cancelPrompts(s, ["swap"])
  const piDue = needsPI ? days(today, C.piDays) : null
  if (piDue)
    yield* prompt(s, "pi", "Update the scheme roster and serve prescribed information", piDue, true)
  const piTenantIds = piDue
    ? [
        ...s.parties
          .filter(
            (p) =>
              !p.movedOutDate &&
              p.partyId !== swap.outgoingId &&
              (p.role === "lead_tenant" || p.role === "tenant"),
          )
          .map((p) => p.partyId),
        swap.incomingId,
      ]
    : []
  return { piDue, piTenantIds }
})
