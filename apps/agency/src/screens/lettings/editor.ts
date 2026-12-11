import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import type { LettingDetail, LettingRequest, Link, Resource } from "@proply/contracts/lettings"
import type { ActionFieldsProps } from "@proply/ui/components/action-fields-dialog"
import { rpc } from "../../lib/rpc"
import { VALUATION_LIST } from "../valuations/config"
import { toastSuccess } from "../valuations/errors"
import { useDebouncedValue } from "../valuations/hooks"
import { useWorkspace } from "../valuations/queries"
import { buildAction, changeDraft, creating, fieldsFor, newDraft, type Draft } from "./form"
import { errorProps, labels, manager, type Tag } from "./labels"

export const paths = {
  offer: "/lettings/offers",
  application: "/lettings/applications",
  tenancy: "/tenancies",
} as const
export function useLettingEditor() {
  const navigate = useNavigate()
  const cache = useQueryClient()
  const { data: workspace } = useWorkspace()
  const role = workspace?.me.role
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const search = useDebouncedValue(
    draft?.values.get("search") ?? "",
    VALUATION_LIST.searchDebounceMs,
  )
  const property = useDebouncedValue(
    draft?.values.get("propertySearch") ?? "",
    VALUATION_LIST.searchDebounceMs,
  )
  const people = useQuery({
    queryKey: ["lettings", "people", search],
    queryFn: () => rpc.agency((c) => c.PartySearch({ query: search })),
    enabled: Boolean(draft && search.trim()),
  })
  const marketed = useQuery({
    queryKey: ["lettings", "marketed", property],
    queryFn: () => rpc.agency((c) => c.LettingsListings({ query: property })),
    enabled: Boolean(draft && creating(draft.tag)),
  })
  const listings = marketed.data ?? []
  const matches = (people.data ?? []).map((p) => ({
    value: p.id,
    label: p.displayName + (p.email ? " (" + p.email + ")" : ""),
  }))
  const show = ({ kind, id }: Link) => {
    switch (kind) {
      case "offer":
        return void navigate({ to: "/lettings/offers/$offerId", params: { offerId: id } })
      case "application":
        return void navigate({
          to: "/lettings/applications/$applicationId",
          params: { applicationId: id },
        })
      case "tenancy":
        return void navigate({ to: "/tenancies/$tenancyId", params: { tenancyId: id } })
    }
  }
  const save = useMutation({
    mutationFn: (payload: LettingRequest) => rpc.agency((c) => c.LettingsAct(payload)),
    onSuccess: async (target) => {
      setDraft(null)
      await cache.invalidateQueries({ queryKey: ["lettings"] })
      toastSuccess("Changes saved")
      show(target)
    },
    onError: () => void cache.invalidateQueries({ queryKey: ["lettings"] }),
  })
  const open = (tag: Tag, detail?: LettingDetail) => {
    save.reset()
    setError(null)
    setDraft(newDraft(tag, manager(role), detail))
  }
  const back = (kind: Resource) => void navigate({ to: paths[kind] })
  const fields = draft ? fieldsFor(draft, listings, matches) : []
  const submit = () => {
    if (!draft || save.isPending) return
    const input = buildAction(draft, fields)
    if (!input.action) {
      setError(input.error)
      return
    }
    save.mutate({ requestId: draft.requestId, action: input.action })
  }
  const change = (name: string, value: string) => {
    if (draft && !save.isPending) {
      save.reset()
      setError(null)
      setDraft(changeDraft(draft, name, value, listings, matches))
    }
  }
  const description =
    draft?.tag === "activate"
      ? "Activation posts the opening charges and confirms the signed agreement."
      : draft?.tag === "acceptApplication"
        ? "Create the open tenancy with this household and rent."
        : draft?.tag === "checkIn"
          ? "Confirm the evidence and transfer custody of the selected keys."
          : draft?.detail?.address
  const failure =
    save.error ??
    (draft && creating(draft.tag) ? marketed.error : null) ??
    (search ? people.error : null)
  const dialog: ActionFieldsProps | null = draft
    ? {
        fields,
        values: draft.values,
        open: true,
        title: labels[draft.tag],
        description,
        submitLabel: labels[draft.tag],
        destructive: ["closeOffer", "cancel", "closeApplication", "serveRetentionNotice"].includes(
          draft.tag,
        ),
        error: error ? { title: error } : failure ? errorProps(failure) : null,
        pending: save.isPending,
        onOpenChange: (v) => {
          if (!v && !save.isPending) setDraft(null)
        },
        onChange: change,
        onSubmit: submit,
      }
    : null
  return { role, workspace, show, back, open, dialog }
}
