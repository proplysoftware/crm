import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Option, Schema } from "effect"
import { useCallback, useRef } from "react"

import {
  NotFound,
  type PackBlockKey,
  PreconditionFailed,
  TokenInactive,
  type PublicPack,
  type PublicReport,
  PublicToken,
} from "@proply/contracts/appraisal"
import type { PublicClient } from "@proply/client/rpc"

import { OWNER_QUERY } from "./owner-config"
import { rpc } from "./rpc"

type PayloadOf<Method extends keyof PublicClient> = Omit<
  Parameters<PublicClient[Method]>[0],
  "token"
>

export type QuestionnaireSubmission = PayloadOf<"PublicPackSubmitQuestionnaire">
export type RebookRequest = PayloadOf<"PublicPackRequestRebook">
export type ReportResponse = PayloadOf<"PublicReportRespond">

export type OwnerFailure =
  | {
      readonly state: "inactive"
      readonly redirectToken: string | null
      readonly branchPhone: string | null
      readonly branchEmail: string | null
    }
  | { readonly state: "not_found" }
  | { readonly state: "precondition"; readonly message: string }
  | { readonly state: "unavailable" }

export function decodeToken(raw: string): PublicToken | null {
  return Option.getOrNull(Schema.decodeOption(PublicToken)(raw))
}

export function describeFailure(error: Error): OwnerFailure {
  if (error instanceof TokenInactive) {
    return {
      state: "inactive",
      redirectToken: error.redirectToken,
      branchPhone: error.branchPhone,
      branchEmail: error.branchEmail,
    }
  }
  if (error instanceof NotFound) return { state: "not_found" }
  if (error instanceof PreconditionFailed) return { state: "precondition", message: error.message }
  return { state: "unavailable" }
}

function isFinalError(error: Error): boolean {
  return (
    error instanceof TokenInactive ||
    error instanceof NotFound ||
    error instanceof PreconditionFailed
  )
}

function retryUnlessFinal(failureCount: number, error: Error): boolean {
  return !isFinalError(error) && failureCount < OWNER_QUERY.retryLimit
}

const ownerKeys = {
  pack: (token: PublicToken) => ["owner", "pack", token] as const,
  report: (token: PublicToken) => ["owner", "report", token] as const,
}

export function usePublicPack(token: PublicToken) {
  return useQuery({
    queryKey: ownerKeys.pack(token),
    queryFn: () => rpc.publicApi((client) => client.PublicPackGet({ token })),
    retry: retryUnlessFinal,
  })
}

export function usePublicReport(token: PublicToken) {
  return useQuery({
    queryKey: ownerKeys.report(token),
    queryFn: () => rpc.publicApi((client) => client.PublicReportGet({ token })),
    retry: retryUnlessFinal,
  })
}

export function useTrackPackSection(token: PublicToken): (section: PackBlockKey) => void {
  const seen = useRef(new Set<PackBlockKey>())
  const { mutate } = useMutation({
    mutationFn: (section: PackBlockKey) =>
      rpc.publicApi((client) => client.PublicPackTrackSection({ token, section })),
  })
  return useCallback(
    (section: PackBlockKey) => {
      if (seen.current.has(section)) return
      seen.current.add(section)
      mutate(section)
    },
    [mutate],
  )
}

export function useSubmitQuestionnaire(token: PublicToken) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (submission: QuestionnaireSubmission) =>
      rpc.publicApi((client) => client.PublicPackSubmitQuestionnaire({ token, ...submission })),
    onSuccess: (pack: PublicPack) => {
      queryClient.setQueryData(ownerKeys.pack(token), pack)
    },
  })
}

export function useRequestRebook(token: PublicToken) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (request: RebookRequest) =>
      rpc.publicApi((client) => client.PublicPackRequestRebook({ token, ...request })),
    onSuccess: () => {
      queryClient.setQueryData(ownerKeys.pack(token), (current: PublicPack | undefined) =>
        current === undefined ? current : { ...current, rebookRequested: true },
      )
    },
  })
}

export function useRespondToReport(token: PublicToken) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (response: ReportResponse) =>
      rpc.publicApi((client) => client.PublicReportRespond({ token, ...response })),
    onSuccess: (report: PublicReport) => {
      queryClient.setQueryData(ownerKeys.report(token), report)
    },
  })
}
