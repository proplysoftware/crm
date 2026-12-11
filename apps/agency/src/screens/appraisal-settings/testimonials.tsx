import type { Testimonial, UserId } from "@proply/contracts/appraisal"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { PlusIcon, QuoteIcon } from "lucide-react"
import { useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { DataTable, type DataTableColumnDef } from "@proply/ui/components/data-table"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { ActionDialog } from "@proply/ui/components/instruction-action-dialog"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"

import { rpc } from "../../lib/rpc"
import { FORM_LIMITS } from "../instructions/shared/config"
import { describeError } from "../instructions/shared/errors"
import { formatDate, londonToday } from "../instructions/shared/format"
import { parseIsoDate, parseUserId } from "../instructions/shared/parse"
import { useStaffAccess } from "../instructions/shared/queries"
import { SETTINGS_PAGE_CLASS } from "./layout"

const TESTIMONIALS_KEY = ["testimonial"] as const
const NO_STAFF = "none"

interface Draft {
  id: string
  text: string
  attribution: string
  givenOn: string
  consentRecorded: boolean
  staffUserId: string
}

function toDraft(testimonial: Testimonial | null): Draft {
  return testimonial
    ? {
        id: testimonial.id,
        text: testimonial.text,
        attribution: testimonial.attribution,
        givenOn: testimonial.givenOn,
        consentRecorded: testimonial.consentRecorded,
        staffUserId: testimonial.staffUserId ?? NO_STAFF,
      }
    : {
        id: crypto.randomUUID(),
        text: "",
        attribution: "",
        givenOn: londonToday(),
        consentRecorded: false,
        staffUserId: NO_STAFF,
      }
}

function buildColumns(staffName: (userId: UserId) => string): DataTableColumnDef<Testimonial>[] {
  return [
    {
      id: "text",
      header: "Testimonial",
      cell: ({ row }) => (
        <p className="line-clamp-2 max-w-md whitespace-normal text-sm">{row.original.text}</p>
      ),
    },
    { id: "attribution", header: "From", cell: ({ row }) => row.original.attribution },
    {
      id: "givenOn",
      header: "Date",
      accessorFn: (row) => row.givenOn,
      cell: ({ row }) => <span className="tabular-nums">{formatDate(row.original.givenOn)}</span>,
    },
    {
      id: "staff",
      header: "Staff member",
      cell: ({ row }) =>
        row.original.staffUserId ? staffName(row.original.staffUserId) : "Agency",
    },
    {
      id: "consent",
      header: "Consent",
      cell: ({ row }) =>
        row.original.consentRecorded ? (
          <Badge size="sm" variant="success">
            Recorded
          </Badge>
        ) : (
          <Badge size="sm" variant="warning">
            Missing
          </Badge>
        ),
    },
  ]
}

export function TestimonialsScreen() {
  const { staffName } = useStaffAccess()
  const [editing, setEditing] = useState<Draft | null>(null)
  const testimonials = useQuery({
    queryKey: TESTIMONIALS_KEY,
    queryFn: () => rpc.agency((client) => client.SettingsListTestimonials({})),
  })

  const columns = buildColumns(staffName)

  const loadError = testimonials.isError ? describeError(testimonials.error) : null

  return (
    <div className={SETTINGS_PAGE_CLASS}>
      <PageHeader
        actions={
          <Button onClick={() => setEditing(toDraft(null))} size="sm">
            <PlusIcon />
            Add testimonial
          </Button>
        }
        description="Only testimonials with recorded consent appear in packs."
        title="Testimonials"
      />
      {loadError ? (
        <ErrorAlert
          message={loadError.message}
          onRetry={() => void testimonials.refetch()}
          title={loadError.title}
        />
      ) : (
        <DataTable
          columns={columns}
          data={[...(testimonials.data ?? [])]}
          emptyState={{
            icon: <QuoteIcon />,
            title: "No testimonials",
            description: "Add quotes from past owners who agreed to be featured.",
          }}
          getRowId={(row) => row.id}
          loading={testimonials.isPending}
          onRowClick={(row) => setEditing(toDraft(row))}
        />
      )}
      <TestimonialDialog
        draft={editing}
        key={editing?.id ?? "closed"}
        onClose={() => setEditing(null)}
      />
    </div>
  )
}

function TestimonialDialog({ draft, onClose }: { draft: Draft | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { workspace } = useStaffAccess()
  const [value, setValue] = useState<Draft | null>(draft)
  const [invalid, setInvalid] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: (testimonial: Testimonial) =>
      rpc.agency((client) => client.SettingsSaveTestimonial({ testimonial })),
    onSuccess: () => {
      toastManager.add({ title: "Testimonial saved", type: "success" })
      void queryClient.invalidateQueries({ queryKey: TESTIMONIALS_KEY })
      onClose()
    },
  })

  const set = <K extends keyof Draft>(key: K, next: Draft[K]) =>
    setValue((current) => (current ? { ...current, [key]: next } : current))

  const submit = () => {
    if (!value) return
    const givenOn = parseIsoDate(value.givenOn)
    if (!value.text.trim() || !value.attribution.trim()) {
      setInvalid("Add the quote and who it is from.")
      return
    }
    if (!givenOn.ok) {
      setInvalid("Choose the date it was given.")
      return
    }
    const staff = value.staffUserId === NO_STAFF ? null : parseUserId(value.staffUserId)
    setInvalid(null)
    save.mutate({
      id: value.id,
      text: value.text.trim(),
      attribution: value.attribution.trim(),
      givenOn: givenOn.value,
      consentRecorded: value.consentRecorded,
      staffUserId: staff?.ok ? staff.value : null,
    })
  }

  const staffOptions = [
    { value: NO_STAFF, label: "The agency" },
    ...(workspace?.staff ?? []).map((member) => ({ value: member.userId, label: member.name })),
  ]

  return (
    <ActionDialog
      error={invalid ? { title: invalid } : save.isError ? describeError(save.error) : null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      onSubmit={submit}
      open={value !== null}
      pending={save.isPending}
      submitLabel="Save"
      title="Testimonial"
    >
      {value && (
        <>
          <Field>
            <FieldLabel>Quote</FieldLabel>
            <Textarea
              maxLength={FORM_LIMITS.longText}
              onChange={(event) => set("text", event.target.value)}
              rows={4}
              value={value.text}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>From</FieldLabel>
              <Input
                maxLength={FORM_LIMITS.shortText}
                onChange={(event) => set("attribution", event.target.value)}
                placeholder="Mrs J, Clifton"
                value={value.attribution}
              />
              <FieldDescription>Name or initials, as agreed with the owner.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel>Date given</FieldLabel>
              <Input
                onChange={(event) => set("givenOn", event.target.value)}
                type="date"
                value={value.givenOn}
              />
            </Field>
          </div>
          <SelectField
            label="About"
            onValueChange={(next) => set("staffUserId", next)}
            options={staffOptions}
            value={value.staffUserId}
          />
          <Field className="flex-row items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <FieldLabel>Consent recorded</FieldLabel>
              <FieldDescription>The owner agreed in writing to be quoted.</FieldDescription>
            </div>
            <Switch
              checked={value.consentRecorded}
              onCheckedChange={(checked) => set("consentRecorded", checked)}
            />
          </Field>
        </>
      )}
    </ActionDialog>
  )
}
