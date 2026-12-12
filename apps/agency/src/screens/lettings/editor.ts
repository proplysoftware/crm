import { Option, Schema } from "effect"
import { ContactInput } from "@proply/contracts/lettings"
import { limits } from "@proply/contracts/accounting"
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
  const [reading, setReading] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [contact, setContact] = useState<Map<string, string> | null>(null)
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
    if (!draft || save.isPending || reading) return
    const input = buildAction(draft, fields)
    if (!input.action) {
      setError(input.error)
      return
    }
    save.mutate({ requestId: draft.requestId, action: input.action })
  }
  const add = useMutation({
    mutationFn: (input: ContactInput) => rpc.agency((c) => c.LettingsAddContact(input)),
    onSuccess: (party) => {
      setContact(null)
      if (!draft) return
      const newParty = { label: party.displayName, value: party.id }
      const blank = draft.rows.find((i) => !draft.values.get("member" + i))
      const field =
        draft.tag === "createOffer"
          ? "applicantPartyId"
          : draft.tag === "recordFunds"
            ? "payerPartyId"
            : blank === undefined
              ? "search"
              : "member" + blank
      const next = changeDraft(
        draft,
        field,
        field === "search" ? party.displayName : party.id,
        listings,
        [newParty],
      )
      setDraft({ ...next, parties: [...draft.parties, newParty] })
      void cache.invalidateQueries({ queryKey: ["lettings", "people"] })
      toastSuccess("Contact created")
    },
  })
  const saveContact = () => {
    if (!draft || !contact || add.isPending) return
    const parsed = Schema.decodeUnknownOption(ContactInput)({
      requestId: contact.get("requestId"),
      listingId: draft.listing?.id ?? draft.detail?.listingId,
      ...(draft.tag === "recordFunds" ? { activeTenancyId: draft.detail?.tenancy?.id } : {}),
      kind: contact.get("kind"),
      displayName: contact.get("displayName")?.trim(),
      email: contact.get("email")?.trim() || null,
      phone: contact.get("phone")?.trim() || null,
    })
    if (Option.isNone(parsed)) {
      setError("Enter a name and check the contact details.")
      return
    }
    add.mutate(parsed.value)
  }
  const change = (name: string, value: string) => {
    if (name === "addContact") {
      add.reset()
      setContact(
        new Map([
          ["kind", "person"],
          ["requestId", crypto.randomUUID()],
        ]),
      )
      setError(null)
      return
    }
    if (draft && !save.isPending) {
      save.reset()
      setError(null)
      setDraft(changeDraft(draft, name, value, listings, matches))
    }
  }
  const selectFile = (name: string, file: File | null) => {
    change(name, "")
    if (!file) return
    if (file.type !== "application/pdf" || Math.ceil(file.size / 3) * 4 > limits.pdf) {
      setError("Select a PDF up to " + Math.floor((limits.pdf * 3) / 4 / 1024 / 1024) + " MB.")
      return
    }
    setReading(true)
    const reader = new FileReader()
    reader.addEventListener("load", () => {
      if (typeof reader.result === "string") change(name, reader.result.split(",")[1] ?? "")
    })
    reader.addEventListener("error", () => setError("The PDF could not be read."))
    reader.addEventListener("loadend", () => setReading(false))
    reader.readAsDataURL(file)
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
  const dialog: ActionFieldsProps | null = contact
    ? {
        fields: [
          {
            name: "kind",
            type: "select",
            label: "Type",
            options: [
              { value: "person", label: "Person" },
              { value: "company", label: "Company" },
            ],
          },
          { name: "displayName", type: "text", label: "Full name" },
          { name: "email", type: "text", label: "Email", optional: true },
          { name: "phone", type: "text", label: "Phone", optional: true },
        ],
        values: contact,
        open: true,
        title: "New contact",
        submitLabel: "Create contact",
        pending: add.isPending,
        description:
          "Enter an email or phone. Signers need an email address. The contact will be saved in People.",
        error: error ? { title: error } : add.error ? errorProps(add.error) : null,
        onOpenChange: (v) => {
          if (!v && !add.isPending) {
            setError(null)
            setContact(null)
          }
        },
        onChange: (name, value) => {
          add.reset()
          setError(null)
          setContact(new Map(contact).set(name, value).set("requestId", crypto.randomUUID()))
        },
        onSubmit: saveContact,
      }
    : draft
      ? {
          fields,
          values: draft.values,
          open: true,
          title: labels[draft.tag],
          description,
          submitLabel: labels[draft.tag],
          destructive: [
            "closeOffer",
            "cancel",
            "closeApplication",
            "serveRetentionNotice",
            "voidInvitation",
          ].includes(draft.tag),
          error: error ? { title: error } : failure ? errorProps(failure) : null,
          pending: save.isPending || reading,
          onFile: selectFile,
          onOpenChange: (v) => {
            if (!v && !save.isPending && !reading) setDraft(null)
          },
          onChange: change,
          onSubmit: submit,
        }
      : null
  return { role, workspace, show, back, open, dialog }
}
