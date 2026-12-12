import { Effect, Schema } from "effect"

import {
  ComplianceHold,
  EpcFacts,
  type GateResult,
  Instruction,
  type LaunchGateCode,
  LettingsReadiness,
  LettingsTerms,
  Listing,
  ListingKind,
  MaterialInfoPartA,
  NotFound,
  PreconditionFailed,
  type RevocationReason,
  type StaffActor,
  Verification,
  VerificationStatus,
  VerificationSubjectRole,
} from "@proply/contracts/appraisal"
import type { DomainEntity } from "@proply/contracts/events"
import {
  and,
  complianceHolds,
  Database,
  eq,
  fileNotes,
  inArray,
  instructions,
  isNull,
  listings,
  or,
  propertyChangeLog,
  sql,
  tasks,
} from "@proply/db"

import { registeredLettingChecks } from "../../compliance/epc"
import { Audit } from "../../platform/audit"
import { Ids } from "../../platform/ids"
import { Outbox } from "../../platform/outbox"
import { requireBranchAccess } from "../../platform/policy"
import { decodeStored } from "../../platform/stored"
import { now, toIso, toIsoOrNull } from "../../platform/time"
import { STATUTORY } from "../config"
import {
  effectivelyOnMarket,
  evaluateLaunchGates,
  instructionStatusFor,
  type LaunchGateInput,
  londonDate,
} from "../domain"
import { preconditionFailed } from "../domain/failures"
import { queueMessages } from "./messages"
import {
  decodeMeesExemption,
  type InstructionRow,
  type PartyRow,
  pickIntelligenceRows,
  type PropertyRow,
} from "./read-models"

export type ListingRow = typeof listings.$inferSelect
export type { InstructionRow }

export const CLOSED_INSTRUCTION_STATUSES: ReadonlySet<string> = new Set([
  "revoked",
  "withdrawn",
  "completed",
])

export const TERMINAL_LISTING_STATUSES: ReadonlySet<string> = new Set([
  "withdrawn",
  "completed",
  "let",
  "externally_sold",
  "externally_let",
])

const OWNER_COMPLIANCE_GATES: ReadonlySet<LaunchGateCode> = new Set([
  "AML_INCOMPLETE_OWNERS",
  "UBO_VERIFICATION_REQUIRED",
  "OWNERSHIP_UNVERIFIED",
  "LETTINGS_FINANCE_SETUP_INCOMPLETE",
])

const LICENSABLE_REQUIREMENTS: ReadonlySet<string> = new Set([
  "mandatory_hmo",
  "additional",
  "selective",
])

export const NEUTRAL_DECLINE_NOTE = "The agency cannot proceed with this instruction."

const NEUTRAL_OWNER_MESSAGE = {
  subject: "Your instruction",
  body: "Thank you for choosing us. We are unable to proceed with your instruction. Please contact the branch if you have any questions.",
} as const

const unique = <A>(items: ReadonlyArray<A>): Array<A> => [...new Set(items)]

export const emitEvent = (
  organisationId: string,
  branchId: string | null,
  entity: DomainEntity,
  entityId: string,
  topic: string,
) =>
  Effect.gen(function* () {
    const outbox = yield* Outbox
    yield* outbox.enqueue({ organisationId, branchId, topic, entity, entityId })
  })

export const emitRestricted = (
  organisationId: string,
  branchId: string | null,
  entity: DomainEntity,
  entityId: string,
  topic: string,
) =>
  Effect.gen(function* () {
    const outbox = yield* Outbox
    yield* outbox.enqueue({
      organisationId,
      branchId,
      topic,
      entity,
      entityId,
      audience: "restricted",
    })
  })

export const findInstructionRow = Effect.fn("InstructionState.findInstructionRow")(function* (
  organisationId: string,
  instructionId: string,
) {
  const db = yield* Database
  const row = yield* db.query.instructions
    .findFirst({ where: { id: instructionId, organisationId } })
    .pipe(Effect.orDie)
  if (row === undefined) return yield* new NotFound({ entity: "instruction", id: instructionId })
  return row
})

export const requireInstructionRow = Effect.fn("InstructionState.requireInstructionRow")(function* (
  actor: StaffActor,
  instructionId: string,
) {
  const row = yield* findInstructionRow(actor.organisationId, instructionId)
  yield* requireBranchAccess(actor, row.branchId)
  return row
})

export const activeHoldCount = Effect.fn("InstructionState.activeHoldCount")(function* (
  organisationId: string,
  instructionId: string,
) {
  const db = yield* Database
  const holds = yield* db.query.complianceHolds
    .findMany({ where: { organisationId, instructionId, status: "active" } })
    .pipe(Effect.orDie)
  return holds.length
})

const instructionFields = (
  row: InstructionRow,
  property: PropertyRow,
  owners: ReadonlyArray<PartyRow>,
  holdActive: boolean,
) => ({
  id: row.id,
  reference: row.reference,
  kind: row.kind,
  status: row.status,
  propertyId: row.propertyId,
  propertyAddress: {
    line1: property.line1,
    line2: property.line2,
    town: property.town,
    county: property.county,
    postcode: property.postcode,
    uprn: property.uprn,
  },
  branchId: row.branchId,
  brandId: row.brandId,
  valuationId: row.valuationId,
  ownerPartyIds: row.ownerPartyIds,
  owners: owners.map((party) => ({
    id: party.id,
    kind: party.kind,
    displayName: party.displayName,
    email: party.email,
    phone: party.phone,
    marketingConsent: party.marketingConsent,
  })),
  salesTerms: row.kind === "sales" ? row.terms : null,
  lettingsTerms: row.kind === "lettings" ? row.terms : null,
  hmoLicensed: row.hmoLicensed,
  companyLet: row.companyLet,
  hasSection21PersonalInterest: row.hasSection21PersonalInterest,
  signingChannel: row.signingChannel,
  ownerIsConsumer: row.ownerIsConsumer,
  signedAt: toIsoOrNull(row.signedAt),
  coolingOffEndsAt: toIsoOrNull(row.coolingOffEndsAt),
  earlyStartWaiverSignedAt: toIsoOrNull(row.earlyStartWaiverSignedAt),
  ownerComplianceClearedAt: toIsoOrNull(row.ownerComplianceClearedAt),
  ownershipVerifiedAt: toIsoOrNull(row.ownershipVerifiedAt),
  financeSetupCompletedAt: toIsoOrNull(row.financeSetupCompletedAt),
  revokedAt: toIsoOrNull(row.revokedAt),
  revocationReason: row.revocationReason,
  complianceHoldActive: holdActive,
  epcCommissionedAt: toIsoOrNull(property.epcCommissionedAt),
  meesExemption: property.meesExemption,
  createdAt: toIso(row.createdAt),
})

export const loadInstructionModels = Effect.fn("InstructionState.loadInstructionModels")(function* (
  organisationId: string,
  rows: ReadonlyArray<InstructionRow>,
) {
  if (rows.length === 0) return []
  const db = yield* Database
  const ids = rows.map((row) => row.id)
  const propertyIds = unique(rows.map((row) => row.propertyId))
  const partyIds = unique(rows.flatMap((row) => row.ownerPartyIds))
  const [propertyRows, partyRows, holds] = yield* Effect.all(
    [
      db.query.properties.findMany({ where: { id: { in: propertyIds }, organisationId } }),
      partyIds.length === 0
        ? Effect.succeed([])
        : db.query.parties.findMany({ where: { id: { in: partyIds }, organisationId } }),
      db.query.complianceHolds.findMany({
        where: { organisationId, status: "active", instructionId: { in: ids } },
      }),
    ],
    { concurrency: "unbounded" },
  ).pipe(Effect.orDie)
  const propertiesById = new Map(propertyRows.map((property) => [property.id, property]))
  const partiesById = new Map(partyRows.map((party) => [party.id, party]))
  const held = new Set(holds.map((hold) => hold.instructionId))
  return yield* Effect.forEach(rows, (row) =>
    Effect.gen(function* () {
      const property = propertiesById.get(row.propertyId)
      if (property === undefined) {
        return yield* Effect.die(`Instruction ${row.id} references a missing property`)
      }
      const owners = row.ownerPartyIds.flatMap((partyId) => {
        const party = partiesById.get(partyId)
        return party === undefined ? [] : [party]
      })
      return yield* decodeStored(Instruction, { table: "instructions", rowId: row.id })(
        instructionFields(row, property, owners, held.has(row.id)),
      ).pipe(Effect.orDie)
    }),
  )
})

export const toInstruction = Effect.fn("InstructionState.toInstruction")(function* (
  row: InstructionRow,
) {
  const [instruction] = yield* loadInstructionModels(row.organisationId, [row])
  if (instruction === undefined) return yield* Effect.die(`Instruction ${row.id} did not load`)
  return instruction
})

export const requireNoHold = Effect.fn("InstructionState.requireNoHold")(function* (
  row: InstructionRow,
) {
  const holds = yield* activeHoldCount(row.organisationId, row.id)
  if (holds > 0) {
    return yield* preconditionFailed("COMPLIANCE_HOLD_ACTIVE", "This instruction is on hold.")
  }
})

export const requireOpenInstruction = (row: InstructionRow) =>
  row.revokedAt !== null || CLOSED_INSTRUCTION_STATUSES.has(row.status)
    ? preconditionFailed("INVALID_TRANSITION", "This instruction is closed.", [row.status])
    : Effect.void

export const findListingForInstruction = Effect.fn("InstructionState.findListingForInstruction")(
  function* (organisationId: string, instructionId: string) {
    const db = yield* Database
    const row = yield* db.query.listings
      .findFirst({ where: { instructionId, organisationId } })
      .pipe(Effect.orDie)
    if (row === undefined) return yield* new NotFound({ entity: "listing", id: instructionId })
    return row
  },
)

export const decodeMaterialInfo = (row: ListingRow) =>
  decodeStored(MaterialInfoPartA, {
    table: "listings",
    column: "material_info",
    rowId: row.id,
  })(row.materialInfo).pipe(Effect.orDie)

export const decodeListingKind = (row: ListingRow) =>
  decodeStored(ListingKind, { table: "listings", column: "kind", rowId: row.id })(row.kind).pipe(
    Effect.orDie,
  )

export const listingOf = Effect.fn("InstructionState.listingOf")(function* (row: ListingRow) {
  const db = yield* Database
  const property = yield* db.query.properties
    .findFirst({ where: { id: row.propertyId } })
    .pipe(Effect.orDie)
  const at = yield* now
  return yield* decodeStored(Listing, { table: "listings", rowId: row.id })({
    id: row.id,
    instructionId: row.instructionId,
    propertyId: row.propertyId,
    kind: row.kind,
    status: row.status,
    onMarket: row.onMarket,
    marketFrom: row.marketFrom,
    marketTo: row.marketTo,
    effectivelyOnMarket: effectivelyOnMarket({
      archivedAt: property?.archivedAt ?? null,
      onMarket: row.onMarket,
      marketFrom: row.marketFrom,
      marketTo: row.marketTo,
      today: londonDate(at),
    }),
    pricePence: row.pricePence,
    materialInfo: row.materialInfo,
    primaryPhotoMediaId: row.primaryPhotoMediaId,
    updatedAt: toIso(row.updatedAt),
  }).pipe(Effect.orDie)
})

export type VerificationRow = Parameters<typeof verificationOf>[0]

export const verificationOf = (
  row: {
    readonly id: string
    readonly partyId: string
    readonly subjectRole: string
    readonly instructionId: string | null
    readonly use: string
    readonly provider: string
    readonly status: string
    readonly identity: string
    readonly sanctions: string
    readonly pepFlag: boolean
    readonly attempts: number
    readonly providerSessionId: string | null
    readonly linkUrl: string | null
    readonly linkExpiresAt: Date | null
    readonly remindersSent: number
    readonly completedAt: Date | null
    readonly expiresOn: string | null
    readonly overrideReason: string | null
    readonly providerSummary: string | null
    readonly reportDocumentName: string | null
    readonly recordedByUserId: string | null
    readonly confirmedByUserId: string | null
    readonly organisationId: string
    readonly createdAt: Date
    readonly updatedAt: Date
  },
  partyName: string,
  revealRestricted: boolean,
) =>
  decodeStored(Verification, { table: "verifications", rowId: row.id })({
    id: row.id,
    partyId: row.partyId,
    partyName,
    subjectRole: row.subjectRole,
    instructionId: row.instructionId,
    use: row.use,
    provider: row.provider,
    status: !revealRestricted && row.status === "sanctions_review" ? "in_progress" : row.status,
    identity: row.identity,
    pepFlag: row.pepFlag,
    attempts: row.attempts,
    linkUrl: row.linkUrl,
    linkExpiresAt: toIsoOrNull(row.linkExpiresAt),
    completedAt: toIsoOrNull(row.completedAt),
    expiresOn: row.expiresOn,
    overrideReason: row.overrideReason,
    createdAt: toIso(row.createdAt),
  }).pipe(Effect.orDie)

export const holdOf = (row: {
  readonly id: string
  readonly instructionId: string
  readonly status: string
  readonly reportedByUserId: string
  readonly reportText: string
  readonly decision: string | null
  readonly decisionNote: string | null
  readonly consentRequestedAt: Date | null
  readonly createdAt: Date
  readonly closedAt: Date | null
}) =>
  decodeStored(ComplianceHold, { table: "compliance_holds", rowId: row.id })({
    id: row.id,
    instructionId: row.instructionId,
    status: row.status,
    reportedByUserId: row.reportedByUserId,
    reportText: row.reportText,
    decision: row.decision,
    decisionNote: row.decisionNote,
    consentRequestedAt: toIsoOrNull(row.consentRequestedAt),
    createdAt: toIso(row.createdAt),
    closedAt: toIsoOrNull(row.closedAt),
  }).pipe(Effect.orDie)

const SubjectLink = Schema.Struct({
  partyId: Schema.String,
  kind: Schema.Literals(["person", "company"]),
  role: VerificationSubjectRole,
  sharePercent: Schema.NullOr(Schema.Finite),
  displayName: Schema.String,
  email: Schema.NullOr(Schema.String),
  phone: Schema.NullOr(Schema.String),
})
export type SubjectLink = typeof SubjectLink.Type

export interface InstructionSubjects {
  readonly owners: ReadonlyArray<SubjectLink>
  readonly required: ReadonlyArray<SubjectLink>
}

export const instructionSubjects = Effect.fn("InstructionState.instructionSubjects")(function* (
  row: InstructionRow,
) {
  const db = yield* Database
  const links = yield* db.query.propertyOwners
    .findMany({ where: { propertyId: row.propertyId } })
    .pipe(Effect.orDie)
  const partyIds = unique([...row.ownerPartyIds, ...links.map((link) => link.partyId)])
  const partyRows =
    partyIds.length === 0
      ? []
      : yield* db.query.parties
          .findMany({ where: { id: { in: partyIds }, organisationId: row.organisationId } })
          .pipe(Effect.orDie)
  const linkByParty = new Map(links.map((link) => [link.partyId, link]))
  const subjects = yield* Effect.forEach(partyRows, (party) =>
    decodeStored(SubjectLink, {
      table: "property_owners",
      rowId: `${row.propertyId}:${party.id}`,
    })({
      partyId: party.id,
      kind: party.kind,
      role: linkByParty.get(party.id)?.role ?? "owner",
      sharePercent: linkByParty.get(party.id)?.sharePercent ?? null,
      displayName: party.displayName,
      email: party.email,
      phone: party.phone,
    }).pipe(Effect.orDie),
  )
  const result: InstructionSubjects = {
    owners: subjects.filter((subject) => subject.role === "owner"),
    required: subjects.filter(
      (subject) =>
        subject.kind === "person" &&
        (subject.role !== "beneficial_owner" ||
          subject.sharePercent === null ||
          subject.sharePercent >= STATUTORY.uboOwnershipThresholdPercent),
    ),
  }
  return result
})

const StoredCheck = Schema.Struct({
  partyId: Schema.String,
  status: VerificationStatus,
  expiresOn: Schema.NullOr(Schema.String),
})

export const amlChecksFor = Effect.fn("InstructionState.amlChecksFor")(function* (
  organisationId: string,
  partyIds: ReadonlyArray<string>,
) {
  if (partyIds.length === 0) return []
  const db = yield* Database
  const rows = yield* db.query.verifications
    .findMany({ where: { organisationId, partyId: { in: [...partyIds] }, use: "owner_aml" } })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (row) =>
    decodeStored(StoredCheck, { table: "verifications", rowId: row.id })({
      partyId: row.partyId,
      status: row.status,
      expiresOn: row.expiresOn,
    }).pipe(Effect.orDie),
  )
})

const epcFor = Effect.fn("InstructionState.epcFor")(function* (propertyId: string) {
  const db = yield* Database
  const rows = yield* db.query.propertyIntelligence
    .findMany({ where: { propertyId } })
    .pipe(Effect.orDie)
  const row = pickIntelligenceRows(rows).get("epc")
  if (row === undefined) return null
  return yield* decodeStored(Schema.NullOr(EpcFacts), {
    table: "property_intelligence",
    column: "value",
    rowId: `${propertyId}:epc`,
  })(row.value).pipe(Effect.orDie)
})

const VisitReadiness = Schema.Struct({
  lettingsReadiness: Schema.optionalKey(Schema.NullOr(LettingsReadiness)),
})

export const lettingsReadinessFor = Effect.fn("InstructionState.lettingsReadinessFor")(function* (
  valuationId: string | null,
) {
  if (valuationId === null) return null
  const db = yield* Database
  const visit = yield* db.query.valuationVisits
    .findFirst({ where: { valuationId } })
    .pipe(Effect.orDie)
  if (visit === undefined) return null
  return yield* decodeStored(VisitReadiness, {
    table: "valuation_visits",
    column: "data",
    rowId: valuationId,
  })(visit.data).pipe(
    Effect.map((decoded) => decoded.lettingsReadiness ?? null),
    Effect.catchTag("InvalidStoredData", (error) =>
      Effect.as(Effect.logWarning("Ignoring unreadable lettings readiness", error.message), null),
    ),
  )
})

export const decodeLettingsTerms = (row: InstructionRow) =>
  decodeStored(LettingsTerms, { table: "instructions", column: "terms", rowId: row.id })(
    row.terms,
  ).pipe(Effect.orDie)

const EMPTY_MATERIAL_INFO: MaterialInfoPartA = {
  priceOrRentPence: null,
  priceQualifier: null,
  councilTaxBand: null,
  tenure: null,
  leaseYearsRemaining: null,
  groundRentPence: null,
  serviceChargePence: null,
  depositPence: null,
  rentFrequency: null,
}

export const gateInputFor = Effect.fn("InstructionState.gateInputFor")(function* (
  row: InstructionRow,
  listing: ListingRow | null,
  target: "discreet" | "public",
) {
  const db = yield* Database
  const at = yield* now
  const property = yield* db.query.properties
    .findFirst({ where: { id: row.propertyId } })
    .pipe(Effect.orDie)
  const holds = yield* activeHoldCount(row.organisationId, row.id)
  const subjects = yield* instructionSubjects(row)
  const checks = yield* amlChecksFor(
    row.organisationId,
    subjects.required.map((subject) => subject.partyId),
  )
  const kind =
    listing === null
      ? row.kind === "sales"
        ? "sale"
        : "letting"
      : yield* decodeListingKind(listing)
  const materialInfo = listing === null ? EMPTY_MATERIAL_INFO : yield* decodeMaterialInfo(listing)
  const readiness = kind === "letting" ? yield* lettingsReadinessFor(row.valuationId) : null
  const licensing = readiness?.licensing.value ?? null
  const register =
    kind === "letting"
      ? yield* registeredLettingChecks(
          row.organisationId,
          row.propertyId,
          row.hmoLicensed,
          licensing?.requirement,
        )
      : null
  const epc = register?.hasEpc ? register.epc : yield* epcFor(row.propertyId)
  const meesExemption = register?.hasEpc
    ? register.exemption
    : property === undefined
      ? null
      : yield* decodeMeesExemption(property)
  const terms = row.kind === "lettings" ? yield* decodeLettingsTerms(row) : null
  const input: LaunchGateInput = {
    target,
    kind,
    now: at,
    signedAt: row.signedAt,
    coolingOffEndsAt: row.coolingOffEndsAt,
    earlyStartWaiverSignedAt: row.earlyStartWaiverSignedAt,
    revokedAt: row.revokedAt,
    archivedAt: property?.archivedAt ?? null,
    decantHold: property?.decantHold ?? false,
    complianceHoldActive: holds > 0,
    owners: subjects.owners.map((owner) => ({ partyId: owner.partyId, kind: owner.kind })),
    requiredSubjects: subjects.required.map((subject) => ({
      partyId: subject.partyId,
      subjectRole: subject.role,
    })),
    verifications: checks,
    ownershipVerified: row.ownershipVerifiedAt !== null,
    serviceLevel: terms?.proposedServiceLevel ?? null,
    financeSetupCompleted: row.financeSetupCompletedAt !== null,
    materialInfo,
    epc:
      epc === null
        ? null
        : { band: epc.band, currentRating: epc.currentRating, expiresOn: epc.expiresOn },
    epcCommissionedAt: property?.epcCommissionedAt ?? null,
    meesExemptionExpiresOn: meesExemption?.expiresOn ?? null,
    licenceRequired:
      kind === "letting" &&
      ((register !== null && register.licenceHeld !== null) ||
        row.hmoLicensed ||
        (licensing !== null && LICENSABLE_REQUIREMENTS.has(licensing.requirement))),
    licenceHeld: register?.licenceHeld ?? licensing?.status === "obtained",
    hasPrimaryPhoto: listing?.primaryPhotoMediaId !== null && listing !== null,
  }
  return input
})

export const evaluateGatesFor = (
  row: InstructionRow,
  listing: ListingRow | null,
  target: "discreet" | "public",
) => Effect.map(gateInputFor(row, listing, target), evaluateLaunchGates)

export const launchGatesFailed = (result: GateResult) =>
  Effect.fail(
    new PreconditionFailed({
      code: "LAUNCH_GATES_FAILED",
      message: "Some launch checks have not passed.",
      details: result.failed.map((gate) => `${gate.code}: ${gate.detail}`),
      gates: result.failed.map((gate) => gate.code),
      riskCodes: [],
    }),
  )

export const writeListingState = Effect.fn("InstructionState.writeListingState")(function* (
  listing: ListingRow,
  next: {
    readonly status: string
    readonly onMarket: boolean
    readonly marketFrom: string | null
    readonly marketTo: string | null
  },
  userId: string | null,
  branchId: string,
) {
  const db = yield* Database
  const ids = yield* Ids
  const [updated] = yield* db
    .update(listings)
    .set({
      status: next.status,
      onMarket: next.onMarket,
      marketFrom: next.marketFrom,
      marketTo: next.marketTo,
    })
    .where(eq(listings.id, listing.id))
    .returning()
    .pipe(Effect.orDie)
  if (updated === undefined) return yield* new NotFound({ entity: "listing", id: listing.id })
  const changes: ReadonlyArray<readonly [string, string | null, string | null]> = [
    ["status", listing.status, next.status],
    ["on_market", String(listing.onMarket), String(next.onMarket)],
    ["market_from", listing.marketFrom, next.marketFrom],
    ["market_to", listing.marketTo, next.marketTo],
  ]
  const changed = changes.filter(([, before, after]) => before !== after)
  if (changed.length > 0) {
    const rows = yield* Effect.forEach(changed, ([field, oldValue, newValue]) =>
      Effect.map(ids.make("changeLog"), (id) => ({
        id,
        organisationId: listing.organisationId,
        propertyId: listing.propertyId,
        listingId: listing.id,
        userId,
        field,
        oldValue,
        newValue,
      })),
    )
    yield* db.insert(propertyChangeLog).values(rows).pipe(Effect.orDie)
  }
  if (listing.status !== next.status) {
    yield* emitEvent(
      listing.organisationId,
      branchId,
      "listing",
      listing.id,
      "listing.status_changed",
    )
  }
  yield* emitEvent(
    listing.organisationId,
    branchId,
    "listing",
    listing.id,
    "listing.market_state_changed",
  )
  return updated
})

export const cancelInstructionTasks = Effect.fn("InstructionState.cancelInstructionTasks")(
  function* (organisationId: string, instructionId: string) {
    const db = yield* Database
    const cancelled = yield* db
      .update(tasks)
      .set({ status: "cancelled" })
      .where(
        and(
          eq(tasks.organisationId, organisationId),
          eq(tasks.instructionId, instructionId),
          eq(tasks.status, "open"),
        ),
      )
      .returning({ id: tasks.id, branchId: tasks.branchId })
      .pipe(Effect.orDie)
    for (const task of cancelled) {
      yield* emitEvent(organisationId, task.branchId, "task", task.id, "task.cancelled")
    }
    return cancelled.length
  },
)

export const addNote = Effect.fn("InstructionState.addNote")(function* (input: {
  readonly organisationId: string
  readonly entityType: string
  readonly entityId: string
  readonly kind: string
  readonly body: string
  readonly restricted: boolean
  readonly authorUserId: string | null
}) {
  const db = yield* Database
  const ids = yield* Ids
  const id = yield* ids.make("note")
  yield* db
    .insert(fileNotes)
    .values({ id, ...input })
    .pipe(Effect.orDie)
})

export const recalculateOwnerCompliance = Effect.fn("InstructionState.recalculateOwnerCompliance")(
  function* (row: InstructionRow, actorUserId: string | null) {
    if (
      row.signedAt === null ||
      row.revokedAt !== null ||
      CLOSED_INSTRUCTION_STATUSES.has(row.status)
    ) {
      return row
    }
    const db = yield* Database
    const audit = yield* Audit
    const at = yield* now
    const listing = yield* db.query.listings
      .findFirst({ where: { instructionId: row.id } })
      .pipe(Effect.orDie)
    const result = evaluateLaunchGates(yield* gateInputFor(row, listing ?? null, "discreet"))
    const cleared = !result.failed.some((gate) => OWNER_COMPLIANCE_GATES.has(gate.code))
    const clearedAt = cleared ? (row.ownerComplianceClearedAt ?? at) : null
    const status = instructionStatusFor({
      revokedAt: null,
      completed: false,
      withdrawn: false,
      signedAt: row.signedAt,
      contractSent: row.status === "contract_sent",
      ownerComplianceClearedAt: clearedAt,
      listingLaunched: row.status === "active",
    })
    const sameClearance = (clearedAt === null) === (row.ownerComplianceClearedAt === null)
    if (sameClearance && status === row.status) return row
    const [updated] = yield* db
      .update(instructions)
      .set({ ownerComplianceClearedAt: clearedAt, status })
      .where(eq(instructions.id, row.id))
      .returning()
      .pipe(Effect.orDie)
    if (updated === undefined) return row
    const topic =
      cleared && row.ownerComplianceClearedAt === null
        ? "instruction.owner_compliance_cleared"
        : "instruction.updated"
    yield* emitEvent(row.organisationId, row.branchId, "instruction", row.id, topic)
    yield* audit.record({
      organisationId: row.organisationId,
      actorUserId,
      entityType: "instruction",
      entityId: row.id,
      action: cleared
        ? "instruction.owner_compliance_cleared"
        : "instruction.owner_compliance_reopened",
    })
    return updated
  },
)

const RECALCULABLE_STATUSES = ["owner_checks", "pre_marketing", "active"]

export const instructionsForParty = Effect.fn("InstructionState.instructionsForParty")(function* (
  organisationId: string,
  partyId: string,
) {
  const db = yield* Database
  return yield* db
    .select()
    .from(instructions)
    .where(
      and(
        eq(instructions.organisationId, organisationId),
        isNull(instructions.revokedAt),
        inArray(instructions.status, ["draft", "contract_sent", ...RECALCULABLE_STATUSES]),
        or(
          sql`${instructions.ownerPartyIds} @> ARRAY[${partyId}]::text[]`,
          sql`${instructions.propertyId} IN (SELECT property_id FROM property_owners WHERE party_id = ${partyId})`,
        ),
      ),
    )
    .pipe(Effect.orDie)
})

export const recalculateForParty = Effect.fn("InstructionState.recalculateForParty")(function* (
  organisationId: string,
  partyId: string,
  actorUserId: string | null,
) {
  const rows = yield* instructionsForParty(organisationId, partyId)
  yield* Effect.forEach(rows, (row) => recalculateOwnerCompliance(row, actorUserId), {
    discard: true,
  })
})

export const revokeInstructionRow = Effect.fn("InstructionState.revokeInstructionRow")(
  function* (input: {
    readonly row: InstructionRow
    readonly reason: RevocationReason
    readonly note: string
    readonly actorUserId: string | null
  }) {
    const { row } = input
    if (row.revokedAt !== null || row.status === "revoked") {
      return yield* preconditionFailed("INVALID_TRANSITION", "This instruction is already revoked.")
    }
    if (row.status === "completed") {
      return yield* preconditionFailed(
        "INVALID_TRANSITION",
        "A completed instruction cannot be revoked.",
      )
    }
    const db = yield* Database
    const audit = yield* Audit
    const at = yield* now
    const [updated] = yield* db
      .update(instructions)
      .set({ revokedAt: at, revocationReason: input.reason, status: "revoked" })
      .where(eq(instructions.id, row.id))
      .returning()
      .pipe(Effect.orDie)
    if (updated === undefined) return yield* new NotFound({ entity: "instruction", id: row.id })
    const listing = yield* db.query.listings
      .findFirst({ where: { instructionId: row.id } })
      .pipe(Effect.orDie)
    if (listing !== undefined && !TERMINAL_LISTING_STATUSES.has(listing.status)) {
      yield* writeListingState(
        listing,
        {
          status: "withdrawn",
          onMarket: false,
          marketFrom: listing.marketFrom,
          marketTo: listing.marketTo,
        },
        input.actorUserId,
        row.branchId,
      )
    }
    yield* cancelInstructionTasks(row.organisationId, row.id)
    yield* addNote({
      organisationId: row.organisationId,
      entityType: "instruction",
      entityId: row.id,
      kind: "revocation",
      body: input.note,
      restricted: false,
      authorUserId: input.actorUserId,
    })
    yield* audit.record({
      organisationId: row.organisationId,
      actorUserId: input.actorUserId,
      entityType: "instruction",
      entityId: row.id,
      action: "instruction.revoked",
      detail: input.reason === "aml_failed" ? null : input.reason,
    })
    yield* emitEvent(row.organisationId, row.branchId, "instruction", row.id, "instruction.revoked")
    return updated
  },
)

export const declineInstruction = Effect.fn("InstructionState.declineInstruction")(function* (
  row: InstructionRow,
  actorUserId: string | null,
) {
  if (row.revokedAt !== null || row.status === "revoked" || row.status === "completed") return row
  const revoked = yield* revokeInstructionRow({
    row,
    reason: "aml_failed",
    note: NEUTRAL_DECLINE_NOTE,
    actorUserId,
  })
  const subjects = yield* instructionSubjects(row)
  yield* queueMessages(subjects.owners, ["email"], {
    organisationId: row.organisationId,
    template: "instruction_declined",
    subject: NEUTRAL_OWNER_MESSAGE.subject,
    body: NEUTRAL_OWNER_MESSAGE.body,
    relatedEntity: "instruction",
    relatedId: row.id,
  })
  return revoked
})

export const placeHold = Effect.fn("InstructionState.placeHold")(function* (
  row: InstructionRow,
  reportedByUserId: string,
  reportText: string,
) {
  const db = yield* Database
  const ids = yield* Ids
  const audit = yield* Audit
  const id = yield* ids.make("complianceHold")
  const [hold] = yield* db
    .insert(complianceHolds)
    .values({
      id,
      organisationId: row.organisationId,
      instructionId: row.id,
      status: "active",
      reportedByUserId,
      reportText,
    })
    .returning()
    .pipe(Effect.orDie)
  if (hold === undefined) return yield* Effect.die("Compliance hold insert returned no row")
  yield* audit.record({
    organisationId: row.organisationId,
    actorUserId: reportedByUserId,
    entityType: "compliance_hold",
    entityId: id,
    action: "compliance.hold_placed",
    detail: reportText,
    restricted: true,
  })
  yield* emitRestricted(
    row.organisationId,
    row.branchId,
    "instruction",
    row.id,
    "compliance.hold_placed",
  )
  yield* emitEvent(row.organisationId, row.branchId, "instruction", row.id, "instruction.updated")
  return hold
})
