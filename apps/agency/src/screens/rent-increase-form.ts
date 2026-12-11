import { Schema } from "effect"
import { readDecision, readPence, readText, ReviewInputError } from "@proply/client/rent-increases"
import {
  RENT_LIMITS,
  RentReviewSetup,
  ReviewAction,
  type Decision,
  type Method,
  type RentCandidate,
  type ReviewDetail,
} from "@proply/contracts/rent-increases"

export const actionLabels: Record<ReviewAction["type"], string> = {
  proposal: "Save proposal",
  "request-approval": "Request landlord approval",
  "landlord-decision": "Record written landlord decision",
  reopen: "Reopen draft",
  sign: "Sign Form 4A",
  serve: "Record service",
  "tenant-accept": "Record written tenant acceptance",
  "negotiate-lower": "Record lower rent",
  "tribunal-referral": "Record tribunal referral",
  "tribunal-determination": "Record tribunal decision",
  "tribunal-withdraw": "Record tribunal withdrawal",
  apply: "Apply rent now",
  withdraw: "Withdraw proposal",
  invalidate: "Invalidate notice",
  "clone-reserve": "Create replacement draft",
  "remediate-invalid-applied": "Reverse invalid increase",
}
export const chargeFields = [
  "councilTax",
  "water",
  "fuel",
  "communications",
  "fixedServices",
] as const
const charges = (data: FormData) =>
  Object.fromEntries(chargeFields.map((key) => [key, readPence(data, key)]))
export const methodLabels: Record<Method, string> = {
  hand_delivery: "Hand delivery",
  first_class_post: "First-class post",
  recorded_plus_first_class: "Recorded delivery and first-class post",
  email_consented: "Email with consent",
}
export function settingsInput(
  data: FormData,
  tenancy: RentCandidate,
  paymentMethod: string | null,
) {
  const text = (name: string) => readText(data, name)
  const address = (key: string) => ({
    line1: text(key + "Address"),
    line2: text(key + "Address2") || null,
    town: text(key + "Town"),
    county: null,
    postcode: text(key + "Postcode").toUpperCase(),
  })
  const input = {
    tenancyId: tenancy.tenancyId,
    idempotencyKey: crypto.randomUUID(),
    jurisdiction: "england",
    statutoryRegime: "england_rra_2025",
    agentName: text("agentName"),
    agentAddress: address("agent"),
    landlordAddress: address("landlord"),
    agentEmail: text("agentEmail"),
    agentPhone: text("agentPhone"),
    periodAnchor: text("periodAnchor"),
    firstIncrease: text("firstIncrease") || null,
    charges: charges(data),
    allowedServiceMethods: data.getAll("methods"),
    emailConsents: data.getAll("consents"),
    doNotEmail: data.getAll("noEmail"),
    paymentMethod,
    vatBps: data.has("vat") ? 2000 : 0,
    nrlWithholding: data.has("nrl"),
    reviewFeePence: readPence(data, "fee"),
    authorityReference: text("authority"),
    ...(tenancy.room ? { roomLabel: text("roomLabel") } : {}),
  }
  if (!input.allowedServiceMethods.length)
    throw new ReviewInputError("Select an authorised delivery method.")
  if (!Schema.is(Schema.toType(RentReviewSetup))(input))
    throw new ReviewInputError("Check the addresses, postcodes, payment method and agency details.")
  return input
}
async function evidence(data: FormData) {
  const file = data.get("evidence")
  if (!(file instanceof File) || file.size === 0 || file.size > RENT_LIMITS.evidenceBytes)
    throw new ReviewInputError("Attach one PDF up to 4 MiB.")
  const reader = new FileReader()
  return new Promise<string>((resolve, reject) => {
    reader.addEventListener("error", () =>
      reject(new ReviewInputError("Unable to read the evidence.")),
    )
    reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1] ?? ""))
    reader.readAsDataURL(file)
  })
}
export function when(value: string) {
  const date = value ? new Date(value) : new Date()
  if (!Number.isFinite(date.getTime())) throw new ReviewInputError("Check the dispatch time.")
  return date.toISOString()
}
export const needsEvidence = (type: ReviewAction["type"]) =>
  [
    "landlord-decision",
    "serve",
    "tenant-accept",
    "negotiate-lower",
    "tribunal-referral",
    "tribunal-determination",
    "tribunal-withdraw",
    "withdraw",
    "remediate-invalid-applied",
  ].includes(type)

export interface Editor {
  type: ReviewAction["type"]
  method: Method | null
  decision: Decision["decision"] | null
  party: string | null
  defect: string | null
}
export async function commandInput(data: FormData, r: ReviewDetail, editor: Editor) {
  const { type, method, decision, party, defect } = editor
  const text = (key: string) => readText(data, key)
  const effectiveDate = text("effectiveDate")
  const reason = text("reason")
  const input = async () => {
    switch (type) {
      case "proposal":
        return {
          type,
          proposal: {
            proposedRentPence: readPence(data, "rent"),
            effectiveDate,
            method,
            plannedDispatchAt: when(text("planned")),
            mechanism: "section_13_form_4a",
            comparables: [...data.keys()]
              .filter((key) => /^address[0-9]+$/.test(key))
              .flatMap((_, i) =>
                text("address" + i)
                  ? [
                      {
                        address: text("address" + i),
                        source: text("source" + i),
                        observedOn: text("observedOn" + i),
                        rentPence: readPence(data, "rent" + i),
                      },
                    ]
                  : [],
              ),
            charges: charges(data),
            notes: text("notes"),
            instructionReference: text("instruction") || null,
          },
        }
      case "landlord-decision":
        if (!decision) throw new ReviewInputError("Choose the landlord's decision.")
        return { type, decision: readDecision(data, decision), evidence: await evidence(data) }
      case "sign":
        return { type, signature: text("signature") }
      case "serve":
        return {
          type,
          dispatchedAt: when(text("dispatchedAt")),
          witness: text("witness"),
          formHash: r.state.formHash,
          proof: r.source.tenants.map((t) => ({
            partyId: t.id,
            receipt: text("receipt" + t.id),
            tracking: text("tracking" + t.id) || null,
          })),
          evidence: await evidence(data),
        }
      case "tenant-accept":
        return { type, evidence: await evidence(data) }
      case "negotiate-lower":
        return {
          type,
          effectiveDate,
          rentPence: readPence(data, "rent"),
          withdrawalReference: text("withdrawal") || null,
          evidence: await evidence(data),
        }
      case "tribunal-referral":
        return {
          type,
          referral: {
            reference: text("reference"),
            partyId: party,
            submittedDate: text("submitted"),
            lateAcceptanceReference: text("late") || null,
          },
          evidence: await evidence(data),
        }
      case "tribunal-determination":
        return {
          type,
          determination: {
            determinationDate: text("determination"),
            marketRentPence: readPence(data, "market"),
            orderedRentPence: readPence(data, "ordered"),
            effectiveDate,
            hardship: data.has("hardship"),
          },
          evidence: await evidence(data),
        }
      case "tribunal-withdraw":
        return { type, withdrawalDate: text("withdrawalDate"), evidence: await evidence(data) }
      case "withdraw":
        return { type, reason, evidence: await evidence(data) }
      case "invalidate":
        return { type, defect, reason }
      case "remediate-invalid-applied":
        return { type, defect, reason, evidence: await evidence(data) }
      case "clone-reserve":
        return { type, method, plannedDispatchAt: when(text("planned")) }
      default:
        return { type }
    }
  }
  const result = await input()
  if (!Schema.is(Schema.toType(ReviewAction))(result))
    throw new ReviewInputError("Check the required fields, dates and supporting PDF.")
  return result
}
