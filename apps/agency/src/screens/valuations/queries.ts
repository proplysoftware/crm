import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import type { Effect } from "effect"

import type { AgencyClient } from "@proply/client/rpc"
import type {
  LegKind,
  Valuation,
  ValuationId,
  ValuationListFilter,
  ValuationSummary,
} from "@proply/contracts/appraisal"

import { rpc } from "../../lib/rpc"
import { VALUATION_LIST } from "./config"
import { isConflict, toastError, toastSuccess } from "./errors"

export type ListFilter = Omit<ValuationListFilter, "cursor" | "maxResults">

export const valuationKeys = {
  list: (filter: ListFilter) => ["valuations", filter] as const,
  lists: ["valuations"] as const,
  detail: (id: ValuationId) => ["valuation", id] as const,
  prep: (id: ValuationId) => ["valuation", id, "prep"] as const,
  visit: (id: ValuationId) => ["valuation", id, "visit"] as const,
  pack: (id: ValuationId) => ["valuation", id, "pack"] as const,
  rebookRequests: (id: ValuationId) => ["valuation", id, "rebook-requests"] as const,
  reports: (id: ValuationId) => ["valuation", id, "reports"] as const,
  comparables: (id: ValuationId) => ["valuation", id, "comparables"] as const,
  suggestions: (id: ValuationId, leg: LegKind) => ["valuation", id, "suggestions", leg] as const,
}

const workspaceKey = ["workspace"] as const

const FIRST_PAGE: string | null = null

export function useWorkspace() {
  return useQuery({
    queryKey: workspaceKey,
    queryFn: () => rpc.agency((client) => client.WorkspaceGet({})),
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useValuationList(filter: ListFilter) {
  return useInfiniteQuery({
    queryKey: valuationKeys.list(filter),
    initialPageParam: FIRST_PAGE,
    queryFn: ({ pageParam }) =>
      rpc.agency((client) =>
        client.ValuationList({
          ...filter,
          maxResults: VALUATION_LIST.pageSize,
          ...(pageParam === null ? {} : { cursor: pageParam }),
        }),
      ),
    getNextPageParam: (page) => page.nextCursor,
  })
}

export function flattenPages(
  data: InfiniteData<{ items: ReadonlyArray<ValuationSummary> }> | undefined,
) {
  return data ? data.pages.flatMap((page) => page.items) : []
}

export function useValuation(valuationId: ValuationId) {
  return useQuery({
    queryKey: valuationKeys.detail(valuationId),
    queryFn: () => rpc.agency((client) => client.ValuationGet({ valuationId })),
  })
}

export function usePrep(valuationId: ValuationId) {
  return useQuery({
    queryKey: valuationKeys.prep(valuationId),
    queryFn: () => rpc.agency((client) => client.ValuationGetPrep({ valuationId })),
  })
}

export function useVisit(valuationId: ValuationId) {
  return useQuery({
    queryKey: valuationKeys.visit(valuationId),
    queryFn: () => rpc.agency((client) => client.ValuationGetVisit({ valuationId })),
  })
}

export function usePack(valuationId: ValuationId) {
  return useQuery({
    queryKey: valuationKeys.pack(valuationId),
    queryFn: () => rpc.agency((client) => client.PackGet({ valuationId })),
  })
}

export function useRebookRequests(valuationId: ValuationId) {
  return useQuery({
    queryKey: valuationKeys.rebookRequests(valuationId),
    queryFn: () => rpc.agency((client) => client.QueueList({ queue: "rebook" })),
    select: (items) => items.filter((item) => item.task.valuationId === valuationId),
  })
}

export function useReports(valuationId: ValuationId) {
  return useQuery({
    queryKey: valuationKeys.reports(valuationId),
    queryFn: () => rpc.agency((client) => client.ReportListVersions({ valuationId })),
  })
}

export function useComparables(valuationId: ValuationId) {
  return useQuery({
    queryKey: valuationKeys.comparables(valuationId),
    queryFn: () => rpc.agency((client) => client.ValuationListComparables({ valuationId })),
  })
}

export function useSuggestions(valuationId: ValuationId, leg: LegKind) {
  return useQuery({
    queryKey: valuationKeys.suggestions(valuationId, leg),
    queryFn: () => rpc.agency((client) => client.ValuationSuggestComparables({ valuationId, leg })),
  })
}

export interface ValuationActionOptions<Input> {
  valuationId: ValuationId
  run: (client: AgencyClient, input: Input) => Effect.Effect<Valuation, unknown>
  successTitle: string
  onSuccess?: (valuation: Valuation) => void
}

export function useValuationAction<Input>({
  valuationId,
  run,
  successTitle,
  onSuccess,
}: ValuationActionOptions<Input>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: Input) => rpc.agency((client) => run(client, input)),
    onSuccess: (valuation) => {
      queryClient.setQueryData(valuationKeys.detail(valuationId), valuation)
      void queryClient.invalidateQueries({ queryKey: valuationKeys.detail(valuationId) })
      void queryClient.invalidateQueries({ queryKey: valuationKeys.lists })
      toastSuccess(successTitle)
      onSuccess?.(valuation)
    },
    onError: (error) => {
      if (isConflict(error) && error.code === "VALUATION_VERSION_CONFLICT") {
        void queryClient.invalidateQueries({ queryKey: valuationKeys.detail(valuationId) })
      }
      toastError(error)
    },
  })
}

export function useInvalidateValuation(valuationId: ValuationId) {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: valuationKeys.detail(valuationId) })
    void queryClient.invalidateQueries({ queryKey: valuationKeys.lists })
  }
}
