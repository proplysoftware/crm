import type { Command, Source, State, Balances } from "@proply/contracts/tenancy"
import { assured, zeroBalanceProblem } from "./rules"
import { amountDue, releasePlan } from "./settlement"

export function availableActions(
  s: Source,
  state: State,
  today: string,
  manage: boolean,
  edit: boolean,
  balances: Balances | null,
) {
  const out: Command["_tag"][] = []
  const { stage, settlement: d, renewal, notice, swap, deceased, checkout, piDue } = state
  if (!edit || stage === "terminated") return out
  if (!checkout) {
    if (manage && !swap && !renewal && (!state.handover || !notice)) out.push("setup")
    if (swap) {
      if (manage) out.push("completeSwap")
      out.push("cancelSwap")
    }
    if (renewal && !renewal.signed) {
      if (manage && !deceased) out.push("commitRenewal")
      out.push("cancelRenewal")
    }
    if (manage && piDue) out.push("servePI")
    if (manage && !notice && !swap && !renewal?.signed) {
      if (!renewal && !deceased) {
        if (s.endDate && (s.tenancyType === "company_let" || s.tenancyType === "non_assured"))
          out.push("renew")
        if (s.endDate && s.endDate < today && assured(s)) out.push("rollPeriodic")
        if (
          !piDue &&
          !s.roomId &&
          s.parties.filter((p) => !p.movedOutDate && p.role !== "guarantor").length > 1
        )
          out.push("sharerSwap")
      }
      out.push("notice")
    }
    if (
      (stage === "notice_served" && (manage || !deceased)) ||
      (manage &&
        deceased &&
        !notice &&
        (stage === "active" || stage === "expiring" || stage === "renewing"))
    )
      out.push("moveOut")
    if (manage) {
      if (notice && stage !== "holdover_possession" && !state.possession?.order)
        out.push("withdrawNotice")
      if (stage === "holdover_possession" || notice?.kind === "section_8") out.push("possession")
      if (stage === "ending" && state.moveOut && state.moveOut.on < today && !deceased)
        out.push("holdover")
      if (state.handover && (stage === "ending" || stage === "holdover_possession"))
        out.push("checkout")
      if (
        !deceased &&
        s.tenancyType !== "company_let" &&
        s.parties.filter(
          (p) => !p.movedOutDate && (p.role === "lead_tenant" || p.role === "tenant"),
        ).length === 1
      )
        out.push("recordDeath")
    }
  } else if (!d && manage) out.push("propose")
  if (checkout && piDue && manage) out.push("servePI")
  if (d?.stage === "proposed") {
    if (!deceased) out.push("reviewLink")
    if (manage) out.push("recordResponse")
  }
  if (manage && d) {
    if (d.stage === "disputed") out.push(d.caseReference ? "adjudicate" : "disputeFiled")
    if (amountDue(releasePlan(s, d))) out.push("release")
    if (
      d.stage === "released" &&
      !piDue &&
      !state.maintenanceDue &&
      balances &&
      !zeroBalanceProblem(balances)
    )
      out.push("terminate")
  }
  return out
}
