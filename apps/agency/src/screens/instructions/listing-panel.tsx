import type {
  GateResult,
  Instruction,
  IsoDate,
  LaunchGateCode,
  Listing,
  MaterialInfoPartA,
  MeesExemption,
  MeesExemptionType,
  PriceQualifier,
  RentFrequency,
  Tenure,
} from "@proply/contracts/appraisal"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  CircleCheckIcon,
  EyeOffIcon,
  GlobeIcon,
  PauseIcon,
  RefreshCwIcon,
  SaveIcon,
  UndoIcon,
} from "lucide-react"
import { useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import {
  ActionDialog,
  type ActionDialogError,
} from "@proply/ui/components/instruction-action-dialog"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import {
  GateChecklist,
  type GateChecklistItem,
} from "@proply/ui/components/instruction-gate-checklist"
import { SettingsFact, SettingsSection } from "@proply/ui/components/settings-section"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatusPill } from "@proply/ui/components/status-dot"
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"

import { rpc } from "../../lib/rpc"
import { ViewingsHubScreen } from "../viewings-hub"
import { isTerminal } from "./contract-panel"
import { gatesQuery, listingQuery, useRefreshInstruction } from "./queries"
import { FORM_LIMITS } from "./shared/config"
import { describeError } from "./shared/errors"
import {
  formatDate,
  formatPence,
  londonToday,
  penceToPoundsInput,
  toDateTimeLocalValue,
} from "./shared/format"
import {
  LAUNCH_GATE_LABELS,
  LETTINGS_ONLY_GATES,
  LISTING_STATUS_LABELS,
  MARKET_TARGET_LABELS,
  type MarketTarget,
  MEES_EXEMPTION_TYPE_LABELS,
  labelOptions,
} from "./shared/labels"
import {
  parseIsoDate,
  parseLocalDateTime,
  parseMediaId,
  parseOptionalInt,
  parseOptionalPence,
} from "./shared/parse"

const GATE_ORDER: ReadonlyArray<LaunchGateCode> = [
  "INSTRUCTION_NOT_SIGNED",
  "COOLING_OFF_HOLD_ACTIVE",
  "AML_INCOMPLETE_OWNERS",
  "UBO_VERIFICATION_REQUIRED",
  "OWNERSHIP_UNVERIFIED",
  "LETTINGS_FINANCE_SETUP_INCOMPLETE",
  "MATERIAL_INFO_PART_A_INCOMPLETE",
  "EPC_MISSING_OR_EXPIRED",
  "MEES_BELOW_MINIMUM_BAND_E",
  "LICENCE_REQUIRED_MISSING",
  "PROPERTY_ARCHIVED",
  "COMPLIANCE_HOLD_ACTIVE",
  "PRIMARY_PHOTO_MISSING",
]

const CLOSED_LISTING = new Set<Listing["status"]>([
  "withdrawn",
  "completed",
  "let",
  "externally_sold",
  "externally_let",
])

const PRICE_QUALIFIER_LABELS: Record<PriceQualifier, string> = {
  none: "None",
  asking_price: "Asking price",
  poa: "Price on application",
  guide_price: "Guide price",
  fixed_price: "Fixed price",
  oieo: "Offers in excess of",
  oiro: "Offers in the region of",
  from: "From",
  sale_by_tender: "Sale by tender",
  shared_ownership: "Shared ownership",
}

const TENURE_LABELS: Record<Tenure, string> = {
  freehold: "Freehold",
  leasehold: "Leasehold",
  share_of_freehold: "Share of freehold",
  leasehold_with_share_of_freehold: "Leasehold with share of freehold",
  flying_freehold: "Flying freehold",
  commonhold: "Commonhold",
  unknown: "Not known",
}

const RENT_FREQUENCY_LABELS: Record<RentFrequency, string> = {
  monthly: "Monthly",
  weekly: "Weekly",
  four_weekly: "Every four weeks",
}

const COUNCIL_TAX_BANDS = ["A", "B", "C", "D", "E", "F", "G", "H", "I"] as const

const MEES_EXEMPTION_TYPES: ReadonlyArray<MeesExemptionType> = [
  "all_improvements_made",
  "high_cost",
  "wall_insulation",
  "third_party_consent",
  "devaluation",
  "new_landlord_6_month",
  "listed_building_exempt",
]

const NOT_SET = "not_set"
type NotSet = typeof NOT_SET

function gateItems(instruction: Instruction, gates: GateResult): GateChecklistItem[] {
  const failed = new Map(gates.failed.map((item) => [item.code, item.detail]))
  return GATE_ORDER.filter(
    (code) => instruction.kind === "lettings" || !LETTINGS_ONLY_GATES.includes(code),
  ).map((code) => {
    const detail = failed.get(code)
    const label = LAUNCH_GATE_LABELS[code]
    return detail === undefined
      ? { id: code, label: label.pass, status: "passed" }
      : {
          id: code,
          label: label.title,
          detail: detail ? `${detail} ${label.fix}` : label.fix,
          status: "failed",
        }
  })
}

function availableTargets(instruction: Instruction, listing: Listing): MarketTarget[] {
  if (isTerminal(instruction) || CLOSED_LISTING.has(listing.status)) return []
  const targets: MarketTarget[] = []
  const discreet =
    instruction.status === "active" && !listing.onMarket && listing.status === "instructed"
  if (!discreet) targets.push("discreet")
  if (!listing.onMarket) targets.push("public")
  if (instruction.status === "active" && listing.status !== "suspended") targets.push("suspended")
  if (instruction.status === "active" || listing.status === "suspended") targets.push("withdrawn")
  return targets
}

const TARGET_ICONS = {
  discreet: EyeOffIcon,
  public: GlobeIcon,
  suspended: PauseIcon,
  withdrawn: UndoIcon,
} as const

export function ListingPanel({ instruction }: { instruction: Instruction }) {
  const listing = useQuery(listingQuery(instruction.id))
  const gates = useQuery(gatesQuery(instruction.id))
  const [target, setTarget] = useState<MarketTarget | null>(null)

  if (listing.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (listing.isError) {
    const error = describeError(listing.error)
    return (
      <ErrorAlert
        message={error.message}
        onRetry={() => void listing.refetch()}
        title={error.title}
      />
    )
  }

  const data = listing.data
  const targets = availableTargets(instruction, data)
  const hold = instruction.complianceHoldActive
  const gateError = gates.isError ? describeError(gates.error) : null

  return (
    <div className="flex flex-col gap-4">
      <SettingsSection
        action={
          targets.length > 0 ? (
            <>
              {targets.map((item) => {
                const Icon = TARGET_ICONS[item]
                return (
                  <Button
                    disabled={hold}
                    key={item}
                    onClick={() => setTarget(item)}
                    size="sm"
                    variant={item === "public" ? "default" : "outline"}
                  >
                    <Icon />
                    {MARKET_TARGET_LABELS[item]}
                  </Button>
                )
              })}
            </>
          ) : undefined
        }
        title="Listing"
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <SettingsFact
            label="Status"
            value={
              <StatusPill
                label={LISTING_STATUS_LABELS[data.status]}
                tone={data.effectivelyOnMarket ? "success" : "neutral"}
              />
            }
          />
          <SettingsFact
            label="On the market"
            value={data.effectivelyOnMarket ? "Yes" : data.onMarket ? "Scheduled" : "No"}
          />
          <SettingsFact label="Market from" value={formatDate(data.marketFrom)} />
          <SettingsFact label="Price" value={formatPence(data.pricePence)} />
        </div>
      </SettingsSection>

      {gateError ? (
        <ErrorAlert
          message={gateError.message}
          onRetry={() => void gates.refetch()}
          title={gateError.title}
        />
      ) : (
        <GateChecklist
          action={
            <Button
              loading={gates.isFetching}
              onClick={() => void gates.refetch()}
              size="xs"
              variant="ghost"
            >
              <RefreshCwIcon />
              Check again
            </Button>
          }
          items={gates.data ? gateItems(instruction, gates.data) : []}
          summary={
            gates.data ? (
              gates.data.passed ? (
                <span className="inline-flex items-center gap-1.5 text-success-foreground">
                  <CircleCheckIcon className="size-3.5" />
                  Ready to publish
                </span>
              ) : (
                `${gates.data.failed.length} checks to clear before publishing`
              )
            ) : (
              "Checking"
            )
          }
          title="Launch checks"
        />
      )}

      <EpcStatusForm disabled={hold || isTerminal(instruction)} instruction={instruction} />

      <MaterialInfoForm
        disabled={hold || isTerminal(instruction)}
        instruction={instruction}
        listing={data}
      />

      <ViewingsHubScreen propertyId={data.propertyId} listingId={data.id} key={data.id} />
      <MarketStateDialog
        instruction={instruction}
        listing={data}
        onClose={() => setTarget(null)}
        target={target}
      />
    </div>
  )
}

interface MaterialDraft {
  price: string
  priceQualifier: PriceQualifier | NotSet
  councilTaxBand: string
  tenure: Tenure | NotSet
  leaseYears: string
  groundRent: string
  serviceCharge: string
  deposit: string
  rentFrequency: RentFrequency | NotSet
  primaryPhoto: string
}

function draftFrom(listing: Listing): MaterialDraft {
  const info = listing.materialInfo
  return {
    price: penceToPoundsInput(info.priceOrRentPence),
    priceQualifier: info.priceQualifier ?? NOT_SET,
    councilTaxBand: info.councilTaxBand ?? NOT_SET,
    tenure: info.tenure ?? NOT_SET,
    leaseYears: info.leaseYearsRemaining === null ? "" : String(info.leaseYearsRemaining),
    groundRent: penceToPoundsInput(info.groundRentPence),
    serviceCharge: penceToPoundsInput(info.serviceChargePence),
    deposit: penceToPoundsInput(info.depositPence),
    rentFrequency: info.rentFrequency ?? NOT_SET,
    primaryPhoto: listing.primaryPhotoMediaId ?? "",
  }
}

function orNull<V extends string>(value: V | NotSet): V | null {
  return value === NOT_SET ? null : value
}

function withNotSet<V extends string>(
  labels: Record<V, string>,
  order: ReadonlyArray<V>,
): Array<{ value: V | NotSet; label: string }> {
  return [
    { value: NOT_SET, label: "Not set" },
    ...order.map((value) => ({ value, label: labels[value] })),
  ]
}

function MaterialInfoForm({
  instruction,
  listing,
  disabled,
}: {
  instruction: Instruction
  listing: Listing
  disabled: boolean
}) {
  const queryClient = useQueryClient()
  const refresh = useRefreshInstruction(instruction.id)
  const [draft, setDraft] = useState<MaterialDraft>(() => draftFrom(listing))
  const [invalid, setInvalid] = useState<string | null>(null)
  const lettings = instruction.kind === "lettings"
  const leasehold =
    draft.tenure !== NOT_SET && draft.tenure !== "freehold" && draft.tenure !== "unknown"

  const update = <K extends keyof MaterialDraft>(key: K, value: MaterialDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))

  const save = useMutation({
    mutationFn: (input: { materialInfo: MaterialInfoPartA; primaryPhoto: string }) => {
      const photo = input.primaryPhoto.trim()
      const parsedPhoto = photo ? parseMediaId(photo) : null
      return rpc.agency((client) =>
        client.ListingUpdateMaterialInfo({
          listingId: listing.id,
          materialInfo: input.materialInfo,
          primaryPhotoMediaId: parsedPhoto?.ok ? parsedPhoto.value : null,
        }),
      )
    },
    onSuccess: async (next) => {
      queryClient.setQueryData(listingQuery(instruction.id).queryKey, next)
      toastManager.add({ title: "Material information saved", type: "success" })
      await refresh()
    },
  })

  const submit = () => {
    const price = parseOptionalPence(draft.price)
    const groundRent = parseOptionalPence(draft.groundRent)
    const serviceCharge = parseOptionalPence(draft.serviceCharge)
    const deposit = parseOptionalPence(draft.deposit)
    const leaseYears = parseOptionalInt(draft.leaseYears)
    if (!price.ok || !groundRent.ok || !serviceCharge.ok || !deposit.ok) {
      setInvalid("Enter amounts in pounds, for example 450000.")
      return
    }
    if (!leaseYears.ok) {
      setInvalid("Enter the remaining lease as whole years.")
      return
    }
    setInvalid(null)
    save.mutate({
      primaryPhoto: draft.primaryPhoto,
      materialInfo: {
        priceOrRentPence: price.value,
        priceQualifier: lettings ? null : orNull(draft.priceQualifier),
        councilTaxBand: draft.councilTaxBand === NOT_SET ? null : draft.councilTaxBand,
        tenure: orNull(draft.tenure),
        leaseYearsRemaining: leasehold ? leaseYears.value : null,
        groundRentPence: leasehold ? groundRent.value : null,
        serviceChargePence: leasehold ? serviceCharge.value : null,
        depositPence: lettings ? deposit.value : null,
        rentFrequency: lettings ? orNull(draft.rentFrequency) : null,
      },
    })
  }

  const error: ActionDialogError | null = invalid
    ? { title: invalid }
    : save.isError
      ? describeError(save.error)
      : null

  return (
    <SettingsSection
      description="Part A must be complete before the property goes public."
      footer={
        <Button disabled={disabled} loading={save.isPending} onClick={submit} size="sm">
          <SaveIcon />
          Save
        </Button>
      }
      title="Material information"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel>{lettings ? "Rent (£)" : "Price (£)"}</FieldLabel>
          <Input
            disabled={disabled}
            inputMode="decimal"
            onChange={(event) => update("price", event.target.value)}
            value={draft.price}
          />
        </Field>
        {lettings ? (
          <SelectField
            disabled={disabled}
            label="Rent frequency"
            onValueChange={(value) => update("rentFrequency", value)}
            options={withNotSet(RENT_FREQUENCY_LABELS, ["monthly", "weekly", "four_weekly"])}
            value={draft.rentFrequency}
          />
        ) : (
          <SelectField
            disabled={disabled}
            label="Price qualifier"
            onValueChange={(value) => update("priceQualifier", value)}
            options={withNotSet(PRICE_QUALIFIER_LABELS, [
              "none",
              "asking_price",
              "guide_price",
              "oieo",
              "oiro",
              "fixed_price",
              "from",
              "poa",
              "sale_by_tender",
              "shared_ownership",
            ])}
            value={draft.priceQualifier}
          />
        )}
        <SelectField
          disabled={disabled}
          label="Council tax band"
          onValueChange={(value) => update("councilTaxBand", value)}
          options={[
            { value: NOT_SET, label: "Not set" },
            ...COUNCIL_TAX_BANDS.map((band) => ({ value: band, label: `Band ${band}` })),
          ]}
          value={draft.councilTaxBand}
        />
        <SelectField
          disabled={disabled}
          label="Tenure"
          onValueChange={(value) => update("tenure", value)}
          options={withNotSet(TENURE_LABELS, [
            "freehold",
            "leasehold",
            "share_of_freehold",
            "leasehold_with_share_of_freehold",
            "commonhold",
            "flying_freehold",
            "unknown",
          ])}
          value={draft.tenure}
        />
        {leasehold && (
          <>
            <Field>
              <FieldLabel>Lease years remaining</FieldLabel>
              <Input
                disabled={disabled}
                inputMode="numeric"
                onChange={(event) => update("leaseYears", event.target.value)}
                value={draft.leaseYears}
              />
            </Field>
            <Field>
              <FieldLabel>Ground rent a year (£)</FieldLabel>
              <Input
                disabled={disabled}
                inputMode="decimal"
                onChange={(event) => update("groundRent", event.target.value)}
                value={draft.groundRent}
              />
            </Field>
            <Field>
              <FieldLabel>Service charge a year (£)</FieldLabel>
              <Input
                disabled={disabled}
                inputMode="decimal"
                onChange={(event) => update("serviceCharge", event.target.value)}
                value={draft.serviceCharge}
              />
            </Field>
          </>
        )}
        {lettings && (
          <Field>
            <FieldLabel>Deposit (£)</FieldLabel>
            <Input
              disabled={disabled}
              inputMode="decimal"
              onChange={(event) => update("deposit", event.target.value)}
              value={draft.deposit}
            />
          </Field>
        )}
      </div>
      <Field>
        <FieldLabel>Primary photo</FieldLabel>
        <div className="flex w-full items-center gap-2">
          <Input
            className="font-mono text-xs"
            disabled={disabled}
            onChange={(event) => update("primaryPhoto", event.target.value)}
            placeholder="Media ID from the property photos"
            value={draft.primaryPhoto}
          />
          {listing.primaryPhotoMediaId ? (
            <Badge size="sm" variant="success">
              Set
            </Badge>
          ) : (
            <Badge size="sm" variant="warning">
              Missing
            </Badge>
          )}
        </div>
        <FieldDescription>Leave blank to clear it.</FieldDescription>
      </Field>
      {error && <ErrorAlert items={error.items} message={error.message} title={error.title} />}
    </SettingsSection>
  )
}

interface EpcDraft {
  orderedAt: string
  exemptionType: MeesExemptionType | NotSet
  registerRef: string
  registeredOn: string
  expiresOn: string
}

function epcDraftFrom(instruction: Instruction): EpcDraft {
  const exemption = instruction.meesExemption
  return {
    orderedAt: instruction.epcCommissionedAt
      ? toDateTimeLocalValue(new Date(instruction.epcCommissionedAt))
      : "",
    exemptionType: exemption?.exemptionType ?? NOT_SET,
    registerRef: exemption?.registerRef ?? "",
    registeredOn: exemption?.registeredOn ?? "",
    expiresOn: exemption?.expiresOn ?? "",
  }
}

function EpcStatusForm({ instruction, disabled }: { instruction: Instruction; disabled: boolean }) {
  const refresh = useRefreshInstruction(instruction.id)
  const [draft, setDraft] = useState<EpcDraft>(() => epcDraftFrom(instruction))
  const [invalid, setInvalid] = useState<string | null>(null)
  const lettings = instruction.kind === "lettings"

  const update = <K extends keyof EpcDraft>(key: K, value: EpcDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))

  const save = useMutation({
    mutationFn: (input: {
      epcCommissionedAt: Instruction["epcCommissionedAt"]
      meesExemption: MeesExemption | null
    }) =>
      rpc.agency((client) =>
        client.PropertyRecordEpcStatus({ propertyId: instruction.propertyId, ...input }),
      ),
    onSuccess: async () => {
      toastManager.add({ title: "EPC status saved", type: "success" })
      await refresh()
    },
  })

  const submit = () => {
    const orderedAt = draft.orderedAt ? parseLocalDateTime(draft.orderedAt) : null
    if (orderedAt && !orderedAt.ok) {
      setInvalid("Enter the date and time the EPC was ordered.")
      return
    }
    let meesExemption = instruction.meesExemption
    if (lettings) {
      if (draft.exemptionType === NOT_SET) {
        meesExemption = null
      } else {
        const registerRef = draft.registerRef.trim()
        const registeredOn = parseIsoDate(draft.registeredOn)
        const expiresOn = parseIsoDate(draft.expiresOn)
        if (!registerRef || !registeredOn.ok || !expiresOn.ok) {
          setInvalid("Enter the register reference and both exemption dates.")
          return
        }
        meesExemption = {
          registerRef,
          exemptionType: draft.exemptionType,
          registeredOn: registeredOn.value,
          expiresOn: expiresOn.value,
        }
      }
    }
    setInvalid(null)
    save.mutate({
      epcCommissionedAt: lettings
        ? instruction.epcCommissionedAt
        : orderedAt?.ok
          ? orderedAt.value
          : null,
      meesExemption,
    })
  }

  const error: ActionDialogError | null = invalid
    ? { title: invalid }
    : save.isError
      ? describeError(save.error)
      : null
  const exempt = draft.exemptionType !== NOT_SET

  return (
    <SettingsSection
      description={
        lettings
          ? "A band F or G letting can launch only with an unexpired PRS exemption."
          : "With no current EPC, a sale can launch up to 7 days after one is ordered."
      }
      footer={
        <Button disabled={disabled} loading={save.isPending} onClick={submit} size="sm">
          <SaveIcon />
          Save
        </Button>
      }
      title={lettings ? "MEES exemption" : "EPC on order"}
    >
      {lettings ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            disabled={disabled}
            label="Exemption"
            onValueChange={(value) => update("exemptionType", value)}
            options={[
              { value: NOT_SET, label: "None" },
              ...labelOptions(MEES_EXEMPTION_TYPE_LABELS, MEES_EXEMPTION_TYPES),
            ]}
            value={draft.exemptionType}
          />
          {exempt && (
            <>
              <Field>
                <FieldLabel>Register reference</FieldLabel>
                <Input
                  disabled={disabled}
                  maxLength={FORM_LIMITS.shortText}
                  onChange={(event) => update("registerRef", event.target.value)}
                  value={draft.registerRef}
                />
              </Field>
              <Field>
                <FieldLabel>Registered on</FieldLabel>
                <Input
                  disabled={disabled}
                  onChange={(event) => update("registeredOn", event.target.value)}
                  type="date"
                  value={draft.registeredOn}
                />
              </Field>
              <Field>
                <FieldLabel>Expires on</FieldLabel>
                <Input
                  disabled={disabled}
                  onChange={(event) => update("expiresOn", event.target.value)}
                  type="date"
                  value={draft.expiresOn}
                />
              </Field>
            </>
          )}
        </div>
      ) : (
        <Field>
          <FieldLabel>EPC ordered</FieldLabel>
          <Input
            disabled={disabled}
            onChange={(event) => update("orderedAt", event.target.value)}
            type="datetime-local"
            value={draft.orderedAt}
          />
          <FieldDescription>Leave blank if no EPC is on order.</FieldDescription>
        </Field>
      )}
      {error && <ErrorAlert items={error.items} message={error.message} title={error.title} />}
    </SettingsSection>
  )
}

function MarketStateDialog({
  instruction,
  listing,
  target,
  onClose,
}: {
  instruction: Instruction
  listing: Listing
  target: MarketTarget | null
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const refresh = useRefreshInstruction(instruction.id)
  const [from, setFrom] = useState(londonToday)
  const [to, setTo] = useState("")
  const [reason, setReason] = useState("")
  const [invalid, setInvalid] = useState<string | null>(null)
  const needsReason = target === "suspended" || target === "withdrawn"

  const apply = useMutation({
    mutationFn: (input: {
      target: MarketTarget
      marketFrom: IsoDate | null
      marketTo: IsoDate | null
      reason: string
    }) =>
      rpc.agency((client) =>
        client.ListingSetMarketState({
          listingId: listing.id,
          target: input.target,
          marketFrom: input.marketFrom,
          marketTo: input.marketTo,
          reason: input.reason || null,
        }),
      ),
    onSuccess: async (next) => {
      queryClient.setQueryData(listingQuery(instruction.id).queryKey, next)
      toastManager.add({ title: "Listing updated", type: "success" })
      await refresh()
      onClose()
    },
  })

  const submit = () => {
    if (!target) return
    const text = reason.trim()
    if (needsReason && !text) {
      setInvalid("Give a reason.")
      return
    }
    const marketFrom = target === "public" ? parseIsoDate(from) : null
    if (marketFrom && !marketFrom.ok) {
      setInvalid("Choose the date marketing starts.")
      return
    }
    const marketTo = target === "public" && to ? parseIsoDate(to) : null
    if (marketTo && (!marketTo.ok || to <= from)) {
      setInvalid("The end date must be after the start date.")
      return
    }
    setInvalid(null)
    apply.mutate({
      target,
      marketFrom: marketFrom?.ok ? marketFrom.value : null,
      marketTo: marketTo?.ok ? marketTo.value : null,
      reason: text,
    })
  }

  const error = invalid ? { title: invalid } : apply.isError ? describeError(apply.error) : null
  const descriptions: Record<MarketTarget, string> = {
    discreet: "Market to known buyers or tenants only. Portals and the website stay off.",
    public: "Every launch check runs again. Portals and the website update when it starts.",
    suspended: "Takes the property off portals and matching until you resume.",
    withdrawn: "Ends marketing on this instruction. Check notice and fee terms first.",
  }

  return (
    <ActionDialog
      description={target ? descriptions[target] : undefined}
      destructive={target === "withdrawn"}
      error={error}
      onOpenChange={(open) => {
        if (!open) {
          apply.reset()
          setInvalid(null)
          onClose()
        }
      }}
      onSubmit={submit}
      open={target !== null}
      pending={apply.isPending}
      submitLabel={target ? MARKET_TARGET_LABELS[target] : "Apply"}
      title={target ? MARKET_TARGET_LABELS[target] : "Change listing"}
    >
      {target === "public" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel>Start</FieldLabel>
            <Input onChange={(event) => setFrom(event.target.value)} type="date" value={from} />
          </Field>
          <Field>
            <FieldLabel>End</FieldLabel>
            <Input onChange={(event) => setTo(event.target.value)} type="date" value={to} />
            <FieldDescription>Optional.</FieldDescription>
          </Field>
        </div>
      )}
      {needsReason && (
        <Field>
          <FieldLabel>Reason</FieldLabel>
          <Textarea
            maxLength={FORM_LIMITS.longText}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            value={reason}
          />
        </Field>
      )}
    </ActionDialog>
  )
}
