import { Effect } from "effect"
import { FinanceSetup, type StaffActor } from "@proply/contracts/appraisal"
import { LIMITS, type Action, type TenancySnapshot } from "@proply/contracts/lettings"
import {
  Database,
  diaryEvents,
  eq,
  lettingMoveIns,
  sql,
  tenancies,
  tenancyApplications,
} from "@proply/db"
import {
  configureBilling,
  createCharge,
  getTenancyBalances,
  listTenancyInvoices,
} from "../accounting"
import { addLondonDays, addLondonMonths, londonDayStart } from "../appraisal/domain/dates"
import { publicLinks, queueMessages } from "../appraisal/services/messages"
import { getComplianceReadiness, getProgramme } from "../compliance"
import { decodeStored, Ids, now } from "../platform"
import { LETTINGS } from "./config"
import { dispose, getHolding } from "./holding"
import { checksFor, liable, memberFigures, occupiers, readiness, validateRoster } from "./people"
import { followUp, retire, schedule, startProtection } from "./reminders"
import {
  blocked,
  changeListing,
  checkTerms,
  corporate,
  ensureAvailable,
  invalid,
  link,
  people,
  record,
  rosterData,
  scope,
  stringValue,
  today,
  type PropertyScope,
} from "./shared"
import { voidUnsigned, verifySignatures } from "./signing"
import { firstDemand } from "./tenancy"

export const account = (t: TenancySnapshot) => ({ branchId: t.branchId, tenancyId: t.id })

const headcount = Effect.fn("Lettings.headcount")(function* (t: TenancySnapshot) {
  const db = yield* Database
  const others = yield* db.query.tenancies
    .findMany({
      where: {
        organisationId: t.organisationId,
        propertyId: t.propertyId,
        status: { in: ["active", "ending"] },
      },
    })
    .pipe(Effect.orDie)
  const ids = others
    .filter((o) => o.id !== t.id && (!o.vacateDate || o.vacateDate >= t.startDate))
    .map((o) => o.id)
  const occupied = ids.length
    ? yield* db.query.tenancyParties
        .findMany({ where: { tenancyId: { in: ids }, role: { ne: "guarantor" } } })
        .pipe(Effect.orDie)
    : []
  return (
    occupied.filter((m) => !m.movedOutDate || m.movedOutDate >= t.startDate).length +
    t.parties.filter((m) => m.role !== "guarantor").length
  )
})

export const activationReadiness = Effect.fn("Lettings.readiness")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
) {
  const members = memberFigures(yield* rosterData(actor, t.parties), t)
  const checks = yield* checksFor(actor, t.id)
  const issues = readiness(members, checks, t)
  const adultPartyIds = occupiers(members, t.startDate).map((m) => m.partyId)
  const compliance = yield* getComplianceReadiness(actor, {
    propertyId: t.propertyId,
    tenancyId: t.id,
    asOf: t.startDate,
    adultPartyIds,
  })
  issues.push(...compliance.lettingBlockers, ...compliance.moveInBlockers)
  if (t.isHmo) {
    const licences = compliance.certificates.filter(
      (c) => c.verified && ["hmo_licence", "additional_licensing"].includes(c.certificateType),
    )
    for (const certificate of licences) {
      const programme = yield* getProgramme(actor, certificate.programmeId)
      const licence = programme.events.find((event) => event.id === certificate.eventId)?.data
        .certificate?.licence
      if (licence?.maxOccupiers && licence.maxOccupiers < (yield* headcount(t)))
        issues.push("The named occupiers exceed the registered HMO licence capacity.")
    }
    const types = new Set(
      compliance.certificates.filter((c) => c.verified).map((c) => c.certificateType),
    )
    if (!types.has("fire_alarm_grade_a") && !types.has("fire_alarm_grade_d"))
      issues.push("Verify the HMO fire alarm certificate.")
    if (!types.has("fire_door_assessment") || !types.has("emergency_lighting_safety"))
      issues.push("Verify fire doors and emergency lighting.")
  }
  if (t.jurisdiction !== "england")
    issues.push("This tenancy requires a jurisdiction-specific review.")
  if (t.serviceLevel !== "let_only") {
    if (
      !t.managementFeeType ||
      t.managementFeeValue === null ||
      (t.managementFeeType === "percentage" && t.managementFeeValue > LIMITS.maxFeeBps)
    )
      issues.push("Confirm the management fee on the instruction.")
    if (t.serviceLevel === "fully_managed" && t.landlordWalPence === null)
      issues.push("Confirm the landlord works authorisation limit.")
    if (
      t.depositPence > 0n &&
      !corporate(t) &&
      ["none", "deposit_replacement_scheme"].includes(t.tdpScheme)
    )
      issues.push("Select a deposit protection scheme.")
  }
  return { issues: [...new Set(issues)], adultPartyIds, checks }
})

const bill = Effect.fn("Lettings.bill")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  vatRegistered: boolean,
) {
  const target = account(t)
  const collect = t.serviceLevel !== "let_only"
  const existing = yield* listTenancyInvoices(actor, target)
  if (existing.some((i) => i.status !== "cancelled"))
    return yield* blocked("Resolve existing opening charges before activation.")
  yield* configureBilling(actor, {
    ...target,
    idempotencyKey: "billing:" + t.id,
    feeBps: t.managementFeeType === "percentage" ? Number(t.managementFeeValue) : 0,
    vatRegistered,
    autoBill: collect,
  })
  const { amountPence, dueDate, nextDueDate, idempotencyKey } = firstDemand(
    t.id,
    t.firstRentDueDate,
    t,
  )
  const rent = collect
    ? yield* createCharge(actor, {
        ...target,
        idempotencyKey,
        kind: "rent_demand",
        dueDate,
        description: "Rent demand",
        amountPence,
        vat: "exempt",
        inclusive: true,
      })
    : null
  const deposit =
    collect && t.depositPence > 0n
      ? yield* createCharge(actor, {
          ...target,
          idempotencyKey: "deposit:" + t.id,
          kind: "deposit_invoice",
          dueDate,
          description: "Security deposit",
          amountPence: t.depositPence,
          vat: "exempt",
          inclusive: true,
        })
      : null
  const fee =
    t.initialFeePence > 0n
      ? yield* createCharge(actor, {
          ...target,
          idempotencyKey: "setup:" + t.id,
          kind: "landlord_invoice",
          dueDate,
          description: "Letting setup and inventory",
          amountPence: t.initialFeePence,
          vat: vatRegistered ? "standard" : "exempt",
          inclusive: t.vatType === "inc_vat",
        })
      : null
  return {
    nextRentDueDate: collect ? nextDueDate : null,
    rentInvoiceId: rent?.id ?? null,
    depositInvoiceId: deposit?.id ?? null,
    feeInvoiceId: fee?.id ?? null,
  }
})

const settle = Effect.fn("Lettings.settle")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  action: Action<"activate">,
  signedOn: string,
) {
  const db = yield* Database
  const { holdingAction, consent } = action
  if (t.applicationId) {
    const [app] = yield* db
      .select()
      .from(tenancyApplications)
      .where(eq(tenancyApplications.id, t.applicationId))
      .for("update")
      .pipe(Effect.orDie)
    if (
      !app ||
      app.convertedTenancyId !== t.id ||
      app.organisationId !== t.organisationId ||
      app.branchId !== t.branchId
    )
      return yield* blocked("Check the linked application.")
    const holding = yield* getHolding(app.id)
    if (holding && !holding.disposedAt) {
      if (!holdingAction || !consent)
        return yield* blocked(
          "Record a refund reference or the tenant’s written consent for allocation.",
        )
      const target =
        holdingAction === "refund"
          ? "refund"
          : holdingAction === "apply_to_deposit"
            ? "deposit"
            : "rent"
      if (
        target !== "refund" &&
        (t.serviceLevel === "let_only" ||
          app.leadTenantId !== t.leadTenantId ||
          holding.amountPence > (target === "deposit" ? t.depositPence : t.rentPence))
      )
        return yield* blocked("Refund the holding deposit or choose a qualifying charge.")
      const status = yield* dispose(actor, holding, target, consent, t.id, signedOn)
      yield* db
        .update(tenancyApplications)
        .set({ version: app.version + 1 })
        .where(eq(tenancyApplications.id, app.id))
        .pipe(Effect.orDie)
      yield* record(
        actor,
        t.branchId,
        link("application", app.id),
        "holding_deposit." + status,
        t.id,
      )
      if (target === "deposit" && !corporate(t)) yield* startProtection(t, yield* today)
      return
    }
  }
  if (holdingAction) return yield* invalid("There is no holding deposit to settle.")
})

const inspectionSlot = Effect.fn("Lettings.inspection")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  kind: string,
  date: string,
) {
  const db = yield* Database
  const id = yield* (yield* Ids).make("appointment")
  yield* db
    .insert(diaryEvents)
    .values({
      ...scope(actor, t.branchId),
      id,
      propertyId: t.propertyId,
      assignedUserId: actor.userId,
      kind,
      startAt: londonDayStart(date),
      endAt: londonDayStart(addLondonDays(date, 1)),
      busy: false,
      status: "proposed",
    })
    .pipe(Effect.orDie)
  yield* schedule(
    t,
    kind,
    date,
    kind === "check_in" ? "Complete move-in and release keys." : "Arrange the routine inspection.",
    false,
  )
  return id
})

export const activate = Effect.fn("Lettings.activate")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  source: PropertyScope,
  action: Action<"activate">,
) {
  const db = yield* Database
  const {
    writtenTermsProof,
    representativeId,
    replacementProof,
    licenceCapacity,
    agreementId,
    deedId,
    vatRegistered,
  } = action
  const managed = t.serviceLevel === "fully_managed"
  const collect = t.serviceLevel !== "let_only"
  if (t.startDate < (yield* today) || t.firstRentDueDate !== t.startDate)
    return yield* blocked("Check the start date and first rent date.")
  if (
    t.propertyId !== source.property.id ||
    t.instructionId !== source.instruction.id ||
    !source.instruction.ownerPartyIds.includes(t.landlordPartyId)
  )
    return yield* blocked("Check the instruction and landlord.")
  yield* checkTerms(source, t, t.depositPence)
  yield* ensureAvailable(source, t, t.applicationId, t.id)
  const lead = yield* validateRoster(actor, t, t.parties)
  if (
    t.leadTenantId !== lead.partyId ||
    t.parties.some((m) => source.instruction.ownerPartyIds.includes(m.partyId))
  )
    return yield* invalid("Confirm the tenant and landlord parties.")
  const { issues, adultPartyIds, checks } = yield* activationReadiness(actor, t)
  const prior = yield* db.query.lettingMoveIns
    .findFirst({ where: { tenancyId: t.id } })
    .pipe(Effect.orDie)
  if (prior?.representativeId && prior.representativeId !== representativeId)
    issues.push("The company representative must match the invitation.")
  if (prior?.writtenTermsProof && prior.writtenTermsProof !== writtenTermsProof)
    issues.push("Use the written information reference recorded for the invitation.")
  if (!corporate(t) && !writtenTermsProof)
    issues.push("Record delivery of written tenancy information before signing.")
  if (corporate(t) && (!representativeId || !adultPartyIds.includes(representativeId)))
    issues.push("Confirm the authorised company signatory.")
  if (!corporate(t) && representativeId)
    issues.push("Remove the company signatory for a residential letting.")
  if (t.tdpScheme === "deposit_replacement_scheme" && (!replacementProof || t.depositPence !== 0n))
    issues.push("Confirm the voluntary replacement agreement and remove any cash deposit.")
  if (t.isHmo) {
    if (!licenceCapacity || licenceCapacity < (yield* headcount(t)))
      issues.push("Confirm the HMO licence capacity for everyone in the property.")
  }
  if (collect) {
    const finance = yield* decodeStored(FinanceSetup, {
      table: "instructions",
      rowId: source.instruction.id,
    })(source.instruction.financeSetup).pipe(Effect.option)
    if (finance["_tag"] === "None" || !finance.value.bankAccountVerified)
      issues.push("Verify the landlord bank and financial setup.")
  }
  if (issues.length) return yield* blocked("Complete the pre-tenancy checks.", issues)
  const signedOn = yield* verifySignatures(actor, t, source, action)
  yield* db
    .update(lettingMoveIns)
    .set({ agreementId })
    .where(eq(lettingMoveIns.tenancyId, t.id))
    .pipe(Effect.orDie)
  const { nextRentDueDate, ...invoices } = yield* bill(actor, t, vatRegistered)
  yield* settle(actor, t, action, signedOn)
  const [moved] = yield* db
    .update(lettingMoveIns)
    .set({
      ...invoices,
      agreementId,
      deedId,
      representativeId,
      writtenTermsProof,
      replacementProof,
      licenceCapacity,
    })
    .where(eq(lettingMoveIns.tenancyId, t.id))
    .returning()
    .pipe(Effect.orDie)
  if (!moved) return yield* blocked("Missing move-in record.")
  const nextInspectionDate = managed
    ? addLondonMonths(t.startDate, LETTINGS.inspectionMonths)
    : null
  yield* db
    .update(tenancies)
    .set({
      status: "active",
      activatedAt: yield* now,
      managementAuthority: managed ? "agency_managed" : "landlord_self_managed",
      nextRentDueDate,
      nextStatementDueDate: collect ? t.startDate : null,
      nextPayLandlordDueDate: collect ? t.startDate : null,
      nextInspectionDate,
      version: sql`${tenancies.version}+1`,
    })
    .where(eq(tenancies.id, t.id))
    .pipe(Effect.orDie)
  yield* changeListing(actor, source, t.roomId, "let")
  for (const c of checks) if (c.followUpOn) yield* followUp(t, c.partyId, c.followUpOn, false)
  const appointments = nextInspectionDate
    ? [
        yield* inspectionSlot(actor, t, "check_in", t.startDate),
        yield* inspectionSlot(actor, t, "routine_inspection", nextInspectionDate),
      ]
    : []
  const recipients = yield* people(actor, [
    ...source.instruction.ownerPartyIds,
    ...t.parties.filter(liable).map((p) => p.partyId),
  ])
  const links = yield* publicLinks
  const queued = yield* queueMessages(recipients, ["email"], {
    organisationId: actor.organisationId,
    template: "lettings",
    relatedEntity: "tenancy",
    relatedId: t.id,
    subject: "Tenancy " + t.reference,
    body:
      "Your tenancy starts on " +
      t.startDate +
      ". Contact your agent to confirm the key handover." +
      (managed ? " Sign in to the resident portal at " + links.residentUrl : ""),
  })
  if (queued < recipients.length)
    yield* schedule(
      t,
      "welcome",
      yield* today,
      "Contact parties who could not receive the tenancy confirmation.",
    )
  return yield* record(
    actor,
    t.branchId,
    link("tenancy", t.id),
    "tenancy.activated",
    stringValue({
      serviceLevel: t.serviceLevel,
      agreementId,
      deedId,
      ...invoices,
      appointments,
      queued,
    }),
  )
})

export const cancel = Effect.fn("Lettings.cancel")(function* (
  actor: StaffActor,
  t: TenancySnapshot,
  source: PropertyScope,
  action: Action<"cancel">,
) {
  const db = yield* Database
  yield* voidUnsigned(actor, t, action.reason)
  const balances = yield* getTenancyBalances(actor, account(t))
  const issues = Object.entries(balances)
    .filter(([, amount]) => amount !== 0n)
    .map(([name, amount]) => name + " " + amount)
  for (const i of yield* listTenancyInvoices(actor, account(t)))
    if (i.status !== "cancelled" && i.balancePence !== 0n) issues.push(i.id)
  const hd = t.applicationId ? yield* getHolding(t.applicationId) : null
  if (hd && !hd.disposedAt) issues.push("Settle the holding deposit on the application first.")
  if (issues.length)
    return yield* blocked("Clear charges and balances before cancellation.", issues)
  yield* db
    .update(tenancies)
    .set({
      status: "cancelled",
      cancelledAt: yield* now,
      nextRentDueDate: null,
      nextStatementDueDate: null,
      nextPayLandlordDueDate: null,
      nextInspectionDate: null,
      renewalReminderDate: null,
      version: t.version + 1,
    })
    .where(eq(tenancies.id, t.id))
    .pipe(Effect.orDie)
  yield* retire(t.id)
  yield* changeListing(actor, source, t.roomId, action.reopenListing ? "available" : "withdrawn")
  return yield* record(actor, t.branchId, link("tenancy", t.id), "tenancy.cancelled", action.reason)
})
