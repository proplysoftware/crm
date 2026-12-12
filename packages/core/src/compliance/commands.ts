import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { ChangeProgramme, type ProgrammeAction } from "@proply/contracts/compliance"
import { complianceAttempts, Database } from "@proply/db"
import { completed } from "../maintenance/domain"
import { requireRole } from "../platform"
import { notifyOwners, serve } from "./delivery"
import { linkedCompletion, storeFile } from "./documents"
import { evidenced, hasRemedials, openForUpload } from "./domain"
import { mandateFor } from "./readiness"
import {
  attemptsOf,
  authorisedCase,
  type Case,
  getEvent,
  invalid,
  managers,
  stale,
} from "./repository"
import { reopen, resolve, review, upload } from "./review"
import { activePlanned, arrange, authorisation, cancelUnsent, decideApproval } from "./work"
import {
  closeTasks,
  emit,
  nextCycle,
  replayable,
  revoke,
  save,
  task,
  transition,
  validatePreference,
  writeEvent,
} from "./writes"

export const cancel = Effect.fn("Compliance.cancel")(function* (
  c: Case,
  by: string | null,
  reason: string,
) {
  if (!openForUpload(c.current))
    return yield* invalid("Review or resolve the active inspection before cancellation.")
  yield* cancelUnsent(c)
  const current = transition(c.current, "cancelled", { cancellationReason: reason })
  yield* writeEvent(current)
  yield* revoke(current.id, c.at)
  yield* closeTasks(c)
  yield* emit(c.p, by, "compliance.event.cancelled", reason)
  return current
})

export const recordAccess = Effect.fn("Compliance.access")(function* (
  c: Case,
  by: string,
  action: Extract<ProgrammeAction, { kind: "access" }>,
) {
  const { attempt } = action
  const attemptedAt = new Date(attempt.attemptedAt)
  if (
    !openForUpload(c.current) ||
    c.def.certificateType !== "gas_safety_cp12" ||
    attemptedAt > c.at ||
    (attempt.formalNotice && attempt.channel !== "tracked_letter")
  )
    return yield* invalid("Log a dated gas access attempt. Formal notices require tracked post.")
  const db = yield* Database
  const eventId = c.current.id
  const evidenceId = yield* storeFile(eventId, action.file)
  const previous = yield* attemptsOf([eventId])
  const entry = { ...attempt, eventId, actorId: by, evidenceId, attemptNumber: previous.length + 1 }
  const inserted = yield* db
    .insert(complianceAttempts)
    .values({ ...entry, attemptedAt })
    .onConflictDoNothing()
    .returning()
    .pipe(Effect.orDie)
  if (!inserted.length) return yield* stale("This access attempt has already been logged.")
  const ready = evidenced([...previous, entry], c.current.dueDate)
  const updated = yield* save(c, {
    programme: { hseDefenceStatus: ready ? "reasonable_steps_evidenced" : "in_progress" },
  })
  yield* emit(c.p, by, "compliance.access.logged", attempt.outcome)
  if (ready && c.p.hseDefenceStatus !== "reasonable_steps_evidenced") {
    yield* task(c, "access", "Refer access evidence to branch manager")
    yield* emit(c.p, by, "compliance.hse_defence.ready")
  }
  return updated
})

export const requestInstruction = Effect.fn("Compliance.request")(function* (
  c: Case,
  by: string | null,
) {
  if (c.current.status !== "pending" || !(yield* authorisation(c)).automatic)
    return yield* invalid(
      "This programme has no active management authority for an automatic instruction.",
    )
  const current = transition(c.current, "instruction_requested")
  yield* save(c, { current })
  yield* task(c, "arrange", "Arrange an inspection")
  yield* emit(c.p, by, "compliance.event.instruction_requested")
})

const apply = Effect.fn("Compliance.apply")(function* (
  actor: StaffActor,
  c: Case,
  eventId: string,
  a: ProgrammeAction,
) {
  const { current: e, p, at, def } = c
  const by = actor.userId
  if (a.kind === "revoke_links") {
    yield* getEvent(p.id, eventId)
    yield* revoke(eventId, at)
    yield* emit(p, by, "compliance.links.revoked", eventId)
    return
  }
  if (c.asset.archived || p.paused)
    return yield* invalid("Restore the property before editing the register.")
  if (a.kind === "serve" || a.kind === "authority") {
    const target = yield* getEvent(p.id, eventId)
    if (a.kind === "serve") yield* serve(c, target, a.delivery, by)
    else {
      if (
        def.trade !== "electrical" ||
        target.status !== "complete" ||
        !target.data.remedialProofId ||
        target.data.authorityProof
      )
        return yield* invalid("No outstanding electrical remedial confirmation.")
      yield* writeEvent(
        transition(target, target.status, {
          authorityProof: { by, at: at.toISOString(), proof: a.proof },
        }),
      )
      yield* closeTasks({ ...c, current: target }, "authority")
      yield* emit(p, by, "compliance.authority.served", a.proof)
    }
    return
  }
  if (a.kind === "reopen") {
    yield* requireRole(actor, managers)
    return yield* reopen(c, eventId, a.reason, by)
  }
  if (eventId !== e.id) return yield* stale("The active cycle has changed.")
  if (p.notApplicable && a.kind !== "reactivate")
    return yield* invalid("Reactivate the programme first.")
  switch (a.kind) {
    case "reactivate": {
      if (!p.notApplicable) return yield* invalid("This programme is already active.")
      const current = yield* nextCycle(c, c.today, true)
      const updated = yield* save(c, {
        current,
        verified: null,
        programme: { notApplicable: null, hseDefenceStatus: "none" },
      })
      yield* task(updated, "missing", "Obtain missing certificate")
      yield* emit(updated.p, by, "compliance.programme.reactivated", a.reason)
      break
    }
    case "not_applicable": {
      if (e.status === "in_progress" || e.status === "awaiting_review" || hasRemedials(e))
        return yield* invalid("Resolve or cancel the active work first.")
      const allowed =
        (a.reason === "no_gas_supply" && def.certificateType === "gas_safety_cp12") ||
        (a.reason === "non_hmo_property" && def.licensing) ||
        (a.reason === "listed_building_epc_exempt" && def.certificateType === "epc") ||
        (a.reason === "not_applicable_other" &&
          !["gas_safety_cp12", "electrical_eicr", "epc"].includes(def.certificateType))
      if (!allowed)
        return yield* invalid(
          "Choose a reason that applies to this certificate. Record installation certificates as a separate EIC programme.",
        )
      const current = e.status === "cancelled" ? e : yield* cancel(c, by, a.note)
      if (c.verified) yield* revoke(c.verified.id, at)
      yield* save(c, {
        current,
        verified: null,
        programme: {
          notApplicable: { by, at: at.toISOString(), reason: a.reason, note: a.note },
          hseDefenceStatus: "none",
        },
      })
      yield* emit(p, by, "compliance.programme.marked_not_applicable", a.reason + " — " + a.note)
      break
    }
    case "configure": {
      yield* requireRole(actor, managers)
      yield* validatePreference(p, def, a.preferredContractorId)
      const mandate = yield* mandateFor(p)
      if (
        (mandate && mandate.serviceLevel !== a.serviceLevel) ||
        (p.blockId && a.serviceLevel !== "fully_managed")
      )
        return yield* invalid("Management terms must match the current tenancy or block.")
      let current = e
      if (
        a.serviceLevel !== "fully_managed" &&
        ["instruction_requested", "awaiting_approval"].includes(e.status)
      ) {
        yield* cancel(c, by, "Management terms changed")
        current = yield* nextCycle(c, e.dueDate)
      }
      const updated = yield* save(c, {
        current,
        programme: {
          serviceLevel: a.serviceLevel,
          preferredContractorId: a.preferredContractorId,
          walOverridePence: a.walOverridePence,
        },
      })
      if (
        a.serviceLevel !== "fully_managed" &&
        p.serviceLevel === "fully_managed" &&
        current.status === "in_progress"
      )
        yield* task(updated, "handover", "Review contractor handover")
      if (a.serviceLevel === "fully_managed" && !c.verified)
        yield* task(updated, "onboard", "Check missing evidence")
      yield* emit(p, by, "compliance.programme.configured", a.serviceLevel)
      break
    }
    case "schedule": {
      if (e.status !== "cancelled") return yield* stale("A renewal is already active.")
      if (c.p.currentExpiryDate && a.dueDate > c.p.currentExpiryDate)
        return yield* invalid("The next check cannot be later than the current expiry.")
      const current = yield* nextCycle(c, a.dueDate)
      const updated = yield* save(c, { current, programme: { hseDefenceStatus: "none" } })
      yield* emit(updated.p, by, "compliance.event.scheduled", a.dueDate)
      break
    }
    case "cancel": {
      const current = yield* cancel(c, by, a.reason)
      yield* save(c, { current })
      yield* task(c, "reschedule", "Reschedule cancelled inspection")
      break
    }
    case "request":
      return yield* requestInstruction(c, by)
    case "instruct": {
      yield* arrange(c, a, by)
      const updated = yield* authorisedCase(actor, p.id)
      if (updated.current.status === "awaiting_approval") yield* notifyOwners(updated, true)
      break
    }
    case "approval": {
      yield* requireRole(actor, managers)
      return yield* decideApproval(c, a, by)
    }
    case "application": {
      if (!def.licensing || !openForUpload(e) || a.submittedOn > c.today)
        return yield* invalid("Check the licensing application date.")
      yield* save(c, {
        current: transition(e, e.status, {
          licenceApplication: { reference: a.reference, submittedOn: a.submittedOn },
        }),
      })
      yield* emit(p, by, "compliance.licence.application_submitted", a.reference)
      break
    }
    case "use_completion":
      return yield* upload(
        c,
        a.inspection,
        yield* linkedCompletion(actor, c, a.documentId),
        by,
        true,
      )
    case "upload":
      return yield* upload(c, a.inspection, a.file, by)
    case "review":
      return yield* review(c, a.decision, a.note, by, a.contractorId)
    case "settle_visit": {
      const order = yield* activePlanned(c)
      if (
        e.status !== "remedials_raised" ||
        !order ||
        !completed(order) ||
        !order.completedAt ||
        !order.completionFile
      )
        return yield* invalid(
          "Confirm the original inspection in Maintenance before releasing the invoice.",
        )
      yield* save(c, { current: transition(e, "completed_remedials_raised") })
      yield* emit(p, by, "compliance.event.visit_settled", a.reason)
      break
    }
    case "resolve":
      return yield* resolve(c, a.file, a.note, by, a.contractorId)
    case "access":
      yield* recordAccess(c, by, a)
      break
    case "remind": {
      if (!openForUpload(e) || !c.owners.length)
        return yield* invalid("There is no outstanding landlord request.")
      const count = yield* notifyOwners(c, e.status === "awaiting_approval")
      if (!count)
        return yield* invalid(
          "Email is unavailable or no landlord email is recorded. Create a secure link for manual delivery.",
        )
      yield* emit(p, by, "compliance.reminder.queued")
    }
  }
})

export const changeProgramme = Effect.fn("Compliance.change")(function* (
  actor: StaffActor,
  input: ChangeProgramme,
) {
  if (!Schema.is(ChangeProgramme)(input))
    return yield* invalid("Check the submitted action and required fields.")
  return yield* replayable(
    actor,
    input,
    Effect.gen(function* () {
      const c = yield* authorisedCase(actor, input.programmeId, true)
      if (c.p.version !== input.version)
        return yield* stale("This programme has changed. Refresh before trying again.")
      yield* apply(actor, c, input.eventId, input.action)
      return c.p.id
    }),
  )
})
