import { Schema } from "effect"
import { Attachment, attachmentLimit, DecantError } from "@proply/contracts/decants"

export const decimalPence = (value: string) => {
  const [whole, part = ""] = value.split(".")
  if (!whole || !/^\d+(\.\d{1,2})?$/.test(value))
    throw new Error("Use pounds and up to two decimal places.")
  return BigInt(whole + part.padEnd(2, "0")).toString()
}
export const pounds = (amount: bigint) =>
  "£" + (amount / 100n).toLocaleString("en-GB") + "." + (amount % 100n).toString().padStart(2, "0")
export const humanise = (value: string) =>
  value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .replace(/^./, (s) => s.toUpperCase())
export const messageFor = (error: unknown) => {
  if (error instanceof DecantError) return error.message
  if (Schema.isSchemaError(error)) return "Check the dates, references and amounts in this form."
  if (
    error instanceof Error &&
    error.message &&
    !error.message.includes("RpcClient") &&
    !error.message.includes("SchemaError")
  )
    return error.message
  return "Unable to complete the request. Check your connection and access."
}
export async function attachment(id: string, file: File) {
  if (file.size > attachmentLimit) throw new Error("Choose a file under 8 MB.")
  const contents = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1] ?? ""), {
      once: true,
    })
    reader.addEventListener("error", () => reject(new Error("Unable to read this file.")), {
      once: true,
    })
    reader.readAsDataURL(file)
  })
  const payload = { id, name: file.name, mediaType: file.type, base64: contents }
  if (!Schema.is(Attachment)(payload))
    throw new Error("Choose a PDF, JPEG or PNG with a short filename.")
  return payload
}
