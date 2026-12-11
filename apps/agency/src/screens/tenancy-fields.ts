import type { RecordFieldProps as Field } from "@proply/ui/components/record-fields"
import type { PartySummary } from "@proply/contracts/appraisal"
import { RightToRentMethod } from "@proply/contracts/lettings"
import {
  Deduction,
  Defect,
  Ground,
  Notice,
  Utility,
  type LifecycleView,
} from "@proply/contracts/tenancy"
import { poundsInput, sterling, words, displayDate } from "@proply/client/tenancy"
import type { ActionName } from "./tenancy-form"

interface Section {
  title: string
  hint?: string
  fields: Field[]
  row?: string
}
const text = (name: string, label: string, initial?: string | null, optional = false): Field => ({
  name,
  label,
  initial,
  optional,
})
const opt = (name: string, label: string, initial?: string | null) =>
  text(name, label, initial, true)
const date = (name: string, label: string, initial?: string | null, optional = false): Field => ({
  ...text(name, label, initial, optional),
  kind: "date",
})
const amount = (name: string, label: string, pence?: bigint): Field => ({
  name,
  label,
  initial: pence === undefined ? undefined : poundsInput(pence),
  kind: "money",
})
const count = (name: string, label: string, initial?: number | null, optional = false): Field => ({
  name,
  label,
  initial,
  optional,
  kind: "integer",
})
const choices = (values: readonly string[]) =>
  values.map((value) => ({ value, label: words(value) }))
const choose = (
  name: string,
  label: string,
  options: NonNullable<Field["choices"]>,
  initial?: string,
  optional = false,
): Field => ({ name, label, initial, choices: options, optional })
const check = (name: string, label: string, ticked = false): Field => ({
  name,
  label,
  kind: "check",
  ticked,
})
const section = (title: string, fields: Field[], hint?: string): Section => ({
  title,
  fields,
  hint,
})
const keyHints = (v: LifecycleView) =>
  v.keys.length
    ? "Issued sets: " + v.keys.map((k) => k.tag).join(", ")
    : "No physical keys are currently issued."
const fees = () => amount("feePence", "Fee including VAT", 0n)
const people = (v: LifecycleView) =>
  v.source.parties
    .filter((p) => !p.movedOutDate && p.role !== "guarantor")
    .map((p) => ({ value: p.partyId, label: p.name + " (" + words(p.role) + ")" }))
export function sections(
  tag: ActionName,
  v: LifecycleView,
  rows: readonly string[],
  selection: ReadonlyMap<string, string>,
  results: readonly PartySummary[],
): Section[] {
  const { source: s, state, today } = v
  const { handover: h, notice: n, settlement: d, checkout: out, possession, renewal } = state
  const agreements = (category: string) =>
    v.agreements
      .filter((a) => a.category === category)
      .map((a) => ({ value: a.id, label: a.title + " (" + a.id + ")" }))
  switch (tag) {
    case "setup":
      return [
        section(
          "Move-in evidence",
          [
            text("inventory", "Signed inventory reference", h?.inventory),
            opt("authority", "Management authority", h?.authority),
            ...(!v.keys.length
              ? [text("noKeysReason", "Reason for no physical keys", h?.noKeysReason)]
              : []),
          ],
          keyHints(v),
        ),
        section("Metered supplies", [
          ...Utility.literals.map((u) => check(u, words(u), h?.utilities.includes(u))),
          opt("noMetersReason", "Reason if no meters", h?.noMetersReason),
        ]),
        section("Agreement and licence", [
          date("breakFrom", "Break window opens", h?.breakFrom, true),
          date("breakTo", "Break window closes", h?.breakTo, true),
          count("noticeDays", "Contractual notice in days", h?.noticeDays, true),
          ...(s.isHmo
            ? [
                count("licenceLimit", "Licensed occupiers", h?.licenceLimit),
                count("householdLimit", "Licensed households", h?.householdLimit),
              ]
            : []),
          opt("protection", "Protection reference", h?.protection),
          opt("prescribedInfo", "Prescribed information receipt", h?.prescribedInfo),
        ]),
      ]
    case "renew":
      return [
        section(
          "Next term",
          [
            count("months", "Length in months"),
            amount("rentPence", "Rent for the full interval", s.rentPence),
            fees(),
            text("authority", "Landlord approval"),
          ],
          v.nextTermStart ? "Starts " + displayDate(v.nextTermStart) : undefined,
        ),
      ]
    case "commitRenewal":
      return [
        section(
          "Signed addendum",
          [choose("signedAgreement", "Signed addendum", agreements("tenancy_renewal_addendum"))],
          renewal
            ? displayDate(renewal.startDate) +
                " to " +
                displayDate(renewal.endDate) +
                " at " +
                sterling(renewal.rentPence) +
                " per interval. Renewal fee " +
                sterling(renewal.feePence) +
                ". Verify all parties before confirming."
            : undefined,
        ),
      ]
    case "cancelRenewal":
    case "cancelSwap":
      return [section("End the pending change", [text("reason", "Reason")])]
    case "rollPeriodic":
      return [
        section(
          "Keep the existing terms",
          [],
          "The current rent and original tenancy start date will be retained.",
        ),
      ]
    case "sharerSwap":
      return [
        section("Occupiers", [
          choose("outgoingId", "Leaving", people(v)),
          choose("leadTenantId", "Continuing lead", people(v), s.leadTenantId),
          text("partySearch", "Search people"),
          choose(
            "incomingId",
            "Incoming person",
            results
              .filter((p) => p.kind === "person")
              .map((p) => ({
                value: p.id,
                label: p.displayName + (p.email ? " (" + p.email + ")" : ""),
              })),
          ),
          count("households", "New household count"),
          text("consent", "Landlord consent"),
          text("contactProof", "Verified contact details and authority to request references"),
        ]),
        section(
          "Variation fee",
          [
            fees(),
            opt("tenantRequest", "Tenant’s request"),
            opt("reasonableCost", "Evidence of costs above £50"),
          ],
          "Enter zero for a fee-free variation.",
        ),
      ]
    case "completeSwap":
      return [
        section("Incoming occupier", [
          date("dateOfBirth", "Date of birth"),
          choose("method", "Right to Rent method", choices(RightToRentMethod.literals)),
          date("checkedOn", "Checked on", today),
          text("rightToRent", "Right to Rent evidence"),
          date("expiresOn", "Time-limited right expires", null, true),
          ...(s.tenancyType === "company_let"
            ? []
            : [
                text("referencing", "Passed credit, employment and landlord report"),
                amount("annualIncomePence", "Verified annual income"),
              ]),
        ]),
        section(
          "Assignment",
          [
            choose("deed", "Completed assignment deed", agreements("tenancy_assignment_deed")),
            opt("depositTransfer", "Deposit share transfer and scheme notification"),
            ...v.keys
              .filter((k) => k.holderPartyId === state.swap?.outgoingId)
              .map((k) => text("transfer." + k.keySetId, "Handover receipt for " + k.tag)),
          ],
          "The landlord, leaving and incoming sharers, continuing tenants and guarantors must sign the deed.",
        ),
      ]
    case "servePI":
      return [
        section("Updated deposit protection", [
          text("certificate", "PI certificate and proof of service"),
          text("roster", "Scheme roster confirmation"),
          ...v.piRecipients.map((p) => check("pi." + p.partyId, "Served on " + p.name)),
        ]),
      ]
    case "notice": {
      const kind = selection.get("kind")
      return [
        section(
          "Service",
          [
            choose(
              "kind",
              "Type",
              choices(Notice.fields.kind.literals.filter((k) => k !== "section_21")),
            ),
            choose("method", "Method", choices(Notice.fields.method.literals)),
            date("servedOn", "Served on", today),
            date("deemedOn", "Deemed service date", today),
            date("expiresOn", "Expiry or surrender date"),
            text("evidence", "Service evidence"),
            kind === "mutual_surrender"
              ? choose("agreement", "Signed surrender", agreements("mutual_surrender"))
              : opt("agreement", "Written agreement to earlier date"),
          ],
          "Record service only after reviewing the signed paperwork.",
        ),
        ...(kind === "section_8"
          ? [
              section(
                "Served Form 3A",
                [
                  ...Ground.literals.map((g) => check("ground." + g, "Ground " + g)),
                  opt("arrearsSchedule", "Arrears schedule at service"),
                  amount("excludedBenefitsPence", "Delayed benefit payments", 0n),
                ],
                "Expiry alone does not give vacant possession.",
              ),
            ]
          : []),
      ]
    }
    case "withdrawNotice":
      return [
        section(
          "Restore the tenancy",
          [text("mutualConsent", "Written consent from both parties")],
          "This cancels the scheduled move, withdraws re-marketing and reconciles the rent demand.",
        ),
      ]
    case "moveOut":
      return [
        section(
          "Departure",
          [
            date("on", "Agreed date", n?.expiresOn),
            opt("agreement", "Surrender agreement or court order"),
            check("inspection", "Book inspection", s.serviceLevel === "fully_managed"),
            opt("remarketAuthority", "Written re-marketing authority"),
            date("availableFrom", "Available from", null, true),
          ],
          "Leave re-marketing authority blank to keep the property off the market.",
        ),
      ]
    case "holdover":
      return [
        section(
          "Possession not recovered",
          [],
          "This pauses ordinary rent demands and flags the case for legal review.",
        ),
      ]
    case "possession":
      return [
        section("Court proceedings", [
          text("claim", "Claim reference", possession?.claim),
          date("issuedOn", "Claim issued", possession?.issuedOn),
          date("hearing", "Hearing", possession?.hearing, true),
          date("order", "Possession order", possession?.order, true),
          opt("warrant", "Warrant or writ reference", possession?.warrant),
          date("eviction", "Bailiff appointment", possession?.eviction, true),
        ]),
      ]
    case "recordDeath":
      return [
        section(
          "Estate handling",
          [text("evidence", "Verified notification of death")],
          "Record the estate for sensitive handling. The tenancy remains open.",
        ),
      ]
    case "checkout":
      return [
        section(
          "Vacant possession",
          [
            date("vacatedAt", "Actual date", today),
            choose(
              "possession",
              "Evidence type",
              choices(["surrender", "bailiff", "executor", "public_trustee", "abandonment"]),
            ),
            text("proof", "Proof of vacant possession"),
            text("inspection", "Check-out report", null, s.serviceLevel === "let_only"),
            ...(s.serviceLevel === "let_only" ? [opt("waiver", "Inspection waiver")] : []),
            text("forwardingAddress", "Forwarding address"),
            opt("occupationAuthority", "Use and occupation authority for late departure"),
          ],
          "Compare against " + h?.inventory,
        ),
        ...(selection.get("possession") === "abandonment"
          ? [
              section("Abandonment verification", [
                text("utilityCheck", "Utility consumption"),
                text("contactLog", "Contact attempts"),
                text("warning", "Displayed warning notice"),
                text("legalSignOff", "Legal approval"),
              ]),
            ]
          : []),
        section(
          "Key returns",
          v.keys.map((k) => choose("key." + k.keySetId, k.tag, choices(["returned", "lost"]))),
          keyHints(v),
        ),
        ...(h?.utilities ?? []).map((u) => {
          const k = u + "."
          return section(words(u), [
            check(k + "inaccessible", "Meter inaccessible"),
            ...(selection.get(k + "inaccessible")
              ? [text(k + "reason", "Reason")]
              : [
                  text(k + "serial", "Meter serial"),
                  opt(k + "supplyId", "MPAN or MPRN"),
                  { ...text(k + "reading", "Reading"), kind: "decimal" as const },
                  date(k + "takenOn", "Read on", today),
                  text(k + "photo", "Photo reference"),
                ]),
          ])
        }),
        ...rows.map((id, i) => ({
          ...section("Defect " + (i + 1), [
            text(id + "room", "Room or asset"),
            text(id + "before", "Check-in condition"),
            text(id + "after", "Check-out condition"),
            text(id + "photo", "Photo reference"),
            choose(id + "liability", "Liability", choices(Defect.fields.liability.literals)),
            count(id + "age", "Age in months"),
            count(id + "life", "Expected life in months"),
            amount(id + "cost", "Evidenced cost"),
            check(id + "repair", "Request maintenance"),
          ]),
          row: id,
        })),
      ]
    case "propose":
      return [
        section(
          "Landlord decision",
          [text("authority", "Approval reference")],
          "Deposit " + sterling(s.depositPence) + ". Leave deductions empty to return it in full.",
        ),
        ...rows.map((id, i) => ({
          ...section("Deduction " + (i + 1), [
            choose(id + "kind", "Category", choices(Deduction.fields.kind.literals)),
            amount(id + "amount", "Claim"),
            text(id + "description", "Description for resident"),
            text(id + "evidence", "Evidence reference"),
            ...(out?.defects.length
              ? [
                  choose(
                    id + "defect",
                    "Check-out defect",
                    out.defects.map((defect) => ({
                      value: defect.id,
                      label:
                        defect.room +
                        " (" +
                        sterling(v.claims.find((c) => c.id === defect.id)?.amountPence ?? 0n) +
                        " maximum)",
                    })),
                    undefined,
                    true,
                  ),
                ]
              : []),
            ...(v.unpaidRent.length
              ? [
                  choose(
                    id + "invoice",
                    "Unpaid rent",
                    v.unpaidRent.map((inv) => ({
                      value: inv.id,
                      label: inv.invoiceNumber + " (" + sterling(inv.balancePence) + ")",
                    })),
                    undefined,
                    true,
                  ),
                ]
              : []),
          ]),
          row: id,
        })),
      ]
    case "reviewLink":
      return [
        section(
          "Replace link",
          [],
          "The previous review link will stop working immediately. Send the replacement privately to the lead tenant.",
        ),
      ]
    case "recordResponse":
      return [
        section(
          "Select only disputed deductions",
          [
            ...(d?.lines ?? []).map((l) =>
              check("dispute." + l.id, l.description + " (" + sterling(l.amountPence) + ")"),
            ),
            opt("reason", "Resident’s reason for any dispute"),
            text(
              "proof",
              state.deceased
                ? "Signed response from the estate representative"
                : "Signed response reference",
            ),
          ],
          "Leaving all items unchecked records full agreement.",
        ),
      ]
    case "disputeFiled":
      return [section("Scheme adjudication", [text("caseReference", "Scheme case reference")])]
    case "adjudicate":
      return [
        section(
          "Award to landlord",
          [
            ...(d?.lines ?? [])
              .filter((l) => d?.response?.disputed.includes(l.id))
              .map((l) =>
                amount("award." + l.id, l.description + " up to " + sterling(l.amountPence)),
              ),
            text("document", "Decision reference"),
          ],
          "Enter zero where no deduction was awarded.",
        ),
      ]
    case "release":
      return [
        section(
          s.depositHeldBy === "agent" ? "Authorise settlement" : "Confirm external settlement",
          [text("reference", "Payment or scheme evidence")],
          v.release
            ? "Tenant refund " +
                sterling(v.release.refundPence) +
                ". Deductions " +
                sterling(v.release.deductionsPence) +
                ". New reserve " +
                sterling(v.release.reservePence) +
                "."
            : undefined,
        ),
      ]
    case "terminate":
      return [
        section(
          "Final checks",
          [],
          "All balances and outstanding work are checked again before recurring schedules stop. Closed tenancies are read-only.",
        ),
      ]
  }
}
