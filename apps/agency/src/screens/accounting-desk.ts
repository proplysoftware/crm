import { useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Schema } from "effect"
import { accountingClient } from "@proply/client/accounting"
import { AccountingError } from "@proply/contracts/accounting"
import { apiOrigin } from "../lib/rpc"
import { useWorkspace } from "./valuations/queries"

export const accounts = accountingClient(apiOrigin)
export const title = (s: string) => s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase())
export const options = <T extends string>(items: readonly T[]) =>
  items.map((value) => ({ value, label: title(value) }))
export function field(data: FormData, key: string) {
  const value = data.get(key)
  return typeof value === "string" ? value.trim() : ""
}
export const decimal = (n: bigint) =>
  (n < 0n ? "-" : "") +
  (n < 0n ? -n : n) / 100n +
  "." +
  String(n < 0n ? -n % 100n : n % 100n).padStart(2, "0")
export const money = (n: bigint) =>
  (n < 0n ? "−" : "") +
  "£" +
  ((n < 0n ? -n : n) / 100n).toLocaleString("en-GB") +
  "." +
  decimal(n).slice(-2)
export function pence(value: string) {
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(value))
    throw new Error("Enter a value with up to two decimal places.")
  const [whole, fraction = ""] = value.replace("-", "").split(".")
  return BigInt(whole + fraction.padEnd(2, "0")) * (value.startsWith("-") ? -1n : 1n)
}
export function validate<A>(schema: Schema.Decoder<A>, input: unknown): A {
  if (!Schema.is(Schema.toType(schema))(input))
    throw new Error("Check required fields, amounts and dates.")
  return input
}
export const errorText = (error: unknown) =>
  error instanceof AccountingError
    ? error.message
    : error instanceof Error
      ? error.message
      : "Could not load this branch."
export function useDesk<A>(
  area: "ledger" | "document" | "complaint",
  initial: string | undefined,
  read: (branchId: string) => Promise<A>,
) {
  const workspace = useWorkspace()
  const user = workspace.data?.me
  const branches =
    workspace.data?.branches
      .filter((b) => user?.branchIds.includes(b.id))
      .map((b) => ({ value: String(b.id), label: b.name })) ?? []
  const storageKey = "proply." + area + ".branch"
  const [choice, choose] = useState<string | null>(() => sessionStorage.getItem(storageKey))
  const branchId =
    branches.find((b) => b.value === choice)?.value ??
    branches.find((b) => b.value === initial)?.value ??
    branches[0]?.value ??
    ""
  const select = (value: string | null) => {
    if (value) {
      sessionStorage.setItem(storageKey, value)
      choose(value)
    }
  }
  const client = useQueryClient()
  const view = useQuery({
    queryKey: [area, workspace.data?.organisationId, user?.userId, branchId],
    queryFn: () => read(branchId),
    enabled: !!branchId,
    retry: false,
  })
  const mutation = useMutation({
    mutationFn: (fn: () => Promise<{ readonly id: string }>) => fn(),
    retry: false,
    onSuccess: () => client.invalidateQueries({ queryKey: [area] }),
  })
  const error = workspace.error ?? view.error
  return {
    view: view.data,
    branchId,
    select,
    branches,
    user,
    staff: workspace.data?.staff ?? [],
    save: mutation.mutateAsync,
    loading: !branchId || view.isPending,
    status: error
      ? errorText(error)
      : !branchId && workspace.data
        ? "No accessible branch."
        : view.isPending
          ? "Loading…"
          : "",
  }
}
