import { Effect } from "effect"
import { FinanceSetup, type StaffActor } from "@proply/contracts/appraisal"
import { LIMITS, type Action, type Member, type Terms } from "@proply/contracts/lettings"
import {
  Database,
  eq,
  lettingChecks,
  tenancies,
  tenancyParties,
  tenancyTerms,
  lettingMoveIns,
  tenancyApplications,
} from "@proply/db"
import { Ids, References, decodeStored, requireRole } from "../platform"
import { getHolding } from "./holding"
import { provision } from "./offers"
import {
  applicationMembers,
  checksFor,
  invalidateChanged,
  memberFigures,
  readiness,
  validateRoster,
} from "./people"
import {
  blocked,
  changeListing,
  checkTerms,
  conflict,
  corporate,
  currentTerms,
  ensureAvailable,
  invalid,
  link,
  record,
  rosterData,
  stringValue,
  termEnd,
  today,
  type ApplicationRow,
  type PropertyScope,
} from "./shared"
import { unsigned } from "./signing"
import { depositCaps, getTenancy } from "./tenancy"

const financialTerms = Effect.fn("Lettings.financialTerms")(function* (source: PropertyScope) {
  const { fees, instruction } = source
  const finance =
    instruction.financeSetup === null
      ? null
      : yield* decodeStored(FinanceSetup, { table: "instructions", rowId: instruction.id })(
          instruction.financeSetup,
        ).pipe(Effect.mapError(() => invalid("Check the financial setup on the instruction.")))
  const value = fees.managementFeeValue
  let managementFeeValue: bigint | null = null
  if (value !== null) {
    const amount =
      fees.managementFeeType === "percentage" ? Number(value.toFixed(2).replace(".", "")) : value
    if (
      value < 0 ||
      !Number.isSafeInteger(amount) ||
      (fees.managementFeeType === "percentage" &&
        (Number(value.toFixed(2)) !== value || BigInt(amount) > LIMITS.maxFeeBps))
    )
      return yield* invalid("Use a fee in pence or a percentage of up to 50%.")
    managementFeeValue = BigInt(amount)
  }
  return {
    initialFeePence: BigInt(fees.setupFeePence ?? 0) + BigInt(fees.inventoryFeePence ?? 0),
    managementFeeType: fees.managementFeeType,
    managementFeeValue,
    vatType: fees.vatType,
    lettingMinimumBalancePence: BigInt(finance?.minimumBalancePence ?? 0),
    landlordWalPence: finance?.landlordWalPence == null ? null : BigInt(finance.landlordWalPence),
  }
})

type ServiceOptions = Pick<
  Action<"updateTenancy">,
  "serviceLevel" | "landlordStatementFrequency" | "tdpScheme" | "tenantBankReference"
>
interface OpenTerms extends Terms {
  readonly depositPence: bigint
  readonly members: readonly Member[]
}
const saveParties = Effect.fn("Lettings.saveParties")(function* (
  tenancyId: string,
  members: readonly Member[],
) {
  const db = yield* Database
  yield* db.delete(tenancyParties).where(eq(tenancyParties.tenancyId, tenancyId)).pipe(Effect.orDie)
  yield* db
    .insert(tenancyParties)
    .values(
      members.map(({ partyId, role, dateOfBirth }) => ({ tenancyId, partyId, role, dateOfBirth })),
    )
    .pipe(Effect.orDie)
})
export const saveOpen = Effect.fn("Lettings.open")(function* (
  actor: StaffActor,
  source: PropertyScope,
  input: OpenTerms,
  options: ServiceOptions | null,
  applicationId: string | null,
  existingId: string | null,
) {
  const db = yield* Database
  const ids = yield* Ids
  const id = existingId ?? (yield* ids.make("tenancy"))
  const terms = yield* currentTerms(input)
  const { depositPence, members } = input
  const { instruction } = source
  const landlordPartyId = instruction.ownerPartyIds[0]
  if (!landlordPartyId || members.some((m) => instruction.ownerPartyIds.includes(m.partyId)))
    return yield* invalid("Check the landlord and applicant details.")
  yield* checkTerms(source, terms, depositPence, !applicationId && !existingId)
  yield* ensureAvailable(source, terms, applicationId, existingId)
  const lead = yield* validateRoster(actor, terms, members)
  const serviceLevel = options?.serviceLevel ?? source.serviceLevel
  if (serviceLevel !== source.serviceLevel) yield* requireRole(actor, ["manager", "admin"])
  const tdpScheme = options?.tdpScheme ?? "none"
  if (
    (tdpScheme === "deposit_replacement_scheme" && depositPence !== 0n) ||
    (corporate(terms) && tdpScheme !== "none")
  )
    return yield* invalid("Check the scheme against the tenancy type and cash deposit.")
  const { startDate } = terms
  const endDate = termEnd(terms)
  const data = {
    ...terms,
    leadTenantId: lead.partyId,
    depositPence,
    serviceLevel,
    depositHeldBy: serviceLevel === "let_only" ? "landlord" : "agent",
    tdpScheme,
    landlordStatementFrequency: options?.landlordStatementFrequency ?? "monthly",
    tenantBankReference: options?.tenantBankReference ?? null,
    firstRentDueDate: startDate,
    endDate,
    nextRentDueDate: startDate,
    nextStatementDueDate: startDate,
    nextPayLandlordDueDate: startDate,
    ...(yield* financialTerms(source)),
  }
  const term = {
    tenancyId: id,
    startDate,
    endDate,
    termMonths: terms.termMonths,
    rentPence: terms.rentPence,
  }
  if (existingId) {
    const t = yield* getTenancy(actor, existingId)
    if (terms.startDate < t.originalTermStartDate)
      return yield* invalid(
        "Start a new tenancy to move the first due date before the original term.",
      )
    if (t.status !== "open" || terms.roomId !== t.roomId)
      return yield* conflict("Only an open tenancy on the same property or room can be edited.")
    if (applicationId) {
      const hd = yield* getHolding(applicationId)
      if (
        hd &&
        !hd.disposedAt &&
        !corporate(terms) &&
        hd.amountPence > depositCaps(terms).holdingPence
      )
        return yield* invalid("Refund the holding deposit before reducing the rent.")
    }
    yield* unsigned(t)
    const bills = yield* db.query.lettingInvoices
      .findFirst({ where: { tenancyId: id, status: { ne: "cancelled" } } })
      .pipe(Effect.orDie)
    if (bills) return yield* blocked("Reverse existing charges before changing terms.")
    yield* invalidateChanged(id, t.parties, members)
    yield* db
      .update(tenancies)
      .set({ ...data, version: t.version + 1 })
      .where(eq(tenancies.id, id))
      .pipe(Effect.orDie)
    yield* db
      .update(tenancyTerms)
      .set(term)
      .where(eq(tenancyTerms.tenancyId, id))
      .pipe(Effect.orDie)
  } else {
    const reference = yield* (yield* References).next(actor.organisationId, "TEN")
    yield* db
      .insert(tenancies)
      .values({
        ...provision(source),
        ...data,
        id,
        reference,
        applicationId,
        landlordPartyId,
        originalTermStartDate: startDate,
      })
      .pipe(Effect.orDie)
    yield* db
      .insert(tenancyTerms)
      .values({ ...term, id: yield* ids.make("tenancyTerm") })
      .pipe(Effect.orDie)
    yield* db.insert(lettingMoveIns).values({ tenancyId: id }).pipe(Effect.orDie)
    if (applicationId) {
      const checks = yield* db.query.lettingChecks
        .findMany({ where: { subjectId: applicationId, current: true } })
        .pipe(Effect.orDie)
      for (const check of checks)
        yield* db
          .insert(lettingChecks)
          .values({ ...check, id: yield* ids.make("lettingCheck"), subjectId: id })
          .pipe(Effect.orDie)
    }
    yield* changeListing(actor, source, terms.roomId, "let_agreed")
  }
  yield* saveParties(id, members)
  return yield* record(
    actor,
    source.branchId,
    link("tenancy", id),
    existingId ? "tenancy.updated" : "tenancy.created",
    stringValue({ terms, serviceLevel, applicationId, partyIds: members.map((m) => m.partyId) }),
  )
})

export const acceptApplication = Effect.fn("Lettings.accept")(function* (
  actor: StaffActor,
  source: PropertyScope,
  app: ApplicationRow,
) {
  const terms = yield* currentTerms(app)
  const members = yield* applicationMembers(app.id)
  const checks = yield* checksFor(actor, app.id)
  const issues = readiness(memberFigures(yield* rosterData(actor, members), terms), checks, terms)
  if (issues.length) return yield* blocked("Complete pre-tenancy checks.", issues)
  const hd = yield* getHolding(app.id)
  if (hd && !hd.disposedAt && hd.agreementDeadlineAt <= (yield* today))
    return yield* blocked("Settle the expired holding deposit before conversion.")
  const result = yield* saveOpen(
    actor,
    source,
    { ...terms, depositPence: app.depositPence, members },
    null,
    app.id,
    null,
  )
  yield* (yield* Database)
    .update(tenancyApplications)
    .set({ convertedTenancyId: result.id, status: "accepted", version: app.version + 1 })
    .where(eq(tenancyApplications.id, app.id))
    .pipe(Effect.orDie)
  yield* record(
    actor,
    app.branchId,
    link("application", app.id),
    "lettings.application.accepted",
    result.id,
  )
  return result
})
