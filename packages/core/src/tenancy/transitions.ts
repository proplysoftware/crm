import { occupationCharge } from "./billing"
import { utilityHandover } from "./move"
import { applyAgreement } from "./agreements"
import { beginChecks, cancelChecks } from "./checks"
import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Command, Source, State, Settlement } from "@proply/contracts/tenancy"
import { Database, eq, tenancies, tenancyParties, and, isNull } from "@proply/db"
import { addLondonDays as days, londonDate } from "../appraisal/domain/dates"
import { hasRole, requireRole } from "../platform"
import { TENANCY_LIFECYCLE_CONFIG as C } from "./lifecycle-config"
import { reconcileKeys, issuedKeys, afterCheckout, holdover, scheduleMove, withdraw } from "./move"
import { completeSwap, fee, piRoster, validateSwap } from "./parties"
import { readBalances, unpaidRent } from "./ports"
import {
  arrearsGround,
  assured,
  checkoutProblem,
  evidence,
  failure,
  finalPeriod,
  fixedEnd,
  invalid,
  noticeProblem,
  unique,
  zeroBalanceProblem,
} from "./rules"
import { adjudicate, propose, release, respond } from "./settlement"
import { appendTerm, cancelPrompts, prompt, replacement } from "./store"

export interface Step {
  state: State
  topic: string
  termEnd?: string | null
  renewedTerm?: NonNullable<State["renewal"]>
  extra: readonly string[]
}
export const change = (
  state: State,
  topic: string,
  patch: Partial<State>,
  ...extra: string[]
): Step => ({ topic, state: { ...state, ...patch }, extra })
export const manager = (actor: StaffActor) => hasRole(actor, ["manager", "admin"])
export const financial = (actor: StaffActor) => manager(actor) || actor.role === "accounts"
export const editable = (actor: StaffActor) => manager(actor) || actor.role === "negotiator"
export const answer = (d: Settlement, state: State) =>
  change(state, d.stage === "disputed" ? "deposit.dispute_opened" : "deposit.agreed", {
    settlement: d,
  })
export const rollover = Effect.fn("Tenancy.roll")(function* (
  s: Source,
  state: State,
  today: string,
) {
  if (
    !s.endDate ||
    s.endDate >= today ||
    !assured(s) ||
    state.renewal?.signed ||
    state.notice ||
    state.swap ||
    state.deceased
  )
    return yield* invalid(
      "Periodic continuation requires an expired eligible term and no competing change.",
    )
  yield* appendTerm(s, null)
  yield* cancelPrompts(s, ["expiry", "renew"])
  return {
    termEnd: null,
    ...change(state, "tenancy.rolled_periodic", {
      stage: "active",
      renewal: null,
      expiryAlert: null,
    }),
  }
})
export const applyRenewal = Effect.fn("Tenancy.renew")(function* (s: Source, state: State) {
  if (!state.renewal?.signed || !s.endDate || state.renewal.startDate !== days(s.endDate, 1))
    return yield* invalid("Check the current term against the signed renewal.")
  yield* appendTerm(s, state.renewal)
  yield* cancelPrompts(s, ["expiry", "renew"])
  return {
    termEnd: state.renewal.endDate,
    renewedTerm: state.renewal,
    ...change(state, "tenancy.renewed", { stage: "active", renewal: null, expiryAlert: null }),
  }
})
export const transition = Effect.fn("Tenancy.transition")(function* (
  actor: StaffActor,
  s: Source,
  state: State,
  c: Command,
  at: Date,
) {
  const { stage, notice, settlement: d, handover: h } = state
  const today = londonDate(at)
  const db = yield* Database
  const active = stage === "active" || stage === "expiring"
  if (stage === "terminated") return yield* invalid("This tenancy is closed.")
  if (c["_tag"] === "release") yield* requireRole(actor, ["manager", "admin"])
  else if (
    c["_tag"] === "moveOut" ||
    c["_tag"] === "reviewLink" ||
    c["_tag"] === "cancelSwap" ||
    c["_tag"] === "cancelRenewal"
  )
    yield* requireRole(actor, ["manager", "admin", "negotiator"])
  else yield* requireRole(actor, ["admin", "manager"])
  switch (c["_tag"]) {
    case "setup": {
      const issued = yield* issuedKeys(actor, s.tenancyId)
      if (issued.length !== c.keySets.length || issued.some((k) => !c.keySets.includes(k.keySetId)))
        return yield* evidence("Use the current key register.")

      if (
        (s.moveIn?.inventory && c.inventory !== s.moveIn.inventory) ||
        s.moveIn?.readings.some((r) => !c.utilities.includes(r.utility)) ||
        (s.licenceCapacity && c.licenceLimit && c.licenceLimit > s.licenceCapacity)
      )
        return yield* evidence(
          "Retain the signed move-in inventory, metered supplies and licensed capacity.",
        )
      if (state.checkout || state.swap || state.renewal || (h && state.notice))
        return yield* invalid("The handover is locked during this change.")
      if (
        !unique(c.keySets) ||
        !unique(c.utilities) ||
        (!c.keySets.length && !c.noKeysReason) ||
        (!c.utilities.length && !c.noMetersReason)
      )
        return yield* evidence(
          "List each issued set and utility once, or record why there are none.",
        )
      if (c.breakFrom && c.breakTo && c.breakFrom > c.breakTo)
        return yield* evidence("Check the break window dates.")
      return change(state, "tenancy.handover_recorded", { handover: c })
    }
    case "renew": {
      if (
        !active ||
        !s.endDate ||
        state.deceased ||
        !["company_let", "non_assured"].includes(s.tenancyType)
      )
        return yield* invalid(
          "Use rent reviews for assured tenancies. Fixed renewal requires a qualifying contractual let.",
        )
      if (c.months > C.maxTermMonths || c.startDate !== days(s.endDate, 1) || c.startDate < today)
        return yield* invalid(
          "Start the next term the day after the current term ends, for up to 120 months.",
        )
      yield* prompt(s, "renew", "Verify signatures from all parties", s.endDate)
      return change(state, "tenancy.renewal_proposed", {
        stage: "renewing",
        renewal: { ...c, endDate: fixedEnd(c.startDate, c.months), signed: null },
      })
    }
    case "commitRenewal": {
      const renewal = state.renewal
      if (stage !== "renewing" || !renewal || renewal.signed || state.deceased)
        return yield* invalid("No unsigned renewal is open.")
      if ((yield* replacement(s, true)).length)
        return yield* failure(
          "REPLACEMENT_TENANCY_EXISTS",
          "There is another tenancy on this property.",
        )
      yield* applyAgreement(actor, s, c.signedAgreement, "tenancy_renewal_addendum")
      yield* fee(actor, s, renewal.feePence, true, today)
      const signed = { ...renewal, signed: c.signedAgreement }
      yield* cancelPrompts(s, ["renew", "expiry"])
      if (today >= renewal.startDate) return yield* applyRenewal(s, { ...state, renewal: signed })
      return change(state, "tenancy.renewal_signed", { renewal: signed })
    }
    case "cancelRenewal":
      if (!state.renewal || state.renewal.signed)
        return yield* invalid("Only an unsigned renewal can be cancelled.")
      yield* cancelPrompts(s, ["renew"])
      return change(state, "tenancy.renewal_cancelled", { stage: "active", renewal: null })
    case "rollPeriodic":
      return yield* rollover(s, state, today)
    case "sharerSwap": {
      if (!active || state.piDue || state.deceased)
        return yield* invalid(
          "Resolve the current change or outstanding prescribed information first.",
        )
      yield* validateSwap(s, state, c)
      yield* beginChecks(actor, s, c, today)
      yield* prompt(
        s,
        "swap",
        "Verify Right to Rent, references and signatures for the incoming sharer",
        today,
      )
      return change(state, "tenancy.sharer_swap_started", {
        stage: "sharer_swap_in_progress",
        swap: c,
      })
    }
    case "completeSwap": {
      const protection = yield* completeSwap(actor, s, state, c, today)
      return change(state, "tenancy.parties_updated", {
        stage: "active",
        swap: null,
        ...protection,
      })
    }
    case "cancelSwap":
      if (!state.swap) return yield* invalid("There is no pending change of sharer.")
      yield* cancelChecks(s, state.swap)
      yield* cancelPrompts(s, ["swap"])
      return change(state, "tenancy.sharer_swap_cancelled", { stage: "active", swap: null })
    case "servePI": {
      if (!state.piDue) return yield* invalid("There is no pending prescribed information.")
      const required = yield* piRoster(s, state)
      if (
        c.recipients.length !== required.length ||
        required.some((p) => !c.recipients.includes(p.partyId))
      )
        return yield* evidence("Confirm service on each tenant and any third-party deposit payer.")
      yield* db
        .update(tenancies)
        .set({ prescribedInfoServedAt: at })
        .where(eq(tenancies.id, s.tenancyId))
        .pipe(Effect.orDie)
      yield* cancelPrompts(s, ["pi"])
      return change(state, "deposit.pi_served", { piDue: null, piTenantIds: [] })
    }
    case "notice": {
      if ((!active && stage !== "renewing") || state.renewal?.signed)
        return yield* invalid("Review the current renewal or move-out before recording notice.")
      if (s.serviceLevel !== "fully_managed" && c.kind !== "tenant_notice" && !h?.authority)
        return yield* evidence("Written authority is required for this service level.")
      if (c.kind === "mutual_surrender")
        yield* applyAgreement(actor, s, c.agreement, "mutual_surrender")
      if (c.kind === "section_8" && state.piDue)
        return yield* evidence("Serve the updated prescribed information first.")
      const invoices = c.kind === "section_8" && arrearsGround(c) ? yield* unpaidRent(actor, s) : []
      const problem = noticeProblem(
        s,
        h,
        c,
        today,
        invoices
          .filter((i) => i.dueDate <= c.servedOn)
          .reduce((sum, i) => sum + i.balancePence, 0n),
      )
      if (problem) return yield* failure("INVALID_NOTICE", problem)
      yield* cancelPrompts(s, ["renew", "expiry"])
      if (c.kind === "section_8")
        yield* prompt(s, "legal", "Review possession evidence and court dates", c.expiresOn, true)
      else
        yield* prompt(
          s,
          "move",
          "Agree check-out arrangements with all parties",
          days(c.expiresOn, -C.preparationDays),
        )
      return change(state, "tenancy.notice_served", {
        notice: c,
        assignedUserId: actor.userId,
        stage: "notice_served",
        renewal: null,
        rentSyncDue: true,
        legalFollowUp: c.kind === "section_8",
      })
    }
    case "withdrawNotice": {
      yield* withdraw(s, state, actor, today)
      return change(state, "tenancy.notice_withdrawn", {
        stage: "active",
        notice: null,
        possession: null,
        moveOut: null,
        legalFollowUp: false,
        expiryAlert: null,
        rentSyncDue: true,
      })
    }
    case "moveOut": {
      const moveOut = yield* scheduleMove(s, state, c, actor, today)
      return change(state, "tenancy.ending", {
        stage: "ending",
        renewal: null,
        moveOut,
        rentSyncDue: true,
      })
    }
    case "holdover":
      yield* holdover(s, state, today)
      return change(state, "tenancy.holdover_started", {
        stage: "holdover_possession",
        rentSyncDue: true,
        legalFollowUp: true,
      })
    case "possession": {
      if (
        !notice ||
        !(stage === "holdover_possession" || (notice.kind === "section_8" && !state.checkout))
      )
        return yield* invalid("Record a possession notice or holdover first.")
      const dates = [notice.expiresOn, c.issuedOn, c.hearing, c.order, c.eviction].filter(
        (v) => v !== null,
      )
      if (
        c.issuedOn > today ||
        (c.order && c.order > today) ||
        dates.some((v, i) => i > 0 && v < (dates[i - 1] ?? "")) ||
        (c.warrant && !c.order) ||
        (c.eviction && !c.warrant)
      )
        return yield* evidence("Check the claim, order, warrant and eviction sequence.")
      return change(state, "tenancy.possession_updated", { possession: c })
    }
    case "recordDeath": {
      const tenants = s.parties.filter(
        (p) => !p.movedOutDate && (p.role === "lead_tenant" || p.role === "tenant"),
      )
      if (
        tenants.length !== 1 ||
        state.checkout ||
        state.deceased ||
        s.tenancyType === "company_let"
      )
        return yield* invalid("Use the sole tenant estate procedure only for a sole tenant.")
      yield* cancelPrompts(s, ["renew", "expiry"])
      yield* prompt(s, "estate", "Pause chasing and verify estate authority", today, true)
      return change(state, "tenancy.sole_tenant_deceased", { deceased: c.evidence })
    }
    case "checkout": {
      if (stage !== "ending" && stage !== "holdover_possession")
        return yield* invalid("Schedule move-out before check-out.")
      const problem = checkoutProblem(s, state, c, today, manager(actor))
      if (problem) return yield* evidence(problem)
      yield* reconcileKeys(actor, s, c)
      yield* afterCheckout(actor, s, state, today)
      const occupation = yield* occupationCharge(actor, s, state, c)
      const moveOut = state.moveOut
        ? { ...state.moveOut, ...finalPeriod(s, occupation ? state.moveOut.on : c.vacatedAt) }
        : null
      const maintenanceDue =
        c.keys.some((k) => k.status === "lost") || c.defects.some((item) => item.repair)
      yield* db
        .update(tenancyParties)
        .set({ movedOutDate: c.vacatedAt })
        .where(and(eq(tenancyParties.tenancyId, s.tenancyId), isNull(tenancyParties.movedOutDate)))
        .pipe(Effect.orDie)
      const voidDue = s.serviceLevel === "fully_managed" ? days(c.vacatedAt, C.voidAfterDays) : null
      return change(
        state,
        "tenancy.checkout_completed",
        {
          stage: "check_out_completed",
          checkout: c,
          assignedUserId: actor.userId,
          ...(occupation ? { occupation } : {}),
          utilityHandover: yield* utilityHandover(s, c),
          moveOut,
          maintenanceDue,
          rentSyncDue: true,
          voidDue,
          legalFollowUp: false,
        },
        ...(c.inspection ? ["inspection.completed"] : []),
      )
    }
    case "propose": {
      const settlement = yield* propose(actor, s, state, c.lines, at)
      if (settlement.stage === "agreed")
        yield* prompt(s, "release", "Return the agreed deposit", today, true)
      if (settlement.stage === "proposed")
        yield* prompt(
          s,
          "response",
          state.deceased
            ? "Obtain the estate representative’s signed response"
            : "Obtain a response to the deposit proposal",
          today,
        )
      return change(
        state,
        "deposit.settlement_proposed",
        { settlement, stage: "deposit_settlement" },
        ...(settlement.stage === "released"
          ? ["deposit.released"]
          : settlement.stage === "agreed"
            ? ["deposit.agreed"]
            : []),
      )
    }
    case "reviewLink":
      if (state.deceased)
        return yield* invalid("Record the estate representative’s signed response.")
      if (d?.stage !== "proposed")
        return yield* invalid("A review link requires proposed deductions.")
      return change(state, "deposit.link_issued", {})
    case "recordResponse":
      return answer(yield* respond(s, d, c, at), state)
    case "disputeFiled":
      if (!d || d.stage !== "disputed" || d.caseReference)
        return yield* invalid("No unfiled dispute exists.")
      yield* cancelPrompts(s, ["dispute"])
      return change(state, "deposit.dispute_filed", {
        settlement: { ...d, caseReference: c.caseReference },
      })
    case "adjudicate": {
      const settlement = yield* adjudicate(d, c, at)
      yield* cancelPrompts(s, ["release"])
      yield* prompt(s, "release", "Execute the recorded deposit award", today, true)
      return change(state, "deposit.adjudicated", { settlement })
    }
    case "release": {
      const settlement = yield* release(actor, s, d, c.reference, at)
      yield* cancelPrompts(s, ["release"])
      return change(
        state,
        settlement.stage === "released" ? "deposit.released" : "deposit.undisputed_released",
        { settlement },
      )
    }
    case "terminate": {
      if (
        !state.checkout ||
        stage !== "deposit_settlement" ||
        d?.stage !== "released" ||
        d.paidPence !== s.depositPence ||
        d.reservedPence ||
        state.piDue ||
        state.maintenanceDue
      )
        return yield* invalid(
          "Finish check-out, prescribed information, maintenance handoff and deposit release first.",
        )
      const balances = yield* readBalances(actor, s)
      const problem = zeroBalanceProblem(balances)
      if (problem) return yield* failure("BALANCE_OUTSTANDING", problem)
      return change(state, "tenancy.terminated", { stage: "terminated", rentSyncDue: true })
    }
  }
})
