import { Effect, Schema } from "effect"
import { type StaffActor } from "@proply/contracts/appraisal"
import {
  Check,
  LIMITS,
  Member,
  type MemberView,
  type Terms,
  type Action,
} from "@proply/contracts/lettings"
import { Database, and, eq, lettingChecks } from "@proply/db"
import { addLondonDays, addLondonMonths } from "../appraisal/domain/dates"
import { queueMessages } from "../appraisal/services/messages"
import { Ids, decodeStored } from "../platform"
import { LETTINGS } from "./config"
import {
  blocked,
  conflict,
  corporate,
  invalid,
  rosterData,
  scope,
  today,
  type Person,
} from "./shared"
import { annualRent } from "./tenancy"

export const liable = (member: Member) => member.role === "tenant" || member.role === "lead_tenant"
export const adult = (member: Member, date: string) =>
  member.dateOfBirth !== null &&
  addLondonMonths(member.dateOfBirth, LIMITS.adultYears * LETTINGS.monthsPerYear) <= date
export const occupiers = (members: readonly MemberView[], date: string) =>
  members.filter((p) => p.kind === "person" && p.role !== "guarantor" && adult(p, date))
export const validateRoster = Effect.fn("Lettings.validateRoster")(function* (
  actor: StaffActor,
  terms: Terms,
  members: readonly Member[],
) {
  const leads = members.filter((m) => m.role === "lead_tenant")
  const lead = leads[0]
  if (!lead || leads.length !== 1 || new Set(members.map((m) => m.partyId)).size !== members.length)
    return yield* invalid("Choose one lead tenant and add each person once.")
  const people = yield* rosterData(actor, members)
  for (const m of people) {
    if (m.kind === "company" && (m.role !== "lead_tenant" || !corporate(terms) || m.dateOfBirth))
      return yield* invalid("Only a company let can have a company as the lead tenant.")
    if (corporate(terms) && liable(m) && m.kind !== "company")
      return yield* invalid("Select the company as tenant and list the people as occupiers.")
    if (m.dateOfBirth && m.dateOfBirth > (yield* today))
      return yield* invalid("Date of birth cannot be in the future.")
    if (m.dateOfBirth && m.role !== "permitted_occupier" && !adult(m, terms.startDate))
      return yield* invalid("Tenants and guarantors must be adults.")
  }
  return lead
})
export const memberFigures = (members: readonly Person[], terms: Terms): MemberView[] => {
  const tenants = members
    .filter(liable)
    .map((m) => m.partyId)
    .toSorted()
  const quantity = BigInt(tenants.length || 1)
  const annual = annualRent(terms)
  const income = (multiple: bigint, count: bigint) => {
    const divisor = annual.denominator * BigInt(LETTINGS.monthsPerYear) * count
    return (annual.numerator * multiple + divisor - 1n) / divisor
  }
  return members.map(({ partyId, name, kind, dateOfBirth, role }) => {
    const i = tenants.indexOf(partyId)
    return {
      partyId,
      name,
      kind,
      role,
      dateOfBirth,
      rentSharePence:
        i < 0
          ? 0n
          : terms.rentPence / quantity + (BigInt(i) < terms.rentPence % quantity ? 1n : 0n),
      requiredIncomePence:
        role === "guarantor"
          ? income(LETTINGS.guarantorMultiple, 1n)
          : i >= 0
            ? income(LETTINGS.tenantMultiple, quantity)
            : 0n,
    }
  })
}
export const readiness = (
  members: readonly MemberView[],
  checks: readonly Check[],
  terms: Terms,
) => {
  const blockers: string[] = []
  const reference = (m: MemberView) =>
    checks.find((c) => c.partyId === m.partyId && c.kind === "reference")
  const adequate = (m: MemberView) => {
    const check = reference(m)
    return (
      check?.result === "passed" &&
      (m.kind === "company" || (check.annualIncomePence ?? 0n) >= m.requiredIncomePence)
    )
  }
  const guaranteed = members.some((m) => m.role === "guarantor" && adequate(m))
  if (corporate(terms) && !occupiers(members, terms.startDate).length)
    blockers.push("Name the adult corporate occupiers.")
  for (const m of members) {
    if (
      m.kind === "person" &&
      (!m.dateOfBirth || (m.role !== "permitted_occupier" && !adult(m, terms.startDate)))
    )
      blockers.push("Confirm date of birth for " + m.name)
    if (m.role === "permitted_occupier") continue
    const check = reference(m)
    if (
      !adequate(m) &&
      !(
        liable(m) &&
        guaranteed &&
        (check?.result === "conditional_guarantor_required" || check?.result === "passed")
      )
    )
      blockers.push("Complete referencing and affordability for " + m.name)
  }
  for (const m of occupiers(members, terms.startDate)) {
    const c = checks.find((item) => item.partyId === m.partyId && item.kind === "right_to_rent")
    if (
      !c ||
      c.checkedOn > terms.startDate ||
      !(
        c.result === "unlimited" ||
        (c.result === "time_limited" &&
          c.checkedOn >= addLondonDays(terms.startDate, -LETTINGS.checkWindowDays) &&
          c.expiresOn &&
          c.expiresOn >= terms.startDate)
      )
    )
      blockers.push("Complete Right to Rent for " + m.name)
  }
  return blockers
}

export const checksFor = Effect.fn("Lettings.checks")(function* (
  actor: StaffActor,
  subjectId: string,
) {
  const db = yield* Database
  const rows = yield* db.query.lettingChecks
    .findMany({ where: { organisationId: actor.organisationId, subjectId, current: true } })
    .pipe(Effect.orDie)
  return yield* decodeStored(Schema.Array(Schema.toType(Check)), {
    table: "letting_checks",
    rowId: subjectId,
  })(rows).pipe(Effect.orDie)
})
export const applicationMembers = Effect.fn("Lettings.members")(function* (id: string) {
  const db = yield* Database
  const rows = yield* db.query.applicationApplicants
    .findMany({ where: { applicationId: id }, orderBy: { partyId: "asc" } })
    .pipe(Effect.orDie)
  return yield* decodeStored(Schema.Array(Member), {
    table: "tenancy_application_applicants",
    rowId: id,
  })(rows).pipe(Effect.orDie)
})
export const invalidateChanged = Effect.fn("Lettings.invalidate")(function* (
  subjectId: string,
  before: readonly Member[],
  after: readonly Member[],
) {
  const db = yield* Database
  for (const old of before) {
    if (
      !after.some(
        (m) =>
          m.partyId === old.partyId && m.role === old.role && m.dateOfBirth === old.dateOfBirth,
      )
    ) {
      yield* db
        .update(lettingChecks)
        .set({ current: false })
        .where(
          and(
            eq(lettingChecks.subjectId, subjectId),
            eq(lettingChecks.partyId, old.partyId),
            eq(lettingChecks.current, true),
          ),
        )
        .pipe(Effect.orDie)
    }
  }
})

export type CheckAction = Action<"startReferencing" | "recordReference" | "rightToRent">
export const recordCheck = Effect.fn("Lettings.check")(function* (
  actor: StaffActor,
  branchId: string,
  terms: Terms,
  members: readonly Member[],
  action: CheckAction,
  followUp: boolean,
) {
  const db = yield* Database
  const subjectId = action.id
  const { partyId } = action
  const member = members.find((m) => m.partyId === partyId)
  if (!member) return yield* invalid("Choose a member of the current household.")
  const person = (yield* rosterData(actor, [member]))[0]
  if (!person) return yield* invalid("Choose an existing party.")
  const day = yield* today
  const checkedOn = action["_tag"] === "startReferencing" ? day : action.checkedOn
  if (checkedOn > day) return yield* invalid("Checks cannot be dated in the future.")
  const kind = action["_tag"] === "rightToRent" ? "right_to_rent" : "reference"
  const prev = yield* db.query.lettingChecks
    .findFirst({ where: { subjectId, partyId, kind, current: true } })
    .pipe(Effect.orDie)
  if (prev && prev.checkedOn > checkedOn) return yield* invalid("A later check exists.")
  let followUpOn: string | null = null
  if (action["_tag"] === "rightToRent") {
    if (
      person.kind !== "person" ||
      member.role === "guarantor" ||
      !adult(member, followUp ? day : terms.startDate)
    )
      return yield* invalid("Right to Rent is for an adult occupier.")
    if (!followUp && checkedOn > terms.startDate)
      return yield* invalid("Verify the right to rent before occupation.")
    if (action.outcome === "time_limited") {
      if (
        !action.expiresOn ||
        action.expiresOn < checkedOn ||
        (!followUp && action.expiresOn < terms.startDate) ||
        (!followUp && checkedOn < addLondonDays(terms.startDate, -LETTINGS.checkWindowDays))
      )
        return yield* invalid("Check within 28 days before the start and record a valid expiry.")
      if (!["home_office_share_code", "landlord_checking_service"].includes(action.method))
        return yield* invalid("Select the Home Office check method.")
      const annual = addLondonMonths(checkedOn, LETTINGS.monthsPerYear)
      followUpOn = annual > action.expiresOn ? annual : action.expiresOn
    } else if (action.expiresOn) return yield* invalid("Expiry is only for a time-limited check.")
  } else {
    if (member.role === "permitted_occupier")
      return yield* invalid("Only tenants and guarantors need referencing.")
    if (action["_tag"] === "startReferencing") {
      if (!person.email && !person.phone)
        return yield* blocked("Add a verified email address or phone first.")
      if (prev?.result === "in_progress" || (prev?.result === "passed" && !action.rerun))
        return yield* conflict("This check has already started or passed.")
      yield* queueMessages([person], ["email", "sms"], {
        organisationId: actor.organisationId,
        template: "lettings",
        subject: "Tenancy references",
        body: "Please contact your letting agent to confirm income, employer and previous landlord references. Do not send sensitive documents by email.",
        relatedEntity: "reference",
        relatedId: subjectId,
      })
    } else if (prev?.result !== "in_progress")
      return yield* blocked("Start referencing before recording the report.")
  }
  if (prev)
    yield* db
      .update(lettingChecks)
      .set({ current: false })
      .where(eq(lettingChecks.id, prev.id))
      .pipe(Effect.orDie)
  const result = action["_tag"] === "startReferencing" ? "in_progress" : action.outcome
  yield* db
    .insert(lettingChecks)
    .values({
      ...scope(actor, branchId),
      id: yield* (yield* Ids).make("lettingCheck"),
      subjectId,
      partyId,
      kind,
      result,
      evidence: action["_tag"] === "startReferencing" ? action.contactProof : action.evidence,
      officerId: actor.userId,
      checkedOn,
      followUpOn,
      method: action["_tag"] === "rightToRent" ? action.method : null,
      expiresOn: action["_tag"] === "rightToRent" ? action.expiresOn : null,
      annualIncomePence: action["_tag"] === "recordReference" ? action.annualIncomePence : null,
    })
    .pipe(Effect.orDie)
  return { kind, result, followUpOn }
})
