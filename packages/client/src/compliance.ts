import { useMutation, useQuery } from "@tanstack/react-query"
import { Schema } from "effect"
import { FILE_LIMIT, FileUpload, Inspection, type PortalAction } from "@proply/contracts/compliance"
import type { RpcRunners } from "./rpc"

export const formText = (form: FormData, key: string) => String(form.get(key) ?? "").trim()
export function formNumber(form: FormData, key: string) {
  const value = formText(form, key)
  return value ? Number(value) : null
}

export function complianceError(error: unknown) {
  if (!error) return null
  if (typeof error === "object" && "reason" in error && typeof error.reason === "string")
    return error.reason
  if (
    error instanceof Error &&
    error.message &&
    !error.message.startsWith("{") &&
    error.message.length < 300
  )
    return error.message
  return "The request failed. Check the details and your access, then try again."
}

export async function readUpload(form: FormData) {
  const file = form.get("file")
  if (!(file instanceof File) || !file.size || file.size > FILE_LIMIT)
    throw new Error("Select a PDF, JPEG or PNG up to 30 MB.")
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1] ?? ""))
    reader.addEventListener("error", () => reject(new Error("Could not read this file.")))
    reader.readAsDataURL(file)
  })
  const upload = { name: file.name.trim(), mediaType: file.type, base64 }
  if (!Schema.is(FileUpload)(upload)) throw new Error("Check the file type and name.")
  return upload
}

export function downloadEvidence(file: FileUpload) {
  const encoded = atob(file.base64)
  const bytes = new Uint8Array(encoded.length)
  for (let i = 0; i < encoded.length; i++) bytes[i] = encoded.charCodeAt(i)
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mediaType }))
  const link = document.createElement("a")
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
  return bytes
}

export function readInspection(form: FormData) {
  const value = (key: string) => formText(form, key)
  const number = (key: string) => formNumber(form, key)
  const inspection = {
    inspectionDate: value("inspectionDate"),
    recommendedDate: value("recommendedDate") || null,
    remedialBy: value("remedialBy") || null,
    contractorId: value("contractorId") || null,
    registration: value("registration") || null,
    registrationNumber: value("registrationNumber") || null,
    engineerId: value("engineerId") || null,
    notes: value("notes"),
    defects: form.getAll("defects"),
    energy: form.has("band")
      ? {
          band: value("band"),
          currentRating: number("currentRating"),
          potentialRating: number("potentialRating"),
          certificateNumber: value("certificateNumber").replaceAll("-", ""),
          exemption: value("exemptionType")
            ? {
                ownerPartyId: value("ownerPartyId"),
                registerRef: value("registerRef"),
                exemptionType: value("exemptionType"),
                registeredOn: value("registeredOn"),
                expiresOn: value("expiresOn"),
              }
            : null,
        }
      : null,
    licence: form.has("authority")
      ? {
          authority: value("authority"),
          licenceNumber: value("licenceNumber"),
          maxOccupiers: number("maxOccupiers"),
          maxHouseholds: number("maxHouseholds"),
          conditions: value("conditions"),
        }
      : null,
  }
  if (!Schema.is(Inspection)(inspection))
    throw new Error("Check the report dates, references and required fields.")
  return inspection
}
export async function readReport(form: FormData) {
  return { kind: "upload" as const, inspection: readInspection(form), file: await readUpload(form) }
}

export function useCompliancePortal(rpc: RpcRunners, token: string) {
  const info = useQuery({
    queryKey: ["compliance-link", token],
    queryFn: () => rpc.compliancePortal((c) => c.CompliancePortal({ token })),
    enabled: Boolean(token),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const action = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (form: FormData) => {
      const decision = formText(form, "decision")
      if (decision === "download") {
        const bytes = downloadEvidence(
          await rpc.compliancePortal((c) => c.CompliancePortalFile({ token })),
        )
        const hash = await crypto.subtle.digest("SHA-256", bytes)
        const checksum = Array.from(new Uint8Array(hash), (b) =>
          b.toString(16).padStart(2, "0"),
        ).join("")
        await rpc.compliancePortal((c) => c.ComplianceConfirmDownload({ token, checksum }))
        return "download"
      }
      const submission: PortalAction =
        decision === "upload"
          ? await readReport(form)
          : {
              kind: "approval",
              approve: decision === "approve",
              evidence: formText(form, "evidence"),
            }
      await rpc.compliancePortal((c) => c.CompliancePortalSubmit({ token, action: submission }))
      return decision
    },
  })
  return {
    info: info.data ?? null,
    pending: info.isLoading || action.isPending,
    error: complianceError(info.error ?? action.error),
    submitted: action.isSuccess && action.data !== "download",
    onSubmit: action.mutate,
  }
}
