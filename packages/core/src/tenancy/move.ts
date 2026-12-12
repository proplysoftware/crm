import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Action, Source, State, UtilityHandover } from "@proply/contracts/tenancy"
import { addLondonDays, londonDayStart } from "../appraisal/domain/dates"
import { Ids } from "../platform"
import { and, Database, diaryEvents, eq, listings } from "@proply/db"
import { evaluateGatesFor, writeListingState } from "../appraisal/services/instruction-state"
import { listTenancyKeys, returnTenancyKeys } from "../viewing"
import { TENANCY_LIFECYCLE_CONFIG as C } from "./lifecycle-config"
import { evidence, failure, finalPeriod, invalid, restrictedRelet } from "./rules"
import { cancelPrompts, prompt, replacement } from "./store"

const changeListing = Effect.fn("Tenancy.listing")(function* (
  s: Source,
  user: string | null,
  mode: "market" | "withdraw" | "vacant" | "pause",
  today: string,
) {
  const db = yield* Database
  if (!s.listingId || !s.instructionId)
    return yield* invalid("A lettings instruction and listing are required.")
  const [l] = yield* db
    .select()
    .from(listings)
    .where(
      and(
        eq(listings.id, s.listingId),
        eq(listings.propertyId, s.propertyId),
        eq(listings.organisationId, s.organisationId),
        eq(listings.instructionId, s.instructionId),
        eq(listings.kind, "letting"),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!l) return yield* evidence("Check the linked letting listing.")
  if (l.status === "let_agreed") {
    if (mode === "withdraw" || mode === "market")
      return yield* failure(
        "REPLACEMENT_TENANCY_EXISTS",
        "Resolve the agreed replacement before continuing.",
      )
    return
  }
  if (mode === "market") {
    const instruction = yield* db.query.instructions
      .findFirst({
        where: {
          id: s.instructionId,
          organisationId: s.organisationId,
          branchId: s.branchId,
          propertyId: s.propertyId,
          status: "active",
        },
      })
      .pipe(Effect.orDie)
    if (
      !instruction ||
      l.status !== "let" ||
      !(yield* evaluateGatesFor(instruction, l, "public")).passed
    )
      return yield* invalid("The active letting instruction must pass publication checks.")
  } else if (l.status !== "let_marketing" && l.status !== "suspended") return
  const status =
    mode === "withdraw"
      ? "let"
      : mode === "pause"
        ? "suspended"
        : mode === "vacant"
          ? l.status === "let_marketing"
            ? "available"
            : l.status
          : "let_marketing"
  yield* writeListingState(
    l,
    {
      status,
      onMarket: status === "available" || status === "let_marketing",
      marketFrom: mode === "market" ? today : l.marketFrom,
      marketTo: mode === "withdraw" ? today : null,
    },
    user,
    s.branchId,
  ).pipe(Effect.mapError(() => invalid("The listing changed.")))
})

export const inspectionSlot = Effect.fn("Tenancy.inspection")(function* (
  s: Source,
  userId: string | undefined,
  on: string,
  kind: "check_out" | "void",
) {
  if (!userId) return null
  const db = yield* Database
  const id = yield* (yield* Ids).make("appointment")
  yield* db
    .insert(diaryEvents)
    .values({
      id,
      organisationId: s.organisationId,
      branchId: s.branchId,
      propertyId: s.propertyId,
      assignedUserId: userId,
      kind,
      startAt: londonDayStart(on),
      endAt: londonDayStart(addLondonDays(on, 1)),
      status: "proposed",
      busy: false,
    })
    .pipe(Effect.orDie)
  return id
})
const closeSlot = Effect.fn("Tenancy.closeInspection")(function* (
  s: Source,
  state: State,
  status: "cancelled" | "completed",
) {
  const id = state.moveOut?.inspectionId
  if (!id) return
  const db = yield* Database
  yield* db
    .update(diaryEvents)
    .set({ status, busy: false })
    .where(
      and(
        eq(diaryEvents.id, id),
        eq(diaryEvents.organisationId, s.organisationId),
        eq(diaryEvents.branchId, s.branchId),
        eq(diaryEvents.propertyId, s.propertyId),
        eq(diaryEvents.kind, "check_out"),
      ),
    )
    .pipe(Effect.orDie)
})

export const scheduleMove = Effect.fn("Tenancy.move")(function* (
  s: Source,
  state: State,
  c: Action<"moveOut">,
  actor: StaffActor | null,
  today: string,
) {
  const n = state.notice
  const estate =
    state.deceased &&
    !n &&
    (state.stage === "active" || state.stage === "expiring" || state.stage === "renewing")
  if (!estate && (!n || state.stage !== "notice_served"))
    return yield* invalid("Record notice first.")
  if (state.deceased && (!actor || !["admin", "manager"].includes(actor.role) || !c.agreement))
    return yield* evidence(
      "Provide estate authority and written evidence of surrender or Public Trustee service.",
    )
  if (
    c.on < s.originalTermStartDate ||
    ((n?.kind === "section_8" || c.on !== n?.expiresOn) && !c.agreement)
  )
    return yield* evidence(
      "Provide an agreed move-out date or court order. A possession notice alone does not end the tenancy.",
    )
  if (s.serviceLevel === "fully_managed" && !c.inspection)
    return yield* evidence("Book the managed check-out inspection.")
  if (s.serviceLevel !== "fully_managed" && c.inspection && !state.handover?.authority)
    return yield* evidence("Attach inspection authority first.")
  const remarket = !!c.remarketAuthority
  if (remarket) {
    if (
      !c.availableFrom ||
      c.availableFrom <= c.on ||
      !n ||
      restrictedRelet(n) ||
      state.deceased ||
      s.roomId
    )
      return yield* invalid("Re-letting is restricted or the availability date is too early.")
    yield* changeListing(s, actor?.userId ?? null, "market", today)
    yield* prompt(
      s,
      "viewings",
      "Confirm access and give " + C.viewingHours + " hours’ notice before viewings",
      today,
    )
  }
  yield* cancelPrompts(s, ["legal", "move"])
  yield* prompt(
    s,
    "checkout",
    c.inspection ? "Complete check-out inspection" : "Obtain landlord check-out report",
    c.on,
  )
  return {
    on: c.on,
    inspection: c.inspection,
    inspectionId: c.inspection
      ? yield* inspectionSlot(s, actor?.userId ?? state.assignedUserId, c.on, "check_out")
      : null,
    remarket,
    availableFrom: remarket ? c.availableFrom : null,
    ...finalPeriod(s, c.on),
  }
})

export const withdraw = Effect.fn("Tenancy.withdraw")(function* (
  s: Source,
  state: State,
  actor: StaffActor,
  today: string,
) {
  if (
    !state.notice ||
    state.possession?.order ||
    (state.stage !== "notice_served" && state.stage !== "ending")
  )
    return yield* invalid("Withdrawal is unavailable after possession or check-out.")
  if ((yield* replacement(s, true)).length)
    return yield* failure(
      "REPLACEMENT_TENANCY_EXISTS",
      "Resolve the incoming tenancy before withdrawal.",
    )
  yield* closeSlot(s, state, "cancelled")
  if (state.moveOut?.remarket) yield* changeListing(s, actor.userId, "withdraw", today)
  yield* cancelPrompts(s, ["move", "legal", "viewings", "checkout"])
})
export const holdover = Effect.fn("Tenancy.holdover")(function* (
  s: Source,
  state: State,
  today: string,
) {
  if (
    state.deceased ||
    !state.moveOut ||
    state.stage !== "ending" ||
    state.moveOut.on >= today ||
    state.checkout
  )
    return yield* invalid("The agreed date must have passed without vacant possession.")
  yield* closeSlot(s, state, "cancelled")
  if (state.moveOut.remarket) yield* changeListing(s, null, "pause", today)
  yield* cancelPrompts(s, ["viewings", "checkout"])
  yield* prompt(
    s,
    "legal",
    "Verify occupation and possession proceedings. Standard rent demands paused",
    today,
    true,
  )
  for (const r of yield* replacement(s, true))
    yield* prompt(s, "holdover-" + r.id, "Block incoming handover for " + r.id, today, true)
})
export const afterCheckout = Effect.fn("Tenancy.afterCheckout")(function* (
  actor: StaffActor,
  s: Source,
  state: State,
  today: string,
) {
  if (state.stage === "holdover_possession" && state.moveOut?.inspection)
    yield* closeSlot(
      s,
      {
        ...state,
        moveOut: {
          ...state.moveOut,
          inspectionId: yield* inspectionSlot(s, actor.userId, today, "check_out"),
        },
      },
      "completed",
    )
  else yield* closeSlot(s, state, "completed")
  if (state.moveOut?.remarket) yield* changeListing(s, actor.userId, "vacant", today)
  yield* cancelPrompts(s, ["legal", "checkout", "viewings", "estate"])
  yield* prompt(s, "utility", "Send utility and council tax handover", today, true)
})

export const issuedKeys = (actor: StaffActor, id: string) =>
  listTenancyKeys(actor, id).pipe(Effect.mapError(() => invalid("Cannot verify issued keys.")))
export const reconcileKeys = Effect.fn("Tenancy.reconcileKeys")(function* (
  actor: StaffActor,
  s: Source,
  c: Action<"checkout">,
) {
  const issued = yield* issuedKeys(actor, s.tenancyId)
  if (c.keys.length !== issued.length)
    return yield* evidence("The custody register changed. Check all key sets.")
  for (const key of issued) {
    const item = c.keys.find((k) => k.id === key.keySetId)
    if (!item) return yield* evidence("A key set on the custody register is missing.")
    yield* returnTenancyKeys(actor, {
      ...key,
      blockId: null,
      tenancyId: s.tenancyId,
      lost: item.status === "lost",
      reason: c.proof,
    }).pipe(Effect.mapError(() => invalid("Check the key holder and custody record.")))
  }
})

export const utilityHandover = Effect.fn("Tenancy.utilityHandover")(function* (
  s: Source,
  c: Action<"checkout">,
) {
  const db = yield* Database
  const branch = yield* db.query.branches
    .findFirst({ where: { organisationId: s.organisationId, id: s.branchId } })
    .pipe(Effect.orDie)
  if (!branch) return yield* invalid("Verify the billing branch.")
  const incoming = (yield* replacement(s, true))
    .filter((t) => t.start >= c.vacatedAt && t.start <= addLondonDays(c.vacatedAt, 1))
    .toSorted((a, b) => a.start.localeCompare(b.start))[0]
  return {
    address: s.address,
    uprn: s.uprn,
    vacatedAt: c.vacatedAt,
    forwardingAddress: c.forwardingAddress,
    tenants: s.parties
      .filter((p) => !p.movedOutDate && (p.role === "tenant" || p.role === "lead_tenant"))
      .map((p) => p.name),
    landlord: s.landlordName,
    branch: branch.name,
    email: branch.email,
    phone: branch.phone,
    liability: incoming ? "incoming_tenant" : "landlord",
    replacementStarts: incoming?.start ?? null,
    meters: c.meters,
  } satisfies UtilityHandover
})
