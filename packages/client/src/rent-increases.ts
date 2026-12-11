import { Schema } from "effect"
import { Decision, RentReviewError, type ReviewFile } from "@proply/contracts/rent-increases"

export class ReviewInputError extends Error {}
export function reviewError(error: unknown) {
  if (error instanceof RentReviewError) {
    const date = error.earliestValidEffectiveDate
    return date ? error.message + " Earliest date " + date + "." : error.message
  }
  if (error instanceof ReviewInputError) return error.message
  return "We could not complete this request. Check your access and try again."
}
export const readText = (data: FormData, key: string) => String(data.get(key) ?? "").trim()
export const readPence = (data: FormData, key: string) => {
  const value = readText(data, key)
  if (!/^\d{1,17}(?:\.\d{1,2})?$/.test(value))
    throw new ReviewInputError("Enter pounds with up to two decimal places.")
  const [whole, fraction = ""] = value.split(".")
  return BigInt(whole + fraction.padEnd(2, "0"))
}
export const decimal = (value: bigint) => {
  const digits = (value < 0n ? -value : value).toString().padStart(3, "0")
  return (value < 0n ? "-" : "") + digits.slice(0, -2) + "." + digits.slice(-2)
}
export const sterling = (value: bigint) =>
  (value < 0n ? "−£" : "£") + decimal(value < 0n ? -value : value).replace(/\B(?=(\d{3})+\.)/g, ",")
export const readable = (value: string) =>
  value
    .replaceAll("_", " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/^./, (letter) => letter.toUpperCase())
export const readDecision = (data: FormData, decision: Decision["decision"]): Decision => {
  if (decision === "approve") return { decision }
  const reason = readText(data, "reason")
  const result =
    decision === "revise"
      ? {
          decision,
          reason,
          rentPence: readPence(data, "rent"),
          effectiveDate: readText(data, "effectiveDate"),
        }
      : { decision, reason, deferUntil: readText(data, "deferUntil") || null }
  if (!Schema.is(Schema.toType(Decision))(result))
    throw new ReviewInputError("Check the decision, dates and reason.")
  return result
}
export function downloadReviewFile(file: ReviewFile) {
  const bytes = Uint8Array.from(atob(file.base64), (v) => v.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }))
  const link = document.createElement("a")
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
