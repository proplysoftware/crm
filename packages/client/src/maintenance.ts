import { Context, Effect, Layer, ManagedRuntime, Schema } from "effect"
import { RpcClient } from "effect/rpc"
import type { RpcClientError } from "effect/rpc/RpcClientError"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import {
  MaintenanceRpcs,
  RepairAccountRpcs,
  RepairLinkRpcs,
  RenewalSubmission,
  type RenewalRequest,
  PortalRequest,
  StaffRequest,
  type DeskQuery,
  type LinkRequest,
  type StaffCommand,
  type PortalCommand,
} from "@proply/contracts/maintenance"
import { rpcProtocol } from "./rpc"

class Staff extends Context.Service<
  Staff,
  RpcClient.FromGroup<typeof MaintenanceRpcs, RpcClientError>
>()("RepairDesk") {}
class Shared extends Context.Service<
  Shared,
  RpcClient.FromGroup<typeof RepairLinkRpcs, RpcClientError>
>()("RepairLink") {}
class Account extends Context.Service<
  Account,
  RpcClient.FromGroup<typeof RepairAccountRpcs, RpcClientError>
>()("RepairAccount") {}
type Access = { token: string } | { grantId: string }
const refreshMs = 30_000
const repairKey = ["repair"]
const accountKey = ["repair", "account"]
const check = <A>(schema: Schema.Decoder<A>, input: A) => {
  if (!Schema.is(schema)(input))
    throw new Error("Check the details, dates and amounts before submitting.")
  return input
}

export function makeMaintenanceClient(origin: string) {
  const staff = ManagedRuntime.make(
    Layer.effect(Staff, RpcClient.make(MaintenanceRpcs)).pipe(
      Layer.provide(rpcProtocol(origin + "/rpc/maintenance")),
    ),
  )
  const shared = ManagedRuntime.make(
    Layer.effect(Shared, RpcClient.make(RepairLinkRpcs)).pipe(
      Layer.provide(rpcProtocol(origin + "/rpc/repair-link")),
    ),
  )
  const account = ManagedRuntime.make(
    Layer.effect(Account, RpcClient.make(RepairAccountRpcs)).pipe(
      Layer.provide(rpcProtocol(origin + "/rpc/my-repairs")),
    ),
  )
  const desk = (input: typeof DeskQuery.Type) =>
    staff.runPromise(Effect.flatMap(Staff, (c) => c.RepairDesk(input)))
  const send = (input: StaffRequest) =>
    staff.runPromise(Effect.flatMap(Staff, (c) => c.RepairCommand(check(StaffRequest, input))))
  const link = (input: LinkRequest) =>
    staff.runPromise(Effect.flatMap(Staff, (c) => c.RepairLink(input)))
  const read = (a: Access) =>
    "token" in a
      ? shared.runPromise(Effect.flatMap(Shared, (c) => c.OpenRepair(a)))
      : account.runPromise(Effect.flatMap(Account, (c) => c.MyRepair(a)))
  const update = (a: Access, input: PortalRequest) => {
    const req = check(PortalRequest, input)
    return "token" in a
      ? shared.runPromise(Effect.flatMap(Shared, (c) => c.UpdateRepair({ ...a, ...req })))
      : account.runPromise(Effect.flatMap(Account, (c) => c.UpdateMyRepair({ ...a, ...req })))
  }
  const auth = async (
    path: string,
    body: { email: string; password: string; name?: string } | null,
  ) => {
    const result = await fetch(origin + "/api/auth/" + path, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    })
    if (!result.ok) throw new Error("Could not update your session. Check your email and password.")
  }
  function useDesk(input: typeof DeskQuery.Type) {
    const client = useQueryClient()
    const query = useQuery({
      queryKey: [...repairKey, "desk", input],
      queryFn: () => desk(input),
      retry: false,
      gcTime: 0,
    })
    const refresh = () => client.invalidateQueries({ queryKey: repairKey })
    const write = useMutation({ mutationFn: send, onSuccess: refresh, gcTime: 0 })
    const share = useMutation({ mutationFn: link, onSuccess: refresh, gcTime: 0 })
    return {
      query,
      command: (command: StaffCommand, key: string) =>
        write.mutateAsync({ branchId: query.data?.branchId ?? "", key, command }),
      link: share.mutateAsync,
      renewal: async (request: RenewalRequest) => {
        const result = await staff.runPromise(Effect.flatMap(Staff, (c) => c.RenewalLink(request)))
        await refresh()
        return result
      },
      renewalDocument: (id: string) =>
        staff.runPromise(
          Effect.flatMap(Staff, (c) =>
            c.RenewalDocument({ id, branchId: query.data?.branchId ?? "" }),
          ),
        ),
      document: (documentId: string) =>
        staff.runPromise(
          Effect.flatMap(Staff, (c) =>
            c.RepairDocument({ issueId: input.issueId ?? "", documentId }),
          ),
        ),
    }
  }
  function useAccess() {
    const client = useQueryClient()
    const links = useQuery({
      queryKey: accountKey,
      queryFn: () => account.runPromise(Effect.flatMap(Account, (c) => c.MyRepairLinks({}))),
      gcTime: 0,
      retry: false,
      refetchOnWindowFocus: true,
    })
    const refresh = () => client.invalidateQueries({ queryKey: accountKey })
    return {
      links,
      login: async (email: string, password: string, name?: string) => {
        await auth(name ? "sign-up/email" : "sign-in/email", {
          email,
          password,
          ...(name ? { name } : {}),
        })
        await refresh()
      },
      logout: async () => {
        await auth("sign-out", null)
        client.removeQueries({ queryKey: repairKey })
        await links.refetch()
      },
      save: async (token: string) => {
        await account.runPromise(Effect.flatMap(Account, (c) => c.SaveRepairLink({ token })))
        await refresh()
      },
    }
  }
  function usePortal(access: Access | null) {
    const client = useQueryClient()
    const [key] = useState(() => crypto.randomUUID())
    const [completed, setCompleted] = useState<string | null>(null)
    const identity = access && "grantId" in access ? access.grantId : key
    const done = !!access && completed === identity
    const queryKey = [
      ...repairKey,
      "view",
      key,
      access && "grantId" in access ? access.grantId : null,
    ]
    const query = useQuery({
      queryKey,
      queryFn: () => (access ? read(access) : null),
      enabled: !!access && !done,
      refetchInterval: refreshMs,
      refetchOnWindowFocus: true,
      retry: false,
      gcTime: 0,
    })
    const mutation = useMutation({
      mutationFn: (input: PortalRequest) => {
        if (!access) throw new Error("Open a private repair link.")
        return update(access, input)
      },
      gcTime: 0,
      onSuccess: async (_, input) => {
        const action = input.command["_tag"] === "change" ? input.command.action["_tag"] : null
        if (
          action &&
          ["authority", "decide", "submitQuote", "quoteInstead", "handBack"].includes(action)
        ) {
          setCompleted(identity)
          await client.cancelQueries({ queryKey })
        } else await client.invalidateQueries({ queryKey })
        await client.invalidateQueries({ queryKey: accountKey })
      },
    })
    return {
      query,
      done,
      command: (command: PortalCommand, requestKey: string) =>
        mutation.mutateAsync({ command, key: requestKey }),
      document: (documentId: string) => {
        if (!access) throw new Error("Open a repair first.")
        return "token" in access
          ? shared.runPromise(
              Effect.flatMap(Shared, (c) => c.LinkDocument({ ...access, documentId })),
            )
          : account.runPromise(
              Effect.flatMap(Account, (c) => c.MyRepairDocument({ ...access, documentId })),
            )
      },
    }
  }
  function useRepairAccess(token?: string) {
    const [selected, onSelect] = useState<string | null>(null)
    const access = useAccess()
    const portal = usePortal(token ? { token } : selected ? { grantId: selected } : null)
    return { selected, onSelect, access, portal }
  }

  function useRenewal(token: string) {
    const [key] = useState(() => crypto.randomUUID())
    const [done, setDone] = useState(false)
    const query = useQuery({
      queryKey: [...repairKey, "renewal", key],
      queryFn: () => shared.runPromise(Effect.flatMap(Shared, (c) => c.OpenRenewal({ token }))),
      gcTime: 0,
      enabled: !done,
      retry: false,
    })
    const upload = useMutation({
      mutationFn: (submission: RenewalSubmission) =>
        shared.runPromise(
          Effect.flatMap(Shared, (c) =>
            c.SubmitRenewal({
              token,
              submission: check(RenewalSubmission, submission),
            }),
          ),
        ),
      gcTime: 0,
      onSuccess: () => setDone(true),
    })
    return { query, done, submit: upload.mutateAsync }
  }
  return { desk, send, useDesk, useRepairAccess, useRenewal }
}
