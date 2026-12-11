import type { InstructionId, ValuationId } from "@proply/contracts/appraisal"
import { queryOptions, useQueryClient } from "@tanstack/react-query"

import { rpc } from "../../lib/rpc"
import { QUERY_TIMING } from "./shared/config"

export const instructionListQuery = queryOptions({
  queryKey: ["instruction", "list"],
  queryFn: () => rpc.agency((client) => client.InstructionList({})),
})

export function instructionQuery(instructionId: InstructionId) {
  return queryOptions({
    queryKey: ["instruction", instructionId],
    queryFn: () => rpc.agency((client) => client.InstructionGet({ instructionId })),
  })
}

export function gatesQuery(instructionId: InstructionId) {
  return queryOptions({
    queryKey: ["instruction", instructionId, "gates"],
    queryFn: () => rpc.agency((client) => client.InstructionEvaluateGates({ instructionId })),
  })
}

export function verificationsQuery(instructionId: InstructionId) {
  return queryOptions({
    queryKey: ["verification", instructionId],
    queryFn: () => rpc.agency((client) => client.VerificationList({ instructionId })),
  })
}

export function listingQuery(instructionId: InstructionId) {
  return queryOptions({
    queryKey: ["listing", instructionId],
    queryFn: () => rpc.agency((client) => client.ListingGet({ instructionId })),
  })
}

export function linkedValuationQuery(valuationId: ValuationId | null) {
  return queryOptions({
    queryKey: ["valuation", valuationId ?? "none"],
    queryFn: () =>
      valuationId
        ? rpc.agency((client) => client.ValuationGet({ valuationId }))
        : Promise.resolve(null),
  })
}

export const capabilitiesQuery = queryOptions({
  queryKey: ["capabilities"],
  queryFn: () => rpc.agency((client) => client.SettingsCapabilities({})),
  staleTime: QUERY_TIMING.settingsStaleMs,
})

export function useRefreshInstruction(instructionId: InstructionId): () => Promise<void> {
  const queryClient = useQueryClient()
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["instruction"] }),
      queryClient.invalidateQueries({ queryKey: ["verification", instructionId] }),
      queryClient.invalidateQueries({ queryKey: ["listing", instructionId] }),
    ])
  }
}
