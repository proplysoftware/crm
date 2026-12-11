import type { Source, State } from "@proply/contracts/tenancy"
import { addLondonDays as days } from "../appraisal/domain/dates"
import { TENANCY_LIFECYCLE_CONFIG as C } from "./lifecycle-config"
import { assured } from "./rules"

export function deadlines(s: Source, state: State, today: string) {
  const due = [] as string[]
  if (state.rentSyncDue || state.maintenanceDue) due.push(today)
  if (state.voidDue) due.push(state.voidDue)
  if (state.stage === "terminated") return due
  if (
    !state.deceased &&
    (state.stage === "active" || state.stage === "expiring" || state.stage === "renewing")
  ) {
    if (state.renewal?.signed) due.push(state.renewal.startDate)
    else if (s.endDate) {
      if (s.serviceLevel !== "let_only" && state.stage !== "renewing") {
        const alert = C.expiryDays.find((d) => !state.expiryAlert || d < state.expiryAlert)
        if (alert) due.push(days(s.endDate, -alert))
      }
      if (assured(s)) due.push(days(s.endDate, 1))
    }
  }
  if (
    state.stage === "notice_served" &&
    state.notice &&
    state.notice.kind !== "section_8" &&
    !state.deceased
  )
    due.push(days(state.notice.expiresOn, -C.preparationDays))
  if (state.stage === "ending" && state.moveOut && !state.deceased)
    due.push(days(state.moveOut.on, 1))
  const d = state.settlement
  if (d?.dueOn && d.alert !== "breach") {
    const threshold =
      d.alert === "urgent"
        ? C.alertDays.breach
        : d.alert === "warning"
          ? C.alertDays.urgent
          : C.alertDays.warning
    due.push(days(d.dueOn, threshold - C.releaseDays))
  }
  return due
}
export const nextAction = (s: Source, state: State, today: string) =>
  deadlines(s, state, today).toSorted()[0] ?? null
