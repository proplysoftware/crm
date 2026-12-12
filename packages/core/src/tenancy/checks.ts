import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Member, Terms } from "@proply/contracts/lettings"
import type { Action, Source, State } from "@proply/contracts/tenancy"
import { publicLinks, queueMessages } from "../appraisal/services/messages"
import { checksFor, invalidateChanged, memberFigures, recordCheck } from "../lettings/people"
import { followUp } from "../lettings/reminders"
import { rosterData } from "../lettings/shared"
import { evidence, failure } from "./rules"
import { prompt } from "./store"

type Swap = NonNullable<State["swap"]>
const incoming = (s: Source, swap: Swap, dateOfBirth: string | null): Member => ({
  partyId: swap.incomingId,
  role: s.tenancyType === "company_let" ? "permitted_occupier" : "tenant",
  dateOfBirth,
})
const terms = (s: Source, today: string): Terms => ({ ...s, startDate: today, termMonths: null })
const subject = (s: Source, swap: Swap) => ({
  kind: "tenancy" as const,
  id: s.tenancyId,
  version: s.version,
  partyId: swap.incomingId,
})
const refused = (error: { _tag: string; message: string }) =>
  failure(
    "INVALID_EVIDENCE",
    error["_tag"] === "LettingsError" ? error.message : "Verify the household records.",
  )

export const beginChecks = Effect.fn("Tenancy.beginChecks")(function* (
  actor: StaffActor,
  s: Source,
  c: Action<"sharerSwap">,
  today: string,
) {
  if (s.tenancyType !== "company_let")
    yield* recordCheck(
      actor,
      s.branchId,
      terms(s, today),
      [incoming(s, c, null)],
      {
        ...subject(s, c),
        _tag: "startReferencing",
        contactProof: c.contactProof,
        rerun: true,
      },
      false,
    ).pipe(Effect.mapError(refused))
})

export const cancelChecks = (s: Source, swap: Swap) =>
  invalidateChanged(s.tenancyId, [incoming(s, swap, null)], [])

export const finishChecks = Effect.fn("Tenancy.finishChecks")(function* (
  actor: StaffActor,
  s: Source,
  swap: Swap,
  c: Action<"completeSwap">,
  today: string,
) {
  const member = incoming(s, swap, c.dateOfBirth)
  const current = terms(s, today)
  const review = subject(s, swap)
  const result = yield* recordCheck(
    actor,
    s.branchId,
    current,
    [member],
    {
      ...review,
      _tag: "rightToRent",
      method: c.method,
      checkedOn: c.checkedOn,
      evidence: c.rightToRent,
      expiresOn: c.expiresOn,
      outcome: c.expiresOn ? "time_limited" : "unlimited",
    },
    false,
  ).pipe(Effect.mapError(refused))
  const continuing = s.parties.filter((p) => !p.movedOutDate && p.partyId !== swap.outgoingId)
  const people = yield* rosterData(actor, [
    ...continuing.map((p) => ({ ...p, dateOfBirth: null })),
    member,
  ]).pipe(Effect.mapError(refused))
  const entrant = people.find((p) => p.partyId === member.partyId)
  if (!entrant) return yield* evidence("Verify the incoming person.")
  if (member.role === "tenant") {
    if (!c.referencing || c.annualIncomePence === null)
      return yield* evidence("Supply the passed reference report and annual income.")
    const figures = memberFigures(people, current)
    const share = figures.find((p) => p.partyId === member.partyId)
    if (!share) return yield* evidence("Check the incoming rent share.")
    const shortfall = c.annualIncomePence < share.requiredIncomePence
    if (shortfall) {
      const checks = yield* checksFor(actor, s.tenancyId)
      const guaranteed = figures.some(
        (p) =>
          p.role === "guarantor" &&
          checks.some(
            (check) =>
              check.partyId === p.partyId &&
              check.kind === "reference" &&
              check.result === "passed" &&
              (check.annualIncomePence ?? 0n) >= p.requiredIncomePence,
          ),
      )
      if (!guaranteed)
        return yield* evidence(
          "The incoming tenant does not meet the rent share. A verified guarantor must cover the new household.",
        )
    }
    yield* recordCheck(
      actor,
      s.branchId,
      current,
      [member],
      {
        ...review,
        _tag: "recordReference",
        outcome: shortfall ? "conditional_guarantor_required" : "passed",
        checkedOn: today,
        evidence: c.referencing,
        annualIncomePence: c.annualIncomePence,
      },
      false,
    ).pipe(Effect.mapError(refused))
  }
  const tenancy = { ...s, id: s.tenancyId }
  yield* followUp(tenancy, swap.outgoingId, null, false)
  yield* followUp(tenancy, swap.incomingId, result.followUpOn, false)
  const queued = yield* queueMessages([entrant], ["email"], {
    organisationId: s.organisationId,
    template: "lettings",
    relatedEntity: "tenancy",
    relatedId: s.tenancyId,
    subject: "Your tenancy " + s.reference,
    body:
      "Your agent has confirmed your move into the household. Sign in to the resident portal at " +
      (yield* publicLinks).residentUrl,
  })
  yield* prompt(
    s,
    "portal",
    queued
      ? "Verify access removal for the departing sharer"
      : "Verify departing sharer access removal and invite the incoming occupier",
    today,
    true,
  )
  return member
})
