import type { LettingAction, LettingDetail, Resource, Summary } from "@proply/contracts/lettings"
import { LettingsError } from "@proply/contracts/lettings"
import type { StaffRole } from "@proply/contracts/appraisal"
import { summariseError } from "../valuations/errors"
export type Tag = LettingAction["_tag"]
export const titles = {
  offer: "Lettings offers",
  application: "Applications",
  tenancy: "Tenancies",
}
export const create: Record<Resource, Tag> = {
  offer: "createOffer",
  application: "createApplication",
  tenancy: "createTenancy",
}
export const statuses = {
  offer: ["pending", "relayed_to_owner", "countered", "accepted", "rejected", "withdrawn"],
  application: ["pending", "in_progress", "accepted", "declined", "withdrawn"],
  tenancy: ["open", "active", "ending", "terminated", "cancelled"],
}
export const labels: Record<Tag, string> = {
  createOffer: "New offer",
  relayOffer: "Relay to landlord",
  counterOffer: "Record counter-offer",
  closeOffer: "Reject or withdraw",
  acceptOffer: "Accept offer",
  createApplication: "New application",
  updateApplication: "Edit household and terms",
  startReferencing: "Start referencing",
  recordReference: "Record reference",
  rightToRent: "Record Right to Rent",
  recordHoldingDeposit: "Record holding deposit",
  extendDeadline: "Extend deadline",
  closeApplication: "Close application",
  refundHolding: "Refund holding deposit",
  serveRetentionNotice: "Confirm notice and retain",
  acceptApplication: "Open tenancy",
  createTenancy: "New tenancy",
  updateTenancy: "Edit tenancy",
  inviteSignatures: "Send for signature",
  voidInvitation: "Void invitation",
  activate: "Activate tenancy",
  cancel: "Cancel tenancy",
  recordFunds: "Record cleared funds",
  protectDeposit: "Protect deposit",
  servePI: "Confirm prescribed information",
  checkIn: "Release keys",
}
export const human = (value: string) =>
  value.replaceAll(/[_.]/g, " ").replace(/^./, (s) => s.toUpperCase())
export const amount = (value: bigint) =>
  String(value / 100n) + "." + String(value % 100n).padStart(2, "0")
export const money = (value: bigint) =>
  "£" + (value / 100n).toLocaleString("en-GB") + "." + String(value % 100n).padStart(2, "0")
export const rent = (d: Pick<Summary, "rentPence" | "rentFrequencyUnit" | "rentFrequencyCount">) =>
  money(d.rentPence) +
  " " +
  (d.rentFrequencyCount === 1
    ? d.rentFrequencyUnit
    : "every " + d.rentFrequencyCount + (d.rentFrequencyUnit === "monthly" ? " months" : " weeks"))
export const day = (value: string | null) =>
  value
    ? new Date(value).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Europe/London",
      })
    : "Not set"
export const tone = (status: string) =>
  ["active", "accepted", "paid", "passed", "unlimited", "protected"].includes(status)
    ? ("success" as const)
    : ["cancelled", "rejected", "failed", "declined", "refund_due", "notice_due"].includes(status)
      ? ("destructive" as const)
      : ("info" as const)
export const errorProps = (error: unknown) => {
  if (error instanceof LettingsError) return { title: error.message, items: error.details }
  const { title, description, details } = summariseError(error)
  return { title, message: description, items: details }
}
export const manager = (role: StaffRole | undefined) => role === "admin" || role === "manager"
export const negotiator = (role: StaffRole | undefined) => manager(role) || role === "negotiator"
export const actions = (d: LettingDetail, role: StaffRole | undefined): Tag[] => {
  const edit = negotiator(role),
    admin = manager(role),
    accounts = admin || role === "accounts"
  const list: Tag[] = []
  const { kind, status, holding: h, tenancy: t } = d
  if (kind === "offer" && edit && ["pending", "relayed_to_owner", "countered"].includes(status))
    return [
      status === "relayed_to_owner" ? "counterOffer" : "relayOffer",
      "acceptOffer",
      "closeOffer",
    ]
  if (kind === "application") {
    if (["pending", "in_progress"].includes(status)) {
      if (edit) list.push("updateApplication", "acceptApplication", "closeApplication")
      if (accounts && !h) list.push("recordHoldingDeposit")
      if (edit && h?.status === "received") list.push("extendDeadline")
    }
    if (accounts && h && ["refund_due", "notice_due", "received"].includes(h.status))
      list.push("refundHolding")
    if (admin && h?.status === "notice_due") list.push("serveRetentionNotice")
  }
  if (status === "open" && admin) {
    list.push("updateTenancy", "inviteSignatures")
    if (d.envelopes.some((e) => ["created", "in_progress"].includes(e.status)))
      list.push("voidInvitation")
    list.push("activate", "cancel")
  }
  if (
    edit &&
    ((kind === "application" && ["pending", "in_progress"].includes(status)) || status === "open")
  ) {
    list.push("startReferencing")
    if (d.checks.some((c) => c.kind === "reference" && c.result === "in_progress"))
      list.push("recordReference")
    list.push("rightToRent")
  }
  if (t?.status === "active") {
    if (accounts && d.charges.some((c) => c.status !== "cancelled" && c.balancePence > 0n))
      list.push("recordFunds")
    if (accounts && t.tdpDeadlineAt && !t.prescribedInfoServedAt)
      list.push(t.depositProtectedAt ? "servePI" : "protectDeposit")
    if (edit && !d.inspection) list.push("checkIn")
    if (edit) list.push("rightToRent")
  }
  return list
}
