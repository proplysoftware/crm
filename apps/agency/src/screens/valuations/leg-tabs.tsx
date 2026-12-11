import { SaveIcon } from "lucide-react"
import type React from "react"
import { useId, useState } from "react"

import {
  FeeType,
  Furnishing,
  type LettingsLeg,
  LettingsServiceLevel,
  PriceQualifier,
  RentFrequency,
  SalesAgencyType,
  type SalesLeg,
  type UserId,
  type Valuation,
  VatType,
  type Workspace,
} from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { AppraisalPenceInput } from "@proply/ui/components/appraisal-pence-input"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@proply/ui/components/card"
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { StatBand } from "@proply/ui/components/stat-band"
import { StatusPill } from "@proply/ui/components/status-dot"
import { Switch } from "@proply/ui/components/switch"
import { Textarea } from "@proply/ui/components/textarea"

import { VALUATION_MONEY, VALUATION_TEXT } from "./config"
import {
  annualRentPence,
  formatDate,
  formatPence,
  formatYield,
  grossYieldBps,
  parseIntOrNull,
  parseNumberOrNull,
  toPence,
} from "./format"
import {
  FEE_TYPE_LABELS,
  FURNISHING_LABELS,
  LEG_STATUS_META,
  PRICE_QUALIFIER_LABELS,
  RENT_FREQUENCY_LABELS,
  SALES_AGENCY_TYPE_LABELS,
  SERVICE_LEVEL_LABELS,
  VAT_LABELS,
  VAT_SHORT_LABELS,
  optionsOf,
} from "./labels"
import { useValuationAction } from "./queries"

const LOCKED = new Set(["instructed", "cancelled"])

function staffOptions(workspace: Workspace | undefined) {
  return (workspace?.staff ?? []).map((member) => ({ value: member.userId, label: member.name }))
}

function feeProblem(feeType: FeeType | null, percent: string, max: number): string | null {
  if (feeType !== "percentage" || percent.trim().length === 0) return null
  const value = parseNumberOrNull(percent)
  if (value === null || value < 0 || value > max) return `Enter a percentage between 0 and ${max}.`
  return null
}

function rangeProblem(
  low: number | null,
  recommended: number | null,
  high: number | null,
): string | null {
  if (low !== null && high !== null && low > high) return "The low figure is above the high figure."
  if (recommended !== null && low !== null && recommended < low)
    return "The recommended figure is below the range."
  if (recommended !== null && high !== null && recommended > high)
    return "The recommended figure is above the range."
  return null
}

function LegHeader({
  leg,
  title,
}: {
  leg: SalesLeg | LettingsLeg
  title: string
}): React.ReactElement {
  const meta = LEG_STATUS_META[leg.legStatus]
  return (
    <CardHeader>
      <CardTitle className="text-base">{title}</CardTitle>
      <CardDescription>
        Amounts in pounds. Saving moves the leg to figures ready once a recommended figure is set.
      </CardDescription>
      <CardAction>
        <StatusPill label={meta.label} tone={meta.tone} />
      </CardAction>
    </CardHeader>
  )
}

function FeeFields({
  feeType,
  onFeeTypeChange,
  percent,
  onPercentChange,
  fixedPence,
  onFixedPenceChange,
  vatType,
  onVatTypeChange,
  fixedLabel,
  percentMax,
  disabled,
}: {
  feeType: FeeType | null
  onFeeTypeChange: (value: FeeType | null) => void
  percent: string
  onPercentChange: (value: string) => void
  fixedPence: number | null
  onFixedPenceChange: (value: number | null) => void
  vatType: VatType
  onVatTypeChange: (value: VatType) => void
  fixedLabel: string
  percentMax: number
  disabled: boolean
}): React.ReactElement {
  const problem = feeProblem(feeType, percent, percentMax)
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <Field>
        <FieldLabel>Fee type</FieldLabel>
        <AppraisalOptionSelect
          aria-label="Fee type"
          clearLabel="Not set"
          disabled={disabled}
          onValueChange={onFeeTypeChange}
          options={optionsOf(FEE_TYPE_LABELS, FeeType.literals)}
          placeholder="Not set"
          value={feeType}
        />
      </Field>
      <Field>
        <FieldLabel>{feeType === "fixed" ? fixedLabel : "Fee %"}</FieldLabel>
        {feeType === "fixed" ? (
          <AppraisalPenceInput
            aria-label={fixedLabel}
            disabled={disabled}
            onValueChange={onFixedPenceChange}
            suffix={VAT_SHORT_LABELS[vatType]}
            value={fixedPence}
          />
        ) : (
          <Input
            aria-invalid={problem !== null || undefined}
            disabled={disabled || feeType === null}
            inputMode="decimal"
            onChange={(event) => onPercentChange(event.target.value)}
            placeholder="e.g. 1.5"
            type="number"
            value={percent}
          />
        )}
        {problem && (
          <FieldDescription className="text-destructive-foreground">{problem}</FieldDescription>
        )}
      </Field>
      <Field>
        <FieldLabel>VAT</FieldLabel>
        <AppraisalOptionSelect
          aria-label="VAT"
          disabled={disabled}
          onValueChange={(value) => {
            if (value) onVatTypeChange(value)
          }}
          options={optionsOf(VAT_LABELS, VatType.literals)}
          value={vatType}
        />
      </Field>
    </div>
  )
}

function SharedFields({
  introMessage,
  onIntroChange,
  noComparablesReason,
  onReasonChange,
  disabled,
}: {
  introMessage: string
  onIntroChange: (value: string) => void
  noComparablesReason: string
  onReasonChange: (value: string) => void
  disabled: boolean
}): React.ReactElement {
  const introId = useId()
  const reasonId = useId()
  return (
    <>
      <Field>
        <FieldLabel htmlFor={introId}>Personal message for the proposal</FieldLabel>
        <Textarea
          disabled={disabled}
          id={introId}
          maxLength={VALUATION_TEXT.longMax}
          onChange={(event) => onIntroChange(event.target.value)}
          value={introMessage}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={reasonId}>Reason for too few comparables</FieldLabel>
        <Textarea
          disabled={disabled}
          id={reasonId}
          maxLength={VALUATION_TEXT.longMax}
          onChange={(event) => onReasonChange(event.target.value)}
          placeholder="Only needed if you cannot find enough comparables"
          value={noComparablesReason}
        />
      </Field>
    </>
  )
}

function LegStatusNotes({ leg }: { leg: SalesLeg | LettingsLeg }): React.ReactElement | null {
  if (leg.legStatus === "instructed") {
    return (
      <Alert variant="success">
        <AlertTitle>Instructed</AlertTitle>
        <AlertDescription>Terms are locked. Change them on the instruction.</AlertDescription>
      </Alert>
    )
  }
  if (leg.legStatus === "cancelled") {
    return (
      <Alert>
        <AlertTitle>Leg cancelled</AlertTitle>
        <AlertDescription>{leg.cancellationReason ?? "No reason recorded."}</AlertDescription>
      </Alert>
    )
  }
  if (leg.legStatus === "deferred") {
    return (
      <Alert variant="warning">
        <AlertTitle>Deferred until {formatDate(leg.deferredUntil)}</AlertTitle>
        <AlertDescription>{leg.deferralReason ?? "No reason recorded."}</AlertDescription>
      </Alert>
    )
  }
  return null
}

interface SalesDraft {
  low: number | null
  high: number | null
  recommended: number | null
  expectation: number | null
  priceQualifier: PriceQualifier
  agencyType: SalesAgencyType | null
  feeType: FeeType | null
  feePercent: string
  feeFixedPence: number | null
  vatType: VatType
  upfrontFeePence: number | null
  contractLengthWeeks: string
  noticePeriodDays: string
  soleSellingRights: boolean
  introMessage: string
  noComparablesReason: string
  valuerUserId: UserId | null
}

function salesDraftFrom(leg: SalesLeg): SalesDraft {
  const terms = leg.terms
  return {
    low: terms.lowAmountPence,
    high: terms.highAmountPence,
    recommended: terms.recommendedAmountPence,
    expectation: terms.ownerExpectationPence,
    priceQualifier: terms.priceQualifier,
    agencyType: terms.agencyType,
    feeType: terms.feeType,
    feePercent:
      terms.feeType === "percentage" && terms.feeValue !== null ? String(terms.feeValue) : "",
    feeFixedPence: terms.feeType === "fixed" ? terms.feeValue : null,
    vatType: terms.vatType,
    upfrontFeePence: terms.upfrontFeePence,
    contractLengthWeeks:
      terms.contractLengthWeeks === null ? "" : String(terms.contractLengthWeeks),
    noticePeriodDays: terms.noticePeriodDays === null ? "" : String(terms.noticePeriodDays),
    soleSellingRights: terms.soleSellingRights,
    introMessage: leg.introMessage ?? "",
    noComparablesReason: leg.noComparablesReason ?? "",
    valuerUserId: leg.valuerUserId,
  }
}

function SalesLegForm({
  valuation,
  leg,
  workspace,
}: {
  valuation: Valuation
  leg: SalesLeg
  workspace: Workspace | undefined
}): React.ReactElement {
  const [draft, setDraft] = useState<SalesDraft>(() => salesDraftFrom(leg))
  const update = (patch: Partial<SalesDraft>) => setDraft((current) => ({ ...current, ...patch }))
  const disabled = LOCKED.has(leg.legStatus)
  const save = useValuationAction({
    valuationId: valuation.id,
    run: (client, input: SalesDraft) =>
      client.ValuationUpdateSalesLeg({
        valuationId: valuation.id,
        expectedVersion: valuation.version,
        terms: {
          lowAmountPence: toPence(input.low),
          highAmountPence: toPence(input.high),
          recommendedAmountPence: toPence(input.recommended),
          ownerExpectationPence: toPence(input.expectation),
          priceQualifier: input.priceQualifier,
          agencyType: input.agencyType,
          feeType: input.feeType,
          feeValue:
            input.feeType === "fixed"
              ? input.feeFixedPence
              : input.feeType === "percentage"
                ? parseNumberOrNull(input.feePercent)
                : null,
          vatType: input.vatType,
          upfrontFeePence: toPence(input.upfrontFeePence),
          contractLengthWeeks: parseIntOrNull(input.contractLengthWeeks),
          noticePeriodDays: parseIntOrNull(input.noticePeriodDays),
          soleSellingRights: input.soleSellingRights,
        },
        introMessage: input.introMessage.trim() || null,
        noComparablesReason: input.noComparablesReason.trim() || null,
        valuerUserId: input.valuerUserId,
      }),
    successTitle: "Sales terms saved",
  })
  const range = rangeProblem(draft.low, draft.recommended, draft.high)
  const blocked =
    feeProblem(draft.feeType, draft.feePercent, VALUATION_MONEY.feePercentMax) !== null

  return (
    <div className="flex flex-col gap-5">
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate(draft)
        }}
      >
        <Card>
          <LegHeader leg={leg} title="Sales figures" />
          <CardPanel className="flex flex-col gap-4">
            <LegStatusNotes leg={leg} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>Valuer</FieldLabel>
                <AppraisalOptionSelect
                  aria-label="Sales valuer"
                  clearLabel="Unassigned"
                  disabled={disabled}
                  onValueChange={(value) => update({ valuerUserId: value })}
                  options={staffOptions(workspace)}
                  placeholder="Unassigned"
                  value={draft.valuerUserId}
                />
              </Field>
              <Field>
                <FieldLabel>Price qualifier</FieldLabel>
                <AppraisalOptionSelect
                  aria-label="Price qualifier"
                  disabled={disabled}
                  onValueChange={(value) => {
                    if (value) update({ priceQualifier: value })
                  }}
                  options={optionsOf(PRICE_QUALIFIER_LABELS, PriceQualifier.literals)}
                  value={draft.priceQualifier}
                />
              </Field>
              <Field>
                <FieldLabel>Low</FieldLabel>
                <AppraisalPenceInput
                  aria-label="Low figure"
                  disabled={disabled}
                  onValueChange={(value) => update({ low: value })}
                  value={draft.low}
                />
              </Field>
              <Field>
                <FieldLabel>High</FieldLabel>
                <AppraisalPenceInput
                  aria-label="High figure"
                  disabled={disabled}
                  onValueChange={(value) => update({ high: value })}
                  value={draft.high}
                />
              </Field>
              <Field>
                <FieldLabel>Recommended</FieldLabel>
                <AppraisalPenceInput
                  aria-label="Recommended figure"
                  disabled={disabled}
                  onValueChange={(value) => update({ recommended: value })}
                  value={draft.recommended}
                />
              </Field>
              <Field>
                <FieldLabel>Owner expects</FieldLabel>
                <AppraisalPenceInput
                  aria-label="Owner expectation"
                  disabled={disabled}
                  onValueChange={(value) => update({ expectation: value })}
                  value={draft.expectation}
                />
              </Field>
            </div>
            {range && <p className="text-warning-foreground text-sm">{range}</p>}
          </CardPanel>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sales terms</CardTitle>
            <CardDescription>A fixed fee is the total fee for the sale.</CardDescription>
          </CardHeader>
          <CardPanel className="flex flex-col gap-4">
            <Field>
              <FieldLabel>Agency type</FieldLabel>
              <AppraisalOptionSelect
                aria-label="Agency type"
                clearLabel="Not set"
                disabled={disabled}
                onValueChange={(value) => update({ agencyType: value })}
                options={optionsOf(SALES_AGENCY_TYPE_LABELS, SalesAgencyType.literals)}
                placeholder="Not set"
                value={draft.agencyType}
              />
            </Field>
            <FeeFields
              disabled={disabled}
              feeType={draft.feeType}
              fixedLabel="Total fee"
              fixedPence={draft.feeFixedPence}
              onFeeTypeChange={(value) => update({ feeType: value })}
              onFixedPenceChange={(value) => update({ feeFixedPence: value })}
              onPercentChange={(value) => update({ feePercent: value })}
              onVatTypeChange={(value) => update({ vatType: value })}
              percent={draft.feePercent}
              percentMax={VALUATION_MONEY.feePercentMax}
              vatType={draft.vatType}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel>Upfront fee</FieldLabel>
                <AppraisalPenceInput
                  aria-label="Upfront fee"
                  disabled={disabled}
                  onValueChange={(value) => update({ upfrontFeePence: value })}
                  suffix={VAT_SHORT_LABELS[draft.vatType]}
                  value={draft.upfrontFeePence}
                />
              </Field>
              <Field>
                <FieldLabel>Contract (weeks)</FieldLabel>
                <Input
                  disabled={disabled}
                  inputMode="numeric"
                  onChange={(event) => update({ contractLengthWeeks: event.target.value })}
                  type="number"
                  value={draft.contractLengthWeeks}
                />
              </Field>
              <Field>
                <FieldLabel>Notice (days)</FieldLabel>
                <Input
                  disabled={disabled}
                  inputMode="numeric"
                  onChange={(event) => update({ noticePeriodDays: event.target.value })}
                  type="number"
                  value={draft.noticePeriodDays}
                />
              </Field>
            </div>
            <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
              <span className="flex flex-col">
                <span className="font-medium text-sm">Sole selling rights</span>
                <span className="text-muted-foreground text-xs">
                  The proposal explains this in plain words.
                </span>
              </span>
              <Switch
                checked={draft.soleSellingRights}
                disabled={disabled}
                onCheckedChange={(checked) => update({ soleSellingRights: checked })}
              />
            </label>
            <SharedFields
              disabled={disabled}
              introMessage={draft.introMessage}
              noComparablesReason={draft.noComparablesReason}
              onIntroChange={(value) => update({ introMessage: value })}
              onReasonChange={(value) => update({ noComparablesReason: value })}
            />
          </CardPanel>
        </Card>

        {!disabled && (
          <div className="flex justify-end">
            <Button disabled={save.isPending || blocked} type="submit">
              <SaveIcon />
              {save.isPending ? "Saving" : "Save sales terms"}
            </Button>
          </div>
        )}
      </form>
    </div>
  )
}

interface LettingsDraft {
  low: number | null
  high: number | null
  recommended: number | null
  expectation: number | null
  rentFrequency: RentFrequency
  furnishing: Furnishing | null
  serviceLevel: LettingsServiceLevel | null
  feeType: FeeType | null
  feePercent: string
  feeFixedPence: number | null
  setupFeePence: number | null
  renewalFeePence: number | null
  inventoryFeePence: number | null
  vatType: VatType
  introMessage: string
  noComparablesReason: string
  valuerUserId: UserId | null
}

function lettingsDraftFrom(leg: LettingsLeg): LettingsDraft {
  const terms = leg.terms
  return {
    low: terms.lowRentPence,
    high: terms.highRentPence,
    recommended: terms.recommendedRentPence,
    expectation: terms.ownerExpectationPence,
    rentFrequency: terms.rentFrequency,
    furnishing: terms.recommendedFurnishing,
    serviceLevel: terms.proposedServiceLevel,
    feeType: terms.managementFeeType,
    feePercent:
      terms.managementFeeType === "percentage" && terms.managementFeeValue !== null
        ? String(terms.managementFeeValue)
        : "",
    feeFixedPence: terms.managementFeeType === "fixed" ? terms.managementFeeValue : null,
    setupFeePence: terms.setupFeePence,
    renewalFeePence: terms.renewalFeePence,
    inventoryFeePence: terms.inventoryFeePence,
    vatType: terms.vatType,
    introMessage: leg.introMessage ?? "",
    noComparablesReason: leg.noComparablesReason ?? "",
    valuerUserId: leg.valuerUserId,
  }
}

function LettingsLegForm({
  valuation,
  leg,
  workspace,
}: {
  valuation: Valuation
  leg: LettingsLeg
  workspace: Workspace | undefined
}): React.ReactElement {
  const [draft, setDraft] = useState<LettingsDraft>(() => lettingsDraftFrom(leg))
  const update = (patch: Partial<LettingsDraft>) =>
    setDraft((current) => ({ ...current, ...patch }))
  const disabled = LOCKED.has(leg.legStatus)
  const save = useValuationAction({
    valuationId: valuation.id,
    run: (client, input: LettingsDraft) =>
      client.ValuationUpdateLettingsLeg({
        valuationId: valuation.id,
        expectedVersion: valuation.version,
        terms: {
          lowRentPence: toPence(input.low),
          highRentPence: toPence(input.high),
          recommendedRentPence: toPence(input.recommended),
          ownerExpectationPence: toPence(input.expectation),
          rentFrequency: input.rentFrequency,
          recommendedFurnishing: input.furnishing,
          proposedServiceLevel: input.serviceLevel,
          managementFeeType: input.feeType,
          managementFeeValue:
            input.feeType === "fixed"
              ? input.feeFixedPence
              : input.feeType === "percentage"
                ? parseNumberOrNull(input.feePercent)
                : null,
          setupFeePence: toPence(input.setupFeePence),
          renewalFeePence: toPence(input.renewalFeePence),
          inventoryFeePence: toPence(input.inventoryFeePence),
          vatType: input.vatType,
        },
        introMessage: input.introMessage.trim() || null,
        noComparablesReason: input.noComparablesReason.trim() || null,
        valuerUserId: input.valuerUserId,
      }),
    successTitle: "Lettings terms saved",
  })
  const period = RENT_FREQUENCY_LABELS[draft.rentFrequency]
  const range = rangeProblem(draft.low, draft.recommended, draft.high)
  const blocked =
    feeProblem(draft.feeType, draft.feePercent, VALUATION_MONEY.managementFeeMaxPercent) !== null
  const dual = valuation.salesLeg !== null
  const salePence = valuation.salesLeg?.terms.recommendedAmountPence ?? null
  const liveAnnual = annualRentPence(draft.recommended, draft.rentFrequency)
  const liveYield = grossYieldBps(salePence, liveAnnual)

  return (
    <div className="flex flex-col gap-5">
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate(draft)
        }}
      >
        {dual && (
          <StatBand
            ariaLabel="Sell or let"
            items={[
              { id: "sale", label: "Recommended sale", value: formatPence(salePence) },
              {
                id: "annual",
                label: "Annual rent",
                value: formatPence(liveAnnual ?? leg.estimatedAnnualRentPence),
              },
              {
                id: "yield",
                label: "Gross yield",
                value: formatYield(liveYield ?? leg.estimatedGrossYieldBps),
                hint:
                  liveYield !== null && liveYield !== leg.estimatedGrossYieldBps
                    ? "Unsaved"
                    : undefined,
              },
            ]}
          />
        )}
        <Card>
          <LegHeader leg={leg} title="Lettings figures" />
          <CardPanel className="flex flex-col gap-4">
            <LegStatusNotes leg={leg} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>Valuer</FieldLabel>
                <AppraisalOptionSelect
                  aria-label="Lettings valuer"
                  clearLabel="Unassigned"
                  disabled={disabled}
                  onValueChange={(value) => update({ valuerUserId: value })}
                  options={staffOptions(workspace)}
                  placeholder="Unassigned"
                  value={draft.valuerUserId}
                />
              </Field>
              <Field>
                <FieldLabel>Rent quoted</FieldLabel>
                <AppraisalOptionSelect
                  aria-label="Rent frequency"
                  disabled={disabled}
                  onValueChange={(value) => {
                    if (value) update({ rentFrequency: value })
                  }}
                  options={optionsOf(RENT_FREQUENCY_LABELS, RentFrequency.literals)}
                  value={draft.rentFrequency}
                />
              </Field>
              <Field>
                <FieldLabel>Low rent</FieldLabel>
                <AppraisalPenceInput
                  aria-label="Low rent"
                  disabled={disabled}
                  onValueChange={(value) => update({ low: value })}
                  suffix={period.toLowerCase()}
                  value={draft.low}
                />
              </Field>
              <Field>
                <FieldLabel>High rent</FieldLabel>
                <AppraisalPenceInput
                  aria-label="High rent"
                  disabled={disabled}
                  onValueChange={(value) => update({ high: value })}
                  suffix={period.toLowerCase()}
                  value={draft.high}
                />
              </Field>
              <Field>
                <FieldLabel>Recommended rent</FieldLabel>
                <AppraisalPenceInput
                  aria-label="Recommended rent"
                  disabled={disabled}
                  onValueChange={(value) => update({ recommended: value })}
                  suffix={period.toLowerCase()}
                  value={draft.recommended}
                />
              </Field>
              <Field>
                <FieldLabel>Owner expects</FieldLabel>
                <AppraisalPenceInput
                  aria-label="Owner expectation"
                  disabled={disabled}
                  onValueChange={(value) => update({ expectation: value })}
                  suffix={period.toLowerCase()}
                  value={draft.expectation}
                />
              </Field>
              <Field>
                <FieldLabel>Recommended furnishing</FieldLabel>
                <AppraisalOptionSelect
                  aria-label="Furnishing"
                  clearLabel="Not set"
                  disabled={disabled}
                  onValueChange={(value) => update({ furnishing: value })}
                  options={optionsOf(FURNISHING_LABELS, Furnishing.literals)}
                  placeholder="Not set"
                  value={draft.furnishing}
                />
              </Field>
            </div>
            {range && <p className="text-warning-foreground text-sm">{range}</p>}
          </CardPanel>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Lettings terms</CardTitle>
            <CardDescription>
              Management fee up to {VALUATION_MONEY.managementFeeMaxPercent}%. A fixed fee is
              charged {period.toLowerCase()}.
            </CardDescription>
          </CardHeader>
          <CardPanel className="flex flex-col gap-4">
            <Field>
              <FieldLabel>Service level</FieldLabel>
              <AppraisalOptionSelect
                aria-label="Service level"
                clearLabel="Not set"
                disabled={disabled}
                onValueChange={(value) => update({ serviceLevel: value })}
                options={optionsOf(SERVICE_LEVEL_LABELS, LettingsServiceLevel.literals)}
                placeholder="Not set"
                value={draft.serviceLevel}
              />
            </Field>
            <FeeFields
              disabled={disabled}
              feeType={draft.feeType}
              fixedLabel={`Fee ${period.toLowerCase()}`}
              fixedPence={draft.feeFixedPence}
              onFeeTypeChange={(value) => update({ feeType: value })}
              onFixedPenceChange={(value) => update({ feeFixedPence: value })}
              onPercentChange={(value) => update({ feePercent: value })}
              onVatTypeChange={(value) => update({ vatType: value })}
              percent={draft.feePercent}
              percentMax={VALUATION_MONEY.managementFeeMaxPercent}
              vatType={draft.vatType}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel>Setup fee</FieldLabel>
                <AppraisalPenceInput
                  aria-label="Setup fee"
                  disabled={disabled}
                  onValueChange={(value) => update({ setupFeePence: value })}
                  suffix={VAT_SHORT_LABELS[draft.vatType]}
                  value={draft.setupFeePence}
                />
              </Field>
              <Field>
                <FieldLabel>Renewal fee</FieldLabel>
                <AppraisalPenceInput
                  aria-label="Renewal fee"
                  disabled={disabled}
                  onValueChange={(value) => update({ renewalFeePence: value })}
                  suffix={VAT_SHORT_LABELS[draft.vatType]}
                  value={draft.renewalFeePence}
                />
              </Field>
              <Field>
                <FieldLabel>Inventory fee</FieldLabel>
                <AppraisalPenceInput
                  aria-label="Inventory fee"
                  disabled={disabled}
                  onValueChange={(value) => update({ inventoryFeePence: value })}
                  suffix={VAT_SHORT_LABELS[draft.vatType]}
                  value={draft.inventoryFeePence}
                />
              </Field>
            </div>
            <SharedFields
              disabled={disabled}
              introMessage={draft.introMessage}
              noComparablesReason={draft.noComparablesReason}
              onIntroChange={(value) => update({ introMessage: value })}
              onReasonChange={(value) => update({ noComparablesReason: value })}
            />
          </CardPanel>
        </Card>

        {!disabled && (
          <div className="flex justify-end">
            <Button disabled={save.isPending || blocked} type="submit">
              <SaveIcon />
              {save.isPending ? "Saving" : "Save lettings terms"}
            </Button>
          </div>
        )}
      </form>
    </div>
  )
}

export function SalesLegTab({
  valuation,
  workspace,
}: {
  valuation: Valuation
  workspace: Workspace | undefined
}): React.ReactElement | null {
  const leg = valuation.salesLeg
  if (leg === null) return null
  return (
    <SalesLegForm
      key={`${leg.id}-${leg.updatedAt}`}
      leg={leg}
      valuation={valuation}
      workspace={workspace}
    />
  )
}

export function LettingsLegTab({
  valuation,
  workspace,
}: {
  valuation: Valuation
  workspace: Workspace | undefined
}): React.ReactElement | null {
  const leg = valuation.lettingsLeg
  if (leg === null) return null
  return (
    <LettingsLegForm
      key={`${leg.id}-${leg.updatedAt}`}
      leg={leg}
      valuation={valuation}
      workspace={workspace}
    />
  )
}
