import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  DecantTenancy,
  type Action,
  type DecantCase,
  type DecantPosting,
  type Intake,
} from "@proply/contracts/decants"
import {
  and,
  eq,
  Database,
  tenancies,
  parties,
  properties,
  complianceEvents,
  complianceProgrammes,
  documents,
  esignEnvelopes,
  keySets,
  inArray,
  isNull,
  journalEntries,
  maintenanceIssues,
} from "@proply/db"
import {
  setRentAbatement,
  applyAbatement,
  hasComplaintHold,
  isEnvelopeCompleted,
  listTenancyInvoices,
  getTenancyBalances,
  postJournal,
  processAccountingRequest,
} from "../accounting"
import { addLondonDays, londonDate, londonDayStart } from "../appraisal/domain/dates"
import { getComplianceReadiness } from "../compliance"
import { getTenancyForDecant, listActiveOccupiers } from "../lettings"
import { getRepairProgress, intakeMaintenance } from "../maintenance"
import { now } from "../platform"
import { checkoutDecantKeys, keySetAvailable, returnDecantKeys } from "../viewing"
import { settleOriginal } from "./surrender"
import { fail, inSitu, rentCredit, type Draft } from "./rules"

const missing = () => fail("NOT_FOUND", "This record is unavailable in the selected branch.")
const gate = (message: string) => fail("HABITABILITY_SIGNOFF_INCOMPLETE", message)
export const hasDecantHold = Effect.fn("Decants.hold")(function* (
  actor: StaffActor,
  propertyId: string,
) {
  const db = yield* Database
  const [property] = yield* db
    .select()
    .from(properties)
    .where(
      and(
        eq(properties.organisationId, actor.organisationId),
        eq(properties.id, propertyId),
        inArray(properties.branchId, [...actor.branchIds]),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!property) return yield* missing()
  return property.decantHold
})
export const lockTenancy = Effect.fn("Decants.tenancy")(function* (
  actor: StaffActor,
  tenancyId: string,
) {
  const db = yield* Database
  const today = londonDate(yield* now)
  const [locked] = yield* db
    .select({ id: tenancies.id })
    .from(tenancies)
    .where(
      and(
        eq(tenancies.id, tenancyId),
        eq(tenancies.organisationId, actor.organisationId),
        inArray(tenancies.branchId, [...actor.branchIds]),
        isNull(tenancies.archivedAt),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!locked) return yield* missing()
  const t = yield* getTenancyForDecant(actor, tenancyId).pipe(Effect.mapError(missing))
  if (t.status !== "active" || t.startDate > today || (t.vacateDate && t.vacateDate < today))
    return yield* fail("INVALID_TRANSITION", "Select a current active tenancy.")
  const { organisationId, propertyId, branchId } = t
  const [property] = yield* db
    .select()
    .from(properties)
    .where(
      and(
        eq(properties.id, propertyId),
        eq(properties.branchId, branchId),
        eq(properties.organisationId, organisationId),
        isNull(properties.archivedAt),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (!property) return yield* missing()
  const adults = yield* listActiveOccupiers(actor, { organisationId, branchId, propertyId }).pipe(
    Effect.mapError(missing),
  )
  const adultPartyIds = adults.find((a) => a.tenancyId === tenancyId)?.partyIds ?? []
  const affectedOccupierPartyIds = t.parties
    .filter(
      (p) =>
        (!p.movedOutDate || p.movedOutDate >= today) && (!p.movedInDate || p.movedInDate <= today),
    )
    .map((p) => p.partyId)
  const people = yield* db
    .select()
    .from(parties)
    .where(
      and(
        eq(parties.organisationId, organisationId),
        inArray(parties.id, [...affectedOccupierPartyIds, t.landlordPartyId]),
      ),
    )
    .pipe(Effect.orDie)
  const owner = people.find((p) => p.id === t.landlordPartyId)
  if (
    !owner ||
    !adultPartyIds.includes(t.leadTenantId) ||
    affectedOccupierPartyIds.some((id) => !people.some((p) => p.id === id))
  )
    return yield* fail("EVIDENCE_REQUIRED", "Check the active tenancy parties and lead tenant.")
  const adultsByLead = [t.leadTenantId, ...adultPartyIds.filter((id) => id !== t.leadTenantId)]
  const emails = adultsByLead.flatMap((id) => {
    const email = people
      .find((person) => person.id === id)
      ?.email?.trim()
      .toLowerCase()
    return email ? [email] : []
  })
  return yield* Schema.decodeUnknownEffect(Schema.toType(DecantTenancy))({
    organisationId,
    branchId,
    propertyId,
    tenancyId,
    reference: t.reference,
    address: [property.line1, property.town, property.postcode].join(", "),
    landlordPartyId: t.landlordPartyId,
    landlordEmail: owner.email?.trim().toLowerCase() || null,
    rentFrequency: t.rentFrequencyUnit,
    rentFrequencyCount: t.rentFrequencyCount,
    rentPence: t.rentPence,
    startDate: t.originalTermStartDate,
    adultPartyIds: adultsByLead,
    affectedOccupierPartyIds,
    adultEmails: [...new Set(emails)],
    serviceLevel: t.serviceLevel,
  }).pipe(
    Effect.mapError(() =>
      fail("EVIDENCE_REQUIRED", "Review the tenancy and occupier contact details."),
    ),
  )
})
export const repairProgress = Effect.fn("Decants.repairs")(function* (
  actor: StaffActor,
  item: DecantCase,
) {
  const db = yield* Database
  const ids = item.intake.maintenanceIssueIds
  if (ids.length)
    yield* db
      .select({ id: maintenanceIssues.id })
      .from(maintenanceIssues)
      .where(
        and(
          eq(maintenanceIssues.organisationId, actor.organisationId),
          eq(maintenanceIssues.branchId, item.branchId),
          inArray(maintenanceIssues.id, [...ids]),
        ),
      )
      .for("update")
      .pipe(Effect.orDie)
  const rows = yield* Effect.forEach(ids, (issueId) =>
    getRepairProgress(actor, { branchId: item.branchId, issueId }).pipe(Effect.mapError(missing)),
  )
  if (rows.some((r) => r.propertyId !== item.propertyId)) return yield* missing()
  return rows
})
export const validateSources = Effect.fn("Decants.sources")(function* (
  actor: StaffActor,
  item: DecantCase,
) {
  yield* repairProgress(actor, item)
  if (item.intake.complianceEventId) {
    const db = yield* Database
    const [record] = yield* db
      .select({ id: complianceEvents.id })
      .from(complianceEvents)
      .innerJoin(complianceProgrammes, eq(complianceProgrammes.id, complianceEvents.programmeId))
      .where(
        and(
          eq(complianceEvents.id, item.intake.complianceEventId),
          eq(complianceProgrammes.organisationId, actor.organisationId),
          eq(complianceProgrammes.propertyId, item.propertyId),
          eq(complianceProgrammes.branchId, item.branchId),
        ),
      )
      .pipe(Effect.orDie)
    if (!record) return yield* missing()
  }
})
const checkReadiness = Effect.fn("Decants.readiness")(function* (
  actor: StaffActor,
  item: DecantCase,
) {
  const readiness = yield* getComplianceReadiness(actor, {
    propertyId: item.propertyId,
    tenancyId: item.tenancyId,
    asOf: londonDate(yield* now),
    adultPartyIds: item.tenancy.adultPartyIds,
  }).pipe(Effect.mapError(() => gate("Compliance checks are unavailable.")))
  if (!inSitu(item) && readiness.moveInBlockers.length)
    return yield* gate(readiness.moveInBlockers.join(". "))
  const signOff = item.signOff
  if (!signOff || !item.request) return yield* gate("Missing return inspection.")
  const required = new Set(item.intake.systems)
  if (!inSitu(item)) required.add("smoke_co")
  const valid = (types: string[], documentId: string | null) =>
    readiness.certificates.some(
      (c) =>
        types.includes(c.certificateType) &&
        c.verified &&
        !!c.inspectionDate &&
        c.inspectionDate >= (item.request?.displacementStartDate ?? "") &&
        !!c.documentId &&
        (c.documentId === documentId || c.eventId === documentId),
    )
  if (required.has("gas") && !valid(["gas_safety_cp12"], signOff.gasCertificate))
    return yield* gate("A fresh verified gas certificate must match the register.")
  if (
    required.has("electrical") &&
    !valid(["electrical_eic", "electrical_eicr"], signOff.electricalCertificate)
  )
    return yield* gate("A fresh verified electrical report must match the register.")
  if (required.has("asbestos") && !valid(["asbestos_check"], signOff.asbestosClearance))
    return yield* gate("Record verified asbestos clearance.")
  if (
    required.has("smoke_co") &&
    (!signOff.alarmTest ||
      !valid(["smoke_alarm"], signOff.alarmTest) ||
      !readiness.certificates.some(
        (c) =>
          c.certificateType === "carbon_monoxide" &&
          c.verified &&
          c.inspectionDate &&
          c.inspectionDate >= (item.request?.displacementStartDate ?? ""),
      ))
  )
    return yield* gate("Verify smoke and carbon monoxide checks after the works.")
  if (readiness.certificates.some((c) => ["remedial_required", "expired"].includes(c.state)))
    return yield* gate("Resolve outstanding compliance failures.")
})
const acknowledgeAgreement = Effect.fn("Decants.acknowledgeAgreement")(function* (
  actor: StaffActor,
  item: DecantCase,
  envelopeId: string,
) {
  const db = yield* Database
  const kind = "decant_agreement"
  const { branchId } = item
  const unavailable = () =>
    fail("EVIDENCE_REQUIRED", "Check the pending signature request for this case.")
  const request = yield* db.query.workflowRequests
    .findFirst({
      columns: { id: true },
      where: {
        organisationId: actor.organisationId,
        branchId,
        kind,
        sourceId: envelopeId,
        linkedEntityId: item.id,
      },
    })
    .pipe(Effect.orDie)
  if (!request) return yield* unavailable()
  const linked = yield* processAccountingRequest(
    actor,
    { branchId, kind, id: request.id },
    (work) =>
      work.organisationId === actor.organisationId &&
      work.branchId === branchId &&
      work.kind === kind &&
      work.linkedEntityId === item.id &&
      work.sourceId === envelopeId
        ? Effect.succeed({ id: item.id })
        : Effect.fail(unavailable()),
  ).pipe(Effect.mapError(unavailable))
  if (linked.id !== item.id) return yield* unavailable()
})
const checkEnvelope = Effect.fn("Decants.envelope")(function* (
  actor: StaffActor,
  item: DecantCase,
  id: string,
  category: string,
  completed: boolean,
) {
  const db = yield* Database
  const [row] = yield* db
    .select({ envelope: esignEnvelopes })
    .from(esignEnvelopes)
    .innerJoin(documents, eq(esignEnvelopes.documentId, documents.id))
    .where(
      and(
        eq(esignEnvelopes.id, id),
        eq(esignEnvelopes.organisationId, actor.organisationId),
        eq(esignEnvelopes.branchId, item.branchId),
        eq(documents.organisationId, actor.organisationId),
        eq(documents.branchId, item.branchId),
        eq(documents.linkedEntityId, item.id),
        eq(documents.category, category),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (
    !row ||
    (completed
      ? row.envelope.status !== "completed" || !row.envelope.completedAt
      : !row.envelope.sentAt || !!row.envelope.reason)
  )
    return yield* fail(
      "EVIDENCE_REQUIRED",
      "Select the case’s matching signature envelope with the required status.",
    )
  if (
    completed &&
    !(yield* isEnvelopeCompleted(actor, {
      branchId: item.branchId,
      envelopeId: id,
      linkedEntityId: item.id,
      category,
    }).pipe(Effect.mapError(missing)))
  )
    return yield* fail("EVIDENCE_REQUIRED", "Wait for the signed copy and audit certificate.")
  const signers = yield* db.query.esignSigners
    .findMany({ where: { envelopeId: id } })
    .pipe(Effect.orDie)
  const expected = [...item.tenancy.adultEmails, item.tenancy.landlordEmail]
  if (
    item.tenancy.adultEmails.length !== item.tenancy.adultPartyIds.length ||
    expected.some(
      (email, index) =>
        !email ||
        !signers.some(
          (s) =>
            s.email.toLowerCase() === email &&
            s.role === (index === expected.length - 1 ? "landlord" : "tenant") &&
            (!completed || s.signedAt),
        ),
    )
  )
    return yield* fail(
      "EVIDENCE_REQUIRED",
      "The landlord and all adult occupiers must be included.",
    )
  if (completed && category === "decant_agreement") yield* acknowledgeAgreement(actor, item, id)
})
const clearKeys = Effect.fn("Decants.clearKeys")(function* (actor: StaffActor, item: DecantCase) {
  const db = yield* Database
  const sets = yield* db
    .select()
    .from(keySets)
    .where(
      and(
        eq(keySets.organisationId, actor.organisationId),
        eq(keySets.branchId, item.branchId),
        eq(keySets.propertyId, item.propertyId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (sets.some((k) => k.status !== "checked_in"))
    return yield* gate("Return all keys and resolve lost sets before proceeding.")
  if (item.vacate) {
    const available = yield* keySetAvailable(actor, {
      keySetId: item.vacate.keySetId,
      branchId: item.branchId,
      propertyId: item.propertyId,
      blockId: null,
    }).pipe(Effect.mapError(missing))
    if (!available) return yield* gate("Contractor keys are still outstanding.")
  }
})
const complaintGate = Effect.fn("Decants.complaints")(function* (
  actor: StaffActor,
  item: DecantCase,
) {
  for (const linkedEntityId of [item.id, item.tenancyId, item.propertyId]) {
    if (
      yield* hasComplaintHold(actor, { branchId: item.branchId, linkedEntityId }).pipe(
        Effect.mapError(missing),
      )
    )
      return yield* fail("LEDGER_BLOCKED", "Resolve the linked complaint first.")
  }
})
const applyCredits = Effect.fn("Decants.credits")(function* (actor: StaffActor, item: Draft) {
  const period = item.abatement
  if (!period?.endDate || period.startDate === period.endDate) return
  const { branchId, tenancyId, propertyId } = item
  const invoices = yield* listTenancyInvoices(actor, { branchId, tenancyId }).pipe(
    Effect.mapError((e) => fail("LEDGER_BLOCKED", e.message)),
  )
  const bills = invoices
    .filter((b) => b.kind === "rent_demand" && b.status !== "cancelled")
    .toSorted((a, b) => a.dueDate.localeCompare(b.dueDate))
  let coveredUntil = period.startDate
  for (const bill of bills) {
    if (!bill.periodStartDate || !bill.periodEndDate || bill.propertyId !== propertyId)
      return yield* fail("LEDGER_BLOCKED", "Check the property and period on the rent demand.")
    const next = addLondonDays(bill.periodEndDate, 1)
    const start = period.startDate > bill.periodStartDate ? period.startDate : bill.periodStartDate
    const end = period.endDate < next ? period.endDate : next
    if (start >= end) continue
    if (start < coveredUntil)
      return yield* fail(
        "LEDGER_BLOCKED",
        "Resolve overlapping rent demands before applying rent credit.",
      )
    coveredUntil = end
    const amountPence = rentCredit(
      {
        periodStartDate: bill.periodStartDate,
        periodEndDate: bill.periodEndDate,
        totalPence: bill.totalPence,
      },
      start,
      end,
      period.percentBps,
    )
    if (!amountPence) continue
    const idempotencyKey = "decant:" + item.id + ":" + bill.id
    const reason = item.reference + " rent credit " + start + " to " + addLondonDays(end, -1)
    const { id } = yield* applyAbatement(actor, {
      branchId,
      tenancyId,
      invoiceId: bill.id,
      amountPence,
      reason,
      idempotencyKey,
    }).pipe(Effect.mapError((e) => fail("LEDGER_BLOCKED", e.message)))
    const unpaid = amountPence < bill.balancePence ? amountPence : bill.balancePence
    const lines: DecantPosting["lines"] = [
      { account: "landlord_payable", debitPence: amountPence, creditPence: 0n },
      ...(unpaid
        ? [{ account: "tenant_receivable" as const, debitPence: 0n, creditPence: unpaid }]
        : []),
      ...(amountPence > unpaid
        ? [
            {
              account: "suspense" as const,
              debitPence: 0n,
              creditPence: amountPence - unpaid,
              tag: "unallocated_receipt",
            },
          ]
        : []),
    ]
    item.creditPence += amountPence
    item.postings = [
      ...item.postings,
      {
        id,
        request: {
          sourceType: "rent_abatement",
          sourceId: bill.id,
          description: reason,
          entryDate: period.endDate,
          propertyId,
          branchId,
          tenancyId,
          idempotencyKey,
          lines,
        },
      },
    ]
  }
})
const settleTenancy = Effect.fn("Decants.surrender")(function* (
  actor: StaffActor,
  item: Draft,
  action: Extract<Action, { _tag: "completePermanentRehousing" }>,
) {
  const db = yield* Database
  const at = yield* now
  const today = londonDate(at)
  yield* checkEnvelope(actor, item, action.completedDeed, "mutual_surrender", true)
  const balances = yield* getTenancyBalances(actor, {
    branchId: item.branchId,
    tenancyId: item.tenancyId,
  }).pipe(Effect.mapError((e) => fail("LEDGER_BLOCKED", e.message)))
  if (Object.values(balances).some((amount) => amount !== 0n))
    return yield* fail(
      "LEDGER_BLOCKED",
      "Clear the original rent, landlord, deposit and suspense balances first.",
    )
  if (action.replacementTenancyId) {
    const [locked] = yield* db
      .select({ id: tenancies.id })
      .from(tenancies)
      .where(
        and(
          eq(tenancies.id, action.replacementTenancyId),
          eq(tenancies.organisationId, actor.organisationId),
          inArray(tenancies.branchId, [...actor.branchIds]),
          isNull(tenancies.archivedAt),
        ),
      )
      .for("update")
      .pipe(Effect.orDie)
    if (!locked) return yield* missing()
    const replacement = yield* getTenancyForDecant(actor, action.replacementTenancyId).pipe(
      Effect.mapError(missing),
    )
    if (
      replacement.status !== "active" ||
      replacement.startDate !== today ||
      replacement.propertyId === item.propertyId ||
      item.tenancy.adultPartyIds.some(
        (id) => !replacement.parties.some((p) => p.partyId === id && p.role !== "guarantor"),
      ) ||
      (replacement.depositPence > 0n &&
        (!replacement.tdpReference ||
          !replacement.prescribedInfoServedAt ||
          !replacement.depositProtectedAt ||
          replacement.tdpStatutoryBreach))
    )
      return yield* fail(
        "EVIDENCE_REQUIRED",
        "Verify the new active tenancy, household and deposit protection on the move date.",
      )
  }
  yield* settleOriginal(actor, {
    branchId: item.branchId,
    tenancyId: item.tenancyId,
    decantId: item.id,
    envelopeId: action.completedDeed,
    vacateDate: today,
    depositSettlement: action.depositSettlement,
  })
  const closed = yield* db.query.tenancies
    .findFirst({
      where: {
        id: item.tenancyId,
        organisationId: actor.organisationId,
        branchId: item.branchId,
        status: "terminated",
        vacateDate: today,
      },
    })
    .pipe(Effect.orDie)
  if (!closed) return yield* fail("LEDGER_BLOCKED", "The original tenancy remains open.")
})
export const executeEffects = Effect.fn("Decants.effects")(function* (
  actor: StaffActor,
  item: Draft,
  action: Action,
  postings: readonly DecantPosting[],
  previous: DecantCase,
) {
  const db = yield* Database
  const { branchId, propertyId } = item
  if (
    action._tag === "cancelCase" ||
    action._tag === "closeCase" ||
    action._tag === "completePermanentRehousing"
  )
    yield* complaintGate(actor, item)
  if (
    action._tag === "cancelCase" ||
    action._tag === "completeReturn" ||
    action._tag === "completeInsituWorks" ||
    action._tag === "markReadyForReturn"
  ) {
    const repairs = yield* repairProgress(actor, item)
    if (
      repairs.some((r) => !r.completed) &&
      !(action._tag === "cancelCase" && action.disengagement)
    )
      return yield* gate("Complete and certify every linked repair first.")
  }
  if (action._tag === "failHabitabilitySignOff") {
    const issue = yield* intakeMaintenance(actor, {
      branchId,
      propertyId,
      blockId: null,
      source: "decant",
      sourceId: `decant:${item.id}:${item.version}`,
      title: `${item.reference} failed return inspection`,
      description: action.reason + "\n" + action.failureEvidence,
      hazard: "none",
      priority: "urgent",
    }).pipe(Effect.mapError(() => gate("The remedial issue could not be opened.")))
    item.intake = {
      ...item.intake,
      maintenanceIssueIds: [...item.intake.maintenanceIssueIds, issue.issueId],
    } satisfies Intake
  }
  if (action._tag === "sendDecantAgreement")
    yield* checkEnvelope(actor, item, action.envelopeId, "decant_agreement", false)
  if (
    action._tag === "recordAgreement" ||
    action._tag === "confirmTransfer" ||
    (action._tag === "confirmPlacement" && item.agreementRef)
  )
    yield* checkEnvelope(actor, item, item.agreementRef ?? "", "decant_agreement", true)
  if (action._tag === "confirmPlacement") {
    const holder = yield* db.query.parties
      .findFirst({ where: { organisationId: actor.organisationId, id: action.holderPartyId } })
      .pipe(Effect.orDie)
    if (!holder) return yield* missing()
    yield* checkoutDecantKeys(actor, {
      branchId,
      propertyId,
      blockId: null,
      keySetId: action.keySetId,
      decantId: item.id,
      holderPartyId: holder.id,
      expectedReturnAt: londonDayStart(item.checkoutDate ?? ""),
    }).pipe(Effect.mapError(() => gate("This key set is unavailable for checkout.")))
  }
  if (action._tag === "returnKeys" && item.vacate)
    yield* returnDecantKeys(actor, {
      branchId,
      propertyId,
      blockId: null,
      keySetId: item.vacate.keySetId,
      decantId: item.id,
      holderPartyId: item.vacate.holderPartyId,
      lost: action.lost,
      reason: action.reason,
    }).pipe(Effect.mapError(() => gate("Check key custody and the recorded holder.")))
  if (action._tag === "completeReturn") yield* checkReadiness(actor, item)
  if (
    action._tag === "completeReturn" ||
    action._tag === "completePermanentRehousing" ||
    action._tag === "closeCase"
  )
    yield* clearKeys(actor, item)
  if (
    item.abatement &&
    (!previous.abatement || previous.abatement.endDate !== item.abatement.endDate)
  ) {
    yield* setRentAbatement(actor, item.abatement).pipe(
      Effect.mapError((e) => fail("LEDGER_BLOCKED", e.message)),
    )
    if (item.abatement.endDate) yield* applyCredits(actor, item)
  }
  for (const request of postings) {
    const { id } = yield* postJournal(actor, request).pipe(
      Effect.mapError((e) => fail("LEDGER_BLOCKED", e.message)),
    )
    item.postings = [...item.postings, { id, request }]
  }
  if (action._tag === "completePermanentRehousing") yield* settleTenancy(actor, item, action)
  if (action._tag === "closeCase" && item.postings.length) {
    const ids = item.postings.map((p) => p.id)
    const rows = yield* db
      .select()
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.organisationId, actor.organisationId),
          eq(journalEntries.branchId, branchId),
          inArray(journalEntries.reversesEntryId, ids),
        ),
      )
      .pipe(Effect.orDie)
    if (rows.length)
      return yield* fail("LEDGER_BLOCKED", "Reconcile reversed journal entries before closing.")
  }
})
