import { createHash } from "node:crypto"
import { Effect, Schema as S } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Source, State, type Stage } from "@proply/contracts/tenancy"
import {
  and,
  Database,
  eq,
  inArray,
  isNull,
  ne,
  or,
  parties,
  properties,
  tenancies,
  tenancyTerms,
} from "@proply/db"
import { londonDayStart, addLondonDays as days } from "../appraisal/domain/dates"
import { getTenancy } from "../lettings"
import { decodeStored, Tasks } from "../platform"
import { TENANCY_LIFECYCLE_CONFIG as C } from "./lifecycle-config"
import { failure, invalid } from "./rules"

export const digest = (text: string) => createHash("sha256").update(text).digest("hex")
export const missing = () => failure("NOT_FOUND", "Active tenancy not found.")
export const scope = (s: Source) => ({
  tenancyId: s.tenancyId,
  organisationId: s.organisationId,
  branchId: s.branchId,
})
export const initialState = (stage: Stage): State => ({
  stage,
  handover: null,
  renewal: null,
  swap: null,
  piDue: null,
  notice: null,
  possession: null,
  deceased: null,
  moveOut: null,
  checkout: null,
  settlement: null,
  expiryAlert: null,
  voidDue: null,
  rentSyncDue: false,
  maintenanceDue: false,
  legalFollowUp: false,
})

export const load = Effect.fn("Tenancy.load")(function* (
  actor: StaffActor,
  id: string,
  write: boolean,
) {
  const db = yield* Database
  if (!actor.branchIds.length) return yield* missing()
  const [lock] = yield* db
    .select({ id: tenancies.id })
    .from(tenancies)
    .where(
      and(
        eq(tenancies.id, id),
        eq(tenancies.organisationId, actor.organisationId),
        inArray(tenancies.branchId, actor.branchIds),
        isNull(tenancies.archivedAt),
      ),
    )
    .for(write ? "update" : "share")
    .pipe(Effect.orDie)
  if (!lock) return yield* missing()
  const t = yield* getTenancy(actor, id).pipe(
    Effect.catchTag("NotFound", () => Effect.fail(missing())),
  )
  if (t.status === "open" || t.status === "cancelled" || !t.activatedAt) return yield* missing()
  const property = yield* db.query.properties
    .findFirst({
      where: { id: t.propertyId, organisationId: t.organisationId, branchId: t.branchId },
    })
    .pipe(Effect.orDie)
  if (!property) return yield* missing()
  const people = yield* db
    .select({ id: parties.id, name: parties.displayName })
    .from(parties)
    .where(
      and(
        eq(parties.organisationId, t.organisationId),
        inArray(parties.id, [t.landlordPartyId, ...t.parties.map((p) => p.partyId)]),
      ),
    )
    .pipe(Effect.orDie)
  const names = new Map(people.map((p) => [p.id, p.name]))
  const moveIn = yield* db.query.lettingMoveIns
    .findFirst({ where: { tenancyId: id } })
    .pipe(Effect.orDie)
  const source = yield* decodeStored(S.toType(Source), { table: "tenancies", rowId: id })({
    ...t,
    moveIn: moveIn?.inspection ?? null,
    licenceCapacity: moveIn?.licenceCapacity ?? null,
    tenancyId: id,
    landlordName: names.get(t.landlordPartyId),
    address: [property.line1, property.line2, property.town, property.postcode]
      .filter(Boolean)
      .join(", "),
    uprn: property.uprn,
    parties: t.parties.map((p) => ({ ...p, name: names.get(p.partyId) })),
    protected: !!t.depositProtectedAt && !!t.tdpReference && !t.tdpStatutoryBreach,
    piServed: !!t.prescribedInfoServedAt,
  }).pipe(
    Effect.mapError(() => failure("UNAVAILABLE", "Check the tenancy parties and billing dates.")),
  )
  const row = yield* db.query.tenancyLifecycles
    .findFirst({ where: { organisationId: t.organisationId, tenancyId: id } })
    .pipe(Effect.orDie)
  if (row && row.branchId !== t.branchId) return yield* missing()
  const state = row
    ? yield* decodeStored(State, { table: "tenancy_lifecycles", rowId: id })(row.state).pipe(
        Effect.mapError(() => failure("UNAVAILABLE", "Lifecycle history needs review.")),
      )
    : initialState(t.status)
  if (
    (t.status === "terminated" && state.stage !== "terminated") ||
    (t.status === "ending" && !row)
  )
    return yield* invalid("Reconcile tenancy status before continuing.")
  if (!state.handover && source.moveIn?.inventory && source.moveIn.readings.length) {
    const checkIn = source.moveIn
    return {
      source,
      state: {
        ...state,
        handover: {
          inventory: source.moveIn.inventory,
          keySets: [checkIn.keySetId],
          utilities: checkIn.readings.map((m) => m.utility),
          noKeysReason: null,
          noMetersReason: null,
          licenceLimit: source.licenceCapacity,
          householdLimit: null,
          noticeDays: null,
          breakFrom: source.breakClauseDate,
          breakTo: null,
          authority: null,
          protection: moveIn?.depositProof ?? null,
          prescribedInfo: moveIn?.piProof ?? null,
        },
      } satisfies State,
    }
  }
  return { source, state }
})

export const vacateDate = (state: State) =>
  state.permanentDecant?.vacateDate ??
  state.checkout?.vacatedAt ??
  (state.stage === "holdover_possession"
    ? null
    : (state.moveOut?.on ??
      (state.notice?.kind === "section_8" ? null : (state.notice?.expiresOn ?? null))))
export const updateMaster = Effect.fn("Tenancy.updateMaster")(function* (
  s: Source,
  state: State,
  at: Date,
) {
  const db = yield* Database
  const ended = state.stage === "terminated"
  const checkedOut = !!state.checkout
  const ending = !!state.moveOut
  const rows = yield* db
    .update(tenancies)
    .set({
      status: ended ? "terminated" : ending ? "ending" : "active",
      version: s.version + 1,
      updatedAt: at,
      noticeServedDate: state.notice?.servedOn ?? null,
      vacateDate: vacateDate(state),
      ...(checkedOut || state.stage === "holdover_possession" ? { nextRentDueDate: null } : {}),
      ...(ended && s.status !== "terminated"
        ? {
            terminatedAt: at,
            nextRentDueDate: null,
            nextStatementDueDate: null,
            nextPayLandlordDueDate: null,
            nextInspectionDate: null,
            renewalReminderDate: null,
          }
        : {}),
    })
    .where(
      and(
        eq(tenancies.id, s.tenancyId),
        eq(tenancies.organisationId, s.organisationId),
        eq(tenancies.version, s.version),
      ),
    )
    .returning({ id: tenancies.id })
    .pipe(Effect.orDie)
  if (!rows.length)
    return yield* failure("STALE_VERSION", "The tenancy changed. Reload and try again.")
})

export const replacement = Effect.fn("Tenancy.replacement")(function* (
  s: Source,
  includeOpen: boolean,
) {
  const db = yield* Database
  yield* db
    .select({ id: properties.id })
    .from(properties)
    .where(and(eq(properties.id, s.propertyId), eq(properties.organisationId, s.organisationId)))
    .for("update")
    .pipe(Effect.orDie)
  const rows = yield* db
    .select({ id: tenancies.id, start: tenancies.startDate, status: tenancies.status })
    .from(tenancies)
    .where(
      and(
        eq(tenancies.organisationId, s.organisationId),
        eq(tenancies.propertyId, s.propertyId),
        ne(tenancies.id, s.tenancyId),
        isNull(tenancies.archivedAt),
        s.roomId ? or(isNull(tenancies.roomId), eq(tenancies.roomId, s.roomId)) : undefined,
        inArray(
          tenancies.status,
          includeOpen ? ["open", "active", "ending"] : ["active", "ending"],
        ),
      ),
    )
    .pipe(Effect.orDie)
  return rows
})

export const appendTerm = Effect.fn("Tenancy.appendTerm")(function* (
  s: Source,
  term: State["renewal"],
) {
  if (!s.endDate) return yield* invalid("A fixed term is required.")
  if ((yield* replacement(s, true)).length)
    return yield* failure("REPLACEMENT_TENANCY_EXISTS", "Resolve the incoming tenancy first.")
  const db = yield* Database
  const startDate = days(s.endDate, 1)
  const fields = {
    startDate,
    endDate: term?.endDate ?? null,
    rentPence: term?.rentPence ?? s.rentPence,
    termMonths: term?.months ?? null,
  }
  const rows = yield* db
    .insert(tenancyTerms)
    .values({ ...fields, id: "term_" + crypto.randomUUID(), tenancyId: s.tenancyId })
    .onConflictDoNothing()
    .returning({ id: tenancyTerms.id })
    .pipe(Effect.orDie)
  if (!rows.length) return yield* invalid("A term already starts on this date.")
  yield* db
    .update(tenancies)
    .set({
      ...fields,
      tenancyType: s.tenancyType === "assured_shorthold" ? "assured_periodic" : s.tenancyType,
      renewalReminderDate: term ? days(term.endDate, -C.expiryDays[0]) : null,
    })
    .where(eq(tenancies.id, s.tenancyId))
    .pipe(Effect.orDie)
})

export const prompt = Effect.fn("Tenancy.prompt")(function* (
  s: Source,
  kind: string,
  title: string,
  on: string,
  urgent = false,
) {
  const service = yield* Tasks
  yield* service.create({
    organisationId: s.organisationId,
    branchId: s.branchId,
    kind: "promise",
    title: s.reference + " — " + title,
    detail: "/tenancies/" + s.tenancyId + "/lifecycle",
    dueAt: londonDayStart(on),
    urgent,
    assigneeUserId: null,
    valuationId: null,
    instructionId: s.instructionId,
    legKind: "lettings",
    dedupeKey: ["wf05", s.tenancyId, kind, on, s.version].join(":"),
  })
})
export const cancelPrompts = Effect.fn("Tenancy.cancelPrompts")(function* (
  s: Source,
  kinds: readonly string[],
) {
  const db = yield* Database
  const sql = db.$client
  for (const kind of kinds) {
    const prefix = ["wf05", s.tenancyId, kind, ""].join(":")
    yield* sql`UPDATE tasks SET status='cancelled' WHERE organisation_id=${s.organisationId} AND branch_id=${s.branchId} AND starts_with(dedupe_key,${prefix}) AND status='open'`.pipe(
      Effect.orDie,
    )
  }
})
