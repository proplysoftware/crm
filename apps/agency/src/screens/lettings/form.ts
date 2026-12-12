import { Option, Schema } from "effect"
import { LettingsServiceLevel } from "@proply/contracts/appraisal"
import {
  DepositScheme,
  LettingAction,
  LIMITS,
  PartyRole,
  type LettingDetail,
  type Listed,
} from "@proply/contracts/lettings"
import type { ActionField } from "@proply/ui/components/action-fields-dialog"
import type { AppraisalOption } from "@proply/ui/components/appraisal-option-select"
import { amount, human, money, type Tag } from "./labels"

type Choices = readonly AppraisalOption<string>[]
export const choices = (values: readonly string[]): Choices =>
  values.map((value) => ({ value, label: human(value) }))
export const creating = (tag: Tag) =>
  tag === "createApplication" || tag === "createOffer" || tag === "createTenancy"
const editing = (tag: Tag) =>
  creating(tag) || tag === "counterOffer" || tag === "updateApplication" || tag === "updateTenancy"
export interface Draft {
  readonly tag: Tag
  readonly detail: LettingDetail | undefined
  readonly values: ReadonlyMap<string, string>
  readonly parties: Choices
  readonly listing: Listed | undefined
  readonly rows: readonly number[]
  readonly requestId: string
  readonly manager: boolean
}
const utilities = ["gas", "electric", "water"] as const
const chargeKind = (kind: string) => (kind === "rent_demand" ? "rent" : "deposit")
const recipients = (d: LettingDetail | undefined) => [
  ...new Set(
    [
      ...(d?.members ?? [])
        .filter((m) => m.role === "lead_tenant" || m.role === "tenant")
        .map((m) => m.partyId),
      d?.tenancy?.depositPayerPartyId,
    ].flatMap((id) => (id ? [id] : [])),
  ),
]
export const newDraft = (tag: Tag, manager: boolean, d?: LettingDetail): Draft => {
  const t = d?.tenancy
  const values = new Map<string, string>([
    ["rentFrequencyUnit", d?.rentFrequencyUnit ?? "monthly"],
    ["rentFrequencyCount", String(d?.rentFrequencyCount ?? 1)],
    ["tenancyType", d?.tenancyType ?? "assured_periodic"],
    ["termMonths", d?.termMonths?.toString() ?? ""],
    ["roomId", d?.roomId ?? ""],
    ["rentPence", d ? amount(d.rentPence) : ""],
    ["depositPence", d ? amount(d.depositPence) : "0.00"],
    ["startDate", d?.startDate ?? ""],
    ["pets", d?.offer?.pets ? "yes" : ""],
    ["smokers", d?.offer?.smokers ? "yes" : ""],
    ["conditions", d?.offer?.conditions ?? ""],
    ["serviceLevel", d?.serviceLevel ?? ""],
    ["tdpScheme", t?.tdpScheme ?? "none"],
    ["landlordStatementFrequency", t?.landlordStatementFrequency ?? "monthly"],
    ["tenantBankReference", t?.tenantBankReference ?? ""],
    ["receivedOn", d?.today ?? ""],
    ["checkedOn", d?.today ?? ""],
    ["paidOn", d?.today ?? ""],
    ["date", d?.today ?? ""],
    ["writtenTermsProof", d?.writtenTermsProof ?? ""],
    ["representativeId", d?.representativeId ?? ""],
    ["role0", "lead_tenant"],
    ["payerPartyId", t?.leadTenantId ?? ""],
    ["recipientPartyId", t?.tenancyType === "company_let" ? "" : (t?.leadTenantId ?? "")],
  ])
  const parties = (d?.members ?? []).map((m, index) => {
    values.set("member" + index, m.partyId)
    values.set("role" + index, m.role)
    values.set("birth" + index, m.dateOfBirth ?? "")
    return { value: m.partyId, label: m.name }
  })
  return {
    tag,
    manager,
    detail: d,
    values,
    parties,
    listing: undefined,
    rows: parties.length ? parties.map((_, i) => i) : [0],
    requestId: crypto.randomUUID(),
  }
}
export const changeDraft = (
  draft: Draft,
  name: string,
  value: string,
  offers: readonly Listed[],
  options: Choices,
): Draft => {
  const values = new Map(draft.values)
  values.set(name, value)
  const next = { ...draft, values, requestId: crypto.randomUUID() }
  if (name === "add") return { ...next, rows: [...draft.rows, Math.max(...draft.rows) + 1] }
  if (name.startsWith("remove"))
    return { ...next, rows: draft.rows.filter((i) => "remove" + i !== name) }
  if (name === "listingId") {
    const listing = offers.find((l) => l.id === value)
    if (listing) {
      values.set("rentPence", listing.pricePence === null ? "" : amount(listing.pricePence))
      values.set("rentFrequencyUnit", listing.frequency === "monthly" ? "monthly" : "weekly")
      values.set("rentFrequencyCount", listing.frequency === "four_weekly" ? "4" : "1")
      values.set("serviceLevel", listing.serviceLevel)
      values.set("tenancyType", listing.companyLet ? "company_let" : "assured_periodic")
      values.set("roomId", "")
    }
    return { ...next, listing }
  }
  if (name === "tenancyType" && value === "assured_periodic") values.set("termMonths", "")
  if (name === "kind" && draft.tag === "recordFunds") {
    const item = draft.detail?.charges.find((c) => chargeKind(c.kind) === value)
    if (item) values.set("amountPence", amount(item.balancePence))
  }
  const selected = options.find((o) => o.value === value)
  return selected && !draft.parties.some((p) => p.value === value)
    ? { ...next, parties: [...draft.parties, selected] }
    : next
}

export function fieldsFor(draft: Draft, listings: readonly Listed[], matches: Choices) {
  const { tag, detail: d, rows, listing, values: v } = draft
  const result: ActionField[] = []
  const add = (
    name: string,
    label: string,
    type: ActionField["type"] = "text",
    optional = false,
    wide = false,
    hint?: string,
  ) => result.push({ name, label, type, optional, wide, ...(hint ? { hint } : {}) })
  const select = (name: string, label: string, options: Choices, optional = false, wide = false) =>
    result.push({ name, label, options, type: "select", optional, wide })
  const bool = (name: string, label: string) => add(name, label, "checkbox", true, true)
  const options = [
    ...draft.parties,
    ...matches.filter((p) => !draft.parties.some((o) => o.value === p.value)),
  ]
  const members = d?.members ?? []
  const household = members.map((m) => ({ value: m.partyId, label: m.name }))
  const occupiers = household.filter((p) =>
    members.some((m) => m.partyId === p.value && m.kind === "person" && m.role !== "guarantor"),
  )
  const search = () => {
    add(
      "search",
      "Find a person or company",
      "search",
      true,
      true,
      "Search by name, email or phone. Select a result below.",
    )
    if ((listing || d?.listingId) && (draft.manager || tag !== "recordFunds"))
      add("addContact", "Add a new contact", "button")
  }
  const evidence = (label = "Evidence reference") =>
    add(
      "evidence",
      label,
      "text",
      false,
      true,
      "Use the document or delivery reference. Keep identity documents in the vault.",
    )
  const payment = () => add("paymentReference", "Payment reference")
  const t = d?.tenancy
  if (creating(tag)) {
    add("propertySearch", "Find a marketed letting", "search", true, true)
    const candidates =
      listing && !listings.some((l) => l.id === listing.id) ? [listing, ...listings] : listings
    select(
      "listingId",
      "Property",
      candidates.map((l) => ({ value: l.id, label: l.address })),
      false,
      true,
    )
  }
  if (editing(tag)) {
    const company = listing?.companyLet || d?.tenancyType === "company_let"
    if (creating(tag) && listing?.hmoLicensed)
      select(
        "roomId",
        "Bedroom",
        Array.from({ length: listing.bedrooms ?? 0 }, (_, i) => ({
          value: "room_" + (i + 1),
          label: "Room " + (i + 1),
        })),
        true,
      )
    add("startDate", "Move-in date", "date")
    select(
      "tenancyType",
      "Tenancy type",
      choices(company ? ["company_let"] : ["assured_periodic", "licence", "non_assured"]),
    )
    if (v.get("tenancyType") !== "assured_periodic")
      add("termMonths", "Fixed term in months", "integer")
    add(
      "rentPence",
      "Rent per interval (£)",
      "money",
      false,
      true,
      "Enter the full amount for the selected interval.",
    )
    select("rentFrequencyUnit", "Rent frequency", choices(["monthly", "weekly"]))
    add(
      "rentFrequencyCount",
      "Units per interval",
      "integer",
      false,
      false,
      "For every four weeks, choose weekly and enter 4.",
    )
    if (tag === "createOffer" || tag === "counterOffer") {
      if (tag === "createOffer") {
        search()
        select("applicantPartyId", "Applicant", options, false, true)
      }
      bool("pets", "Pets")
      bool("smokers", "Smokers")
      add("conditions", "Conditions", "textarea", true, true)
    } else {
      add("depositPence", "Security deposit (£)", "money")
      if (tag === "createTenancy" || tag === "updateTenancy") {
        select("serviceLevel", "Service level", choices(LettingsServiceLevel.literals))
        select("tdpScheme", "Deposit scheme", choices(company ? ["none"] : DepositScheme.literals))
        select(
          "landlordStatementFrequency",
          "Statements",
          choices(["monthly", "quarterly", "on_receipt"]),
        )
        add("tenantBankReference", "Bank reference", "text", true)
      }
      search()
      for (const [index, row] of rows.entries()) {
        select("member" + row, "Household member " + (index + 1), options, false, true)
        select("role" + row, "Role", choices(PartyRole.literals))
        add("birth" + row, "Date of birth", "date", true)
        if (rows.length > 1) add("remove" + row, "Remove member " + (index + 1), "button")
      }
      if (rows.length < LIMITS.maxRoster) add("add", "Add household member", "button")
    }
  }
  switch (tag) {
    case "relayOffer":
      add(
        "deliveryProof",
        "Manual delivery reference",
        "text",
        true,
        true,
        "Required when an owner cannot receive email.",
      )
      break
    case "closeOffer":
      select("decision", "Decision", choices(["reject", "withdraw"]))
      add("reason", "Reason", "textarea", false, true)
      break
    case "acceptOffer":
      add(
        "depositPence",
        "Security deposit (£)",
        "money",
        false,
        true,
        d?.depositCap != null ? "Maximum " + money(d.depositCap) : undefined,
      )
      break
    case "startReferencing":
    case "recordReference":
    case "rightToRent": {
      const targets =
        tag === "rightToRent"
          ? occupiers
          : household.filter(
              (p) =>
                members.some((m) => m.partyId === p.value && m.role !== "permitted_occupier") &&
                (tag !== "recordReference" ||
                  d?.checks.some(
                    (c) =>
                      c.kind === "reference" && c.partyId === p.value && c.result === "in_progress",
                  )),
            )
      select("partyId", "Party", targets, false, true)
      if (tag === "startReferencing") {
        add("contactProof", "Consent and contact reference", "text", false, true)
        bool("rerun", "Reopen a completed check")
        break
      }
      add("checkedOn", "Check date", "date")
      if (tag === "recordReference") {
        select(
          "outcome",
          "Reference result",
          choices(["passed", "failed", "conditional_guarantor_required"]),
        )
        add("annualIncomePence", "Verified annual income (£)", "money")
      } else {
        select(
          "method",
          "Method",
          choices([
            "uk_irish_passport",
            "home_office_share_code",
            "idsp_digital",
            "landlord_checking_service",
          ]),
        )
        select("outcome", "Right to Rent", choices(["unlimited", "time_limited", "failed"]))
        if (v.get("outcome") === "time_limited") add("expiresOn", "Permission expires", "date")
      }
      evidence()
      break
    }
    case "recordHoldingDeposit":
      add("receivedOn", "Received on", "date")
      add(
        "amountPence",
        "Holding deposit (£)",
        "money",
        false,
        false,
        d?.holdingCap != null ? "Maximum " + money(d.holdingCap) : undefined,
      )
      payment()
      break
    case "extendDeadline":
      add("deadline", "New deadline", "date")
      evidence("Written extension reference")
      break
    case "closeApplication":
      select(
        "cause",
        "Reason for closing",
        choices([
          "applicant_withdrew",
          "right_to_rent_failed",
          "false_or_misleading_info",
          "applicant_failed_reasonable_steps",
          "landlord_withdrew",
          "landlord_term_change",
          "unsuccessful",
        ]),
        false,
        true,
      )
      add("reason", "Decision notes", "textarea", false, true)
      if (draft.manager && d?.holding?.status === "received") {
        bool("retain", "Request retention on a statutory ground")
        if (v.get("retain") === "yes")
          add("groundEvidence", "Evidence of the retention ground", "text", false, true)
      }
      bool("reopenListing", "Put the listing back on the market")
      break
    case "refundHolding":
      payment()
      break
    case "serveRetentionNotice":
      evidence("Written notice delivery reference")
      break
    case "cancel":
      add("reason", "Reason for cancellation", "textarea", false, true)
      bool("reopenListing", "Put the listing back on the market")
      break
    case "inviteSignatures": {
      const kinds = [{ value: "tenancy_agreement_ast", label: "Tenancy agreement" }]
      if (members.some((m) => m.role === "guarantor"))
        kinds.push({ value: "guarantor_deed", label: "Guarantor deed" })
      select("category", "Document", kinds, false, true)
      if (v.get("category") === "tenancy_agreement_ast") {
        if (t?.tenancyType === "company_let")
          select("representativeId", "Authorised company signatory", occupiers)
        else
          add(
            "writtenTermsProof",
            "Proof of written terms served before signing",
            "text",
            false,
            true,
          )
      }
      add(
        "pdf",
        "Final PDF for signature",
        "file",
        false,
        true,
        "Use the agreed terms and all required statutory clauses. Invitations go to the linked parties.",
      )
      break
    }
    case "voidInvitation":
      select(
        "envelopeId",
        "Invitation",
        (d?.envelopes ?? [])
          .filter((e) => ["created", "in_progress"].includes(e.status))
          .map((e) => ({ value: e.id, label: e.title })),
        false,
        true,
      )
      add("reason", "Reason", "textarea", false, true)
      break
    case "activate": {
      const docs = (category: string) =>
        (d?.envelopes ?? [])
          .filter((e) => e.category === category && e.sealed)
          .map((e) => ({ value: e.id, label: e.title + " (" + e.id.slice(-6) + ")" }))
      select(
        "agreementId",
        "Executed tenancy agreement",
        docs("tenancy_agreement_ast"),
        false,
        true,
      )
      if (members.some((m) => m.role === "guarantor"))
        select("deedId", "Executed guarantor deed", docs("guarantor_deed"), false, true)
      if (t?.tenancyType === "company_let")
        select("representativeId", "Company signatory", occupiers)
      else
        add(
          "writtenTermsProof",
          "Proof of written terms served before signing",
          "text",
          false,
          true,
        )
      if (t?.tdpScheme === "deposit_replacement_scheme")
        add("replacementProof", "Voluntary replacement agreement")
      if (t?.isHmo) add("licenceCapacity", "Licensed occupancy", "integer")
      if (d?.holding && ["received", "refund_due"].includes(d.holding.status)) {
        select(
          "holdingAction",
          "Holding deposit",
          choices(
            t?.serviceLevel === "let_only" || d.holding.status === "refund_due"
              ? ["refund"]
              : ["refund", "apply_to_rent", "apply_to_deposit"],
          ),
        )
        add(
          "consent",
          v.get("holdingAction") === "refund" ? "Refund reference" : "Written allocation consent",
        )
      }
      bool("vatRegistered", "Agency is VAT registered")
      break
    }
    case "recordFunds":
      select(
        "kind",
        "Charge",
        (d?.charges ?? [])
          .filter((c) => c.status !== "cancelled" && c.balancePence > 0n)
          .map((c) => ({
            value: chargeKind(c.kind),
            label: human(c.kind) + " (" + money(c.balancePence) + ")",
          })),
      )
      add("amountPence", "Amount received (£)", "money")
      add("paidOn", "Cleared on", "date")
      payment()
      search()
      select("payerPartyId", "Payer", options, false, true)
      break
    case "protectDeposit":
      add("tdpReference", "Scheme reference")
      evidence("Certificate reference")
      break
    case "servePI":
      for (const id of recipients(d))
        bool(
          "served" + id,
          "Served information and leaflet to " +
            (members.find((m) => m.partyId === id)?.name ?? "third-party payer " + id),
        )
      evidence("Proof of service")
      break
    case "checkIn": {
      const keys = (d?.keys ?? [])
        .filter((k) => k.status === "checked_in")
        .map((k) => ({ value: k.keySetId, label: k.tag }))
      const managed = t?.serviceLevel === "fully_managed"
      add("date", "Check-in date", "date")
      add("alarmTestProof", "Smoke and CO test record")
      select("recipientPartyId", "Key recipient", occupiers)
      select("keySetId", "Tenant key set", keys)
      if (managed)
        select(
          "managementKeyId",
          "Retained branch set",
          keys.filter((k) => k.value !== v.get("keySetId")),
        )
      add("inventory", "Signed inventory reference", "text", !managed)
      for (const name of utilities) {
        add(name, human(name) + " reading", "text", true)
        add(name + "Photo", human(name) + " photo reference", "text", !v.get(name))
      }
      if (t?.serviceLevel === "let_only")
        add("landlordReceipt", "Landlord’s receipt", "text", draft.manager)
      if (draft.manager)
        add(
          "overrideReason",
          "Reason to release keys without cleared funds",
          "textarea",
          true,
          true,
        )
      break
    }
  }
  return result
}

const pence = (text: string) => {
  const [whole, fraction = ""] = text.split(".")
  return /^\d+(?:\.\d{1,2})?$/.test(text)
    ? String(BigInt(whole ?? "0") * 100n + BigInt(fraction.padEnd(2, "0")))
    : null
}
export const buildAction = (draft: Draft, fields: readonly ActionField[]) => {
  const { detail: d, tag, values, rows, listing } = draft
  const value = (key: string) => values.get(key)?.trim() ?? ""
  const invalid = fields.filter((f) => {
    if (f.type === "button" || f.type === "checkbox") return false
    const text = value(f.name)
    if (!text) return !f.optional
    if (f.type === "select") return !f.options?.some((o) => o.value === text)
    if (f.type === "money") return pence(text) === null
    return f.type === "integer" && !/^\d+$/.test(text)
  })
  if (invalid.length) return { error: "Check " + invalid.map((f) => f.label).join(", ") }
  const form = Object.fromEntries(
    fields.map((f) => {
      const text = value(f.name)
      return [
        f.name,
        f.type === "checkbox"
          ? text === "yes"
          : f.type === "integer"
            ? Number(text)
            : f.type === "money"
              ? pence(text)
              : text || null,
      ] as const
    }),
  )
  const isCompany = value("tenancyType") === "company_let"
  const members = rows.map((i) => ({
    partyId: value("member" + i),
    role: value("role" + i),
    dateOfBirth: value("birth" + i) || null,
  }))
  const readings = utilities
    .filter((u) => value(u) || value(u + "Photo"))
    .map((utility) => ({ utility, reading: value(utility), photo: value(utility + "Photo") }))
  const raw = {
    _tag: tag,
    id: d?.id,
    version: d?.version,
    kind: d?.kind,
    roomId: d?.roomId ?? null,
    isHmo: d?.isHmo ?? listing?.hmoLicensed ?? false,
    termMonths: null,
    expiresOn: null,
    groundEvidence: null,
    retain: false,
    representativeId: null,
    licenceCapacity: null,
    holdingAction: null,
    consent: null,
    writtenTermsProof: null,
    deedId: null,
    replacementProof: null,
    ...form,
    members,
    recipients: recipients(d).filter((id) => value("served" + id) === "yes"),
    inspection: {
      managementKeyId: null,
      landlordReceipt: null,
      overrideReason: null,
      ...form,
      readings,
    },
  }
  if (creating(tag) && !listing) return { error: "Select a marketed property." }
  if (tag === "servePI" && raw.recipients.length !== recipients(d).length)
    return { error: "Confirm delivery to each recipient." }
  if (editing(tag) && isCompany && value("termMonths") === "")
    return { error: "Enter the fixed term." }
  const parsed = Schema.decodeUnknownOption(LettingAction)(raw)
  if (Option.isNone(parsed))
    return { error: "Check the dates, references, meter photos, amounts and term length." }
  return { action: parsed.value }
}
