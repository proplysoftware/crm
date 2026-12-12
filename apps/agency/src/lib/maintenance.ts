import { makeMaintenanceClient } from "@proply/client/maintenance"
import type { LinkRequest, RenewalRequest } from "@proply/contracts/maintenance"
import { savePdf } from "@proply/ui/lib/pdf"
import { accounts } from "../screens/accounting-desk"
import { apiOrigin } from "./rpc"

export const repairs = makeMaintenanceClient(apiOrigin)
const resident = import.meta.env.VITE_RESIDENT_URL ?? "http://localhost:3002"
const contractor = import.meta.env.VITE_CONTRACTOR_URL ?? "http://localhost:3001"

export function useMaintenance(
  branchId: string | null,
  issueId: string | null,
  cursor: string | null,
) {
  const { query, command, link, document, renewal, renewalDocument } = repairs.useDesk({
    branchId,
    issueId,
    cursor,
  })
  const share = async (input: LinkRequest) => {
    const result = await link(input)
    return new URL(
      result.path,
      input.kind === "jobs" || input.kind === "quote" ? contractor : resident,
    ).href
  }
  const requestRenewal = async (input: RenewalRequest) =>
    new URL((await renewal(input)).path, contractor).href
  const signedFile = async (envelopeId: string) => {
    const file = await accounts((c) =>
      c.EnvelopeFile({ branchId: query.data?.branchId ?? "", envelopeId, kind: "signed" }),
    )
    savePdf(file)
  }
  const office = query.data
    ? {
        desk: query.data,
        command,
        link: share,
        renewal: requestRenewal,
        renewalDocument,
        signedFile,
      }
    : null
  return { query, office, document }
}
