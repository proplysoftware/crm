import type {
  BrandId,
  PackBlockKey,
  PackTemplate,
  ValuationType,
} from "@proply/contracts/appraisal"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { SaveIcon } from "lucide-react"
import { useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { FilterBar } from "@proply/ui/components/filter-bar"
import type { ActionDialogError } from "@proply/ui/components/instruction-action-dialog"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { BlockOrderEditor } from "@proply/ui/components/settings-block-order"
import { SettingsSection } from "@proply/ui/components/settings-section"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Skeleton } from "@proply/ui/components/skeleton"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"

import { rpc } from "../../lib/rpc"
import { FORM_LIMITS } from "../instructions/shared/config"
import { describeError } from "../instructions/shared/errors"
import { PACK_BLOCK_LABELS, VALUATION_TYPE_LABELS } from "../instructions/shared/labels"
import { useStaffAccess } from "../instructions/shared/queries"
import { SETTINGS_PAGE_CLASS } from "./layout"

const PACK_TEMPLATES_KEY = ["packTemplate"] as const

const ALL_BLOCKS: ReadonlyArray<PackBlockKey> = [
  "appointment",
  "valuer",
  "track_record",
  "local_market",
  "what_we_know",
  "how_we_market",
  "help_us_prepare",
  "next_steps",
]

const TYPES: ReadonlyArray<ValuationType> = ["sales", "lettings", "sales_and_lettings"]

function isValuationType(value: string): value is ValuationType {
  return TYPES.some((type) => type === value)
}

function isBlockKey(value: string): value is PackBlockKey {
  return ALL_BLOCKS.some((block) => block === value)
}

function blankTemplate(brandId: BrandId, valuationType: ValuationType): PackTemplate {
  return {
    id: crypto.randomUUID(),
    brandId,
    valuationType,
    blockOrder: ALL_BLOCKS,
    disabledBlocks: [],
    introCopy: "",
    marketingCopy: "",
    managementCopy: "",
    nextStepsCopy: "",
    showIndicativeRange: false,
  }
}

export function PackTemplatesScreen() {
  const { workspace } = useStaffAccess()
  const brands = workspace?.brands ?? []
  const [brandChoice, setBrandChoice] = useState<string | null>(null)
  const [type, setType] = useState<ValuationType>("sales")
  const brand = brands.find((item) => item.id === brandChoice) ?? brands[0] ?? null
  const templates = useQuery({
    queryKey: PACK_TEMPLATES_KEY,
    queryFn: () => rpc.agency((client) => client.SettingsListPackTemplates({})),
  })

  const existing =
    brand && templates.data
      ? (templates.data.find(
          (template) => template.brandId === brand.id && template.valuationType === type,
        ) ?? null)
      : null

  const loadError = templates.isError ? describeError(templates.error) : null

  return (
    <div className={SETTINGS_PAGE_CLASS}>
      <PageHeader
        actions={
          brands.length > 1 && brand ? (
            <SelectField
              className="w-48"
              hideLabel
              label="Brand"
              onValueChange={setBrandChoice}
              options={brands.map((item) => ({ value: item.id, label: item.name }))}
              size="sm"
              value={brand.id}
            />
          ) : undefined
        }
        description="What owners see in the pack before a valuation visit."
        title="Pack templates"
      />
      <FilterBar
        activeTab={type}
        onTabChange={(id) => {
          if (isValuationType(id)) setType(id)
        }}
        tabs={TYPES.map((item) => ({ id: item, label: VALUATION_TYPE_LABELS[item] }))}
      />
      {loadError ? (
        <ErrorAlert
          message={loadError.message}
          onRetry={() => void templates.refetch()}
          title={loadError.title}
        />
      ) : templates.isPending || !brand ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <TemplateEditor
          initial={existing ?? blankTemplate(brand.id, type)}
          isNew={existing === null}
          key={`${brand.id}-${type}-${existing?.id ?? "new"}`}
        />
      )}
    </div>
  )
}

function TemplateEditor({ initial, isNew }: { initial: PackTemplate; isNew: boolean }) {
  const queryClient = useQueryClient()
  const [template, setTemplate] = useState<PackTemplate>(initial)
  const set = <K extends keyof PackTemplate>(key: K, value: PackTemplate[K]) =>
    setTemplate((current) => ({ ...current, [key]: value }))

  const save = useMutation({
    mutationFn: (next: PackTemplate) =>
      rpc.agency((client) => client.SettingsSavePackTemplate({ template: next })),
    onSuccess: () => {
      toastManager.add({ title: "Template saved", type: "success" })
      void queryClient.invalidateQueries({ queryKey: PACK_TEMPLATES_KEY })
    },
  })

  const move = (id: string, direction: -1 | 1) => {
    const order = [...template.blockOrder]
    const index = order.findIndex((block) => block === id)
    const target = index + direction
    const current = order[index]
    const swap = order[target]
    if (index < 0 || current === undefined || swap === undefined) return
    order[index] = swap
    order[target] = current
    set("blockOrder", order)
  }

  const toggle = (id: string, enabled: boolean) => {
    if (!isBlockKey(id)) return
    set(
      "disabledBlocks",
      enabled
        ? template.disabledBlocks.filter((block) => block !== id)
        : [...template.disabledBlocks, id],
    )
  }

  const copyField = (
    key: "introCopy" | "marketingCopy" | "managementCopy" | "nextStepsCopy",
    label: string,
    description: string,
  ) => (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Textarea
        maxLength={FORM_LIMITS.longText}
        onChange={(event) => set(key, event.target.value)}
        rows={4}
        value={template[key]}
      />
      <FieldDescription>{description}</FieldDescription>
    </Field>
  )

  const error: ActionDialogError | null = save.isError ? describeError(save.error) : null
  const showsLettings = template.valuationType !== "sales"
  const showsSales = template.valuationType !== "lettings"

  return (
    <div className="flex flex-col gap-4">
      {isNew && (
        <ErrorAlert
          message="Packs for this brand and type cannot be sent until you save a template."
          title="No template yet"
          variant="warning"
        />
      )}
      <SettingsSection
        action={
          <Badge size="sm" variant="secondary">
            {template.blockOrder.length - template.disabledBlocks.length} of{" "}
            {template.blockOrder.length} shown
          </Badge>
        }
        description="Order and switch off the sections of the pack."
        title="Sections"
      >
        <BlockOrderEditor
          items={template.blockOrder.map((block) => ({
            id: block,
            label: PACK_BLOCK_LABELS[block].label,
            description: PACK_BLOCK_LABELS[block].description,
            enabled: !template.disabledBlocks.includes(block),
          }))}
          onMove={move}
          onToggle={toggle}
        />
      </SettingsSection>

      <SettingsSection title="Copy">
        {copyField("introCopy", "Introduction", "Opens the pack, above the appointment.")}
        {showsSales && copyField("marketingCopy", "How we market", "Shown on sales packs.")}
        {showsLettings && copyField("managementCopy", "How we manage", "Shown on lettings packs.")}
        {copyField("nextStepsCopy", "Next steps", "What happens after the visit.")}
      </SettingsSection>

      <SettingsSection title="Figures">
        <Field className="flex-row items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <FieldLabel>Show an indicative range</FieldLabel>
            <FieldDescription>
              Shows a price or rent range from local evidence before the visit.
            </FieldDescription>
          </div>
          <Switch
            checked={template.showIndicativeRange}
            onCheckedChange={(checked) => set("showIndicativeRange", checked)}
          />
        </Field>
      </SettingsSection>

      {error && <ErrorAlert items={error.items} message={error.message} title={error.title} />}

      <div className="flex justify-end">
        <Button loading={save.isPending} onClick={() => save.mutate(template)}>
          <SaveIcon />
          Save template
        </Button>
      </div>
    </div>
  )
}
