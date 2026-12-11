import { useMutation, useQueryClient } from "@tanstack/react-query"
import { BanIcon, PlusIcon, RotateCcwIcon, SaveIcon, XIcon } from "lucide-react"
import type React from "react"
import { useState } from "react"

import {
  type ComparableCandidate,
  type ComparableEvidence,
  type IsoDate,
  type LegKind,
  type MarketTransactionId,
  type Postcode,
  PropertyType,
  RentFrequency,
  type SelectedComparableInput,
  type TransactionKind,
  type Valuation,
} from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { AppraisalPenceInput } from "@proply/ui/components/appraisal-pence-input"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@proply/ui/components/card"
import { Checkbox } from "@proply/ui/components/checkbox"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { SegmentedControl, SegmentedControlItem } from "@proply/ui/components/segmented-control"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatBand } from "@proply/ui/components/stat-band"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@proply/ui/components/table"

import { rpc } from "../../lib/rpc"
import { VALUATION_EVIDENCE, VALUATION_TEXT } from "./config"
import { summariseError, toastError, toastSuccess } from "./errors"
import { formatDate, formatPence, parseIntOrNull, toIsoDate, toPence, toPostcode } from "./format"
import {
  LEG_KIND_LABELS,
  MARKET_SOURCE_LABELS,
  PROPERTY_TYPE_LABELS,
  RENT_FREQUENCY_LABELS,
  optionsOf,
} from "./labels"
import { useComparables, useSuggestions, valuationKeys } from "./queries"

interface ManualComparable {
  kind: TransactionKind
  address: string
  postcode: Postcode
  propertyType: PropertyType | null
  bedrooms: number | null
  floorAreaSqFt: number | null
  amountPence: NonNullable<ReturnType<typeof toPence>>
  rentFrequency: RentFrequency | null
  transactedOn: IsoDate
}

interface SelectionDraft {
  key: string
  marketTransactionId: MarketTransactionId | null
  manual: ManualComparable | null
  address: string
  amountPence: number
  transactedOn: string
  sourceLabel: string
  adjustmentPence: number
  adjustmentReason: string
}

let manualSeed = 0
function nextManualKey(): string {
  manualSeed += 1
  return `manual-${manualSeed}`
}

function fromEvidence(item: ComparableEvidence): SelectionDraft {
  return {
    key: item.marketTransactionId ?? `evidence-${item.id}`,
    marketTransactionId: item.marketTransactionId,
    manual:
      item.marketTransactionId === null
        ? {
            kind: item.kind,
            address: item.address,
            postcode: item.postcode,
            propertyType: item.propertyType,
            bedrooms: item.bedrooms,
            floorAreaSqFt: item.floorAreaSqFt,
            amountPence: item.amountPence,
            rentFrequency: item.rentFrequency,
            transactedOn: item.transactedOn,
          }
        : null,
    address: item.address,
    amountPence: item.amountPence,
    transactedOn: item.transactedOn,
    sourceLabel: MARKET_SOURCE_LABELS[item.source],
    adjustmentPence: item.adjustmentPence,
    adjustmentReason: item.adjustmentReason ?? "",
  }
}

function fromCandidate(item: ComparableCandidate): SelectionDraft {
  return {
    key: item.marketTransactionId,
    marketTransactionId: item.marketTransactionId,
    manual: null,
    address: item.address,
    amountPence: item.amountPence,
    transactedOn: item.transactedOn,
    sourceLabel: MARKET_SOURCE_LABELS[item.source],
    adjustmentPence: 0,
    adjustmentReason: "",
  }
}

function toInput(selection: SelectionDraft): SelectedComparableInput {
  return {
    marketTransactionId: selection.marketTransactionId,
    manual: selection.manual,
    adjustmentPence: selection.adjustmentPence,
    adjustmentReason: selection.adjustmentReason.trim() || null,
  }
}

function adjustedRange(selections: ReadonlyArray<SelectionDraft>): string {
  if (selections.length === 0) return "No evidence"
  const values = selections.map((item) => item.amountPence + item.adjustmentPence)
  return `${formatPence(Math.min(...values))} to ${formatPence(Math.max(...values))}`
}

interface ManualDraft {
  address: string
  postcode: string
  propertyType: PropertyType | null
  bedrooms: string
  floorAreaSqFt: string
  amountPence: number | null
  rentFrequency: RentFrequency
  transactedOn: string
}

const EMPTY_MANUAL: ManualDraft = {
  address: "",
  postcode: "",
  propertyType: null,
  bedrooms: "",
  floorAreaSqFt: "",
  amountPence: null,
  rentFrequency: "monthly",
  transactedOn: "",
}

function ManualComparableForm({
  leg,
  onAdd,
}: {
  leg: LegKind
  onAdd: (selection: SelectionDraft) => void
}): React.ReactElement {
  const [draft, setDraft] = useState<ManualDraft>(EMPTY_MANUAL)
  const update = (patch: Partial<ManualDraft>) => setDraft((current) => ({ ...current, ...patch }))
  const postcode = toPostcode(draft.postcode)
  const amount = toPence(draft.amountPence)
  const date = toIsoDate(draft.transactedOn)
  const ready =
    draft.address.trim().length > 0 && postcode !== null && amount !== null && date !== null
  const add = () => {
    if (postcode === null || amount === null || date === null) return
    const kind: TransactionKind = leg === "sales" ? "sold" : "let"
    onAdd({
      key: nextManualKey(),
      marketTransactionId: null,
      manual: {
        kind,
        address: draft.address.trim(),
        postcode,
        propertyType: draft.propertyType,
        bedrooms: parseIntOrNull(draft.bedrooms),
        floorAreaSqFt: parseIntOrNull(draft.floorAreaSqFt),
        amountPence: amount,
        rentFrequency: leg === "lettings" ? draft.rentFrequency : null,
        transactedOn: date,
      },
      address: draft.address.trim(),
      amountPence: amount,
      transactedOn: date,
      sourceLabel: MARKET_SOURCE_LABELS.manual,
      adjustmentPence: 0,
      adjustmentReason: "",
    })
    setDraft(EMPTY_MANUAL)
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Add a comparable by hand</CardTitle>
        <CardDescription>For evidence you know that is not in the data.</CardDescription>
      </CardHeader>
      <CardPanel className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field className="sm:col-span-2">
            <FieldLabel>Address</FieldLabel>
            <Input
              maxLength={VALUATION_TEXT.shortMax}
              onChange={(event) => update({ address: event.target.value })}
              value={draft.address}
            />
          </Field>
          <Field>
            <FieldLabel>Postcode</FieldLabel>
            <Input
              autoCapitalize="characters"
              onChange={(event) => update({ postcode: event.target.value })}
              value={draft.postcode}
            />
          </Field>
          <Field>
            <FieldLabel>{leg === "sales" ? "Sold on" : "Let on"}</FieldLabel>
            <Input
              onChange={(event) => update({ transactedOn: event.target.value })}
              type="date"
              value={draft.transactedOn}
            />
          </Field>
          <Field>
            <FieldLabel>{leg === "sales" ? "Price" : "Rent"}</FieldLabel>
            <AppraisalPenceInput
              aria-label="Amount"
              onValueChange={(value) => update({ amountPence: value })}
              value={draft.amountPence}
            />
          </Field>
          {leg === "lettings" && (
            <Field>
              <FieldLabel>Rent period</FieldLabel>
              <AppraisalOptionSelect
                aria-label="Rent period"
                onValueChange={(value) => {
                  if (value) update({ rentFrequency: value })
                }}
                options={optionsOf(RENT_FREQUENCY_LABELS, RentFrequency.literals)}
                value={draft.rentFrequency}
              />
            </Field>
          )}
          <Field>
            <FieldLabel>Property type</FieldLabel>
            <AppraisalOptionSelect
              aria-label="Property type"
              clearLabel="Not known"
              onValueChange={(value) => update({ propertyType: value })}
              options={optionsOf(PROPERTY_TYPE_LABELS, PropertyType.literals)}
              placeholder="Not known"
              value={draft.propertyType}
            />
          </Field>
          <Field>
            <FieldLabel>Bedrooms</FieldLabel>
            <Input
              inputMode="numeric"
              onChange={(event) => update({ bedrooms: event.target.value })}
              type="number"
              value={draft.bedrooms}
            />
          </Field>
          <Field>
            <FieldLabel>Floor area (sq ft)</FieldLabel>
            <Input
              inputMode="numeric"
              onChange={(event) => update({ floorAreaSqFt: event.target.value })}
              type="number"
              value={draft.floorAreaSqFt}
            />
          </Field>
        </div>
        <div>
          <Button disabled={!ready} onClick={add} size="sm" type="button" variant="outline">
            <PlusIcon />
            Add comparable
          </Button>
        </div>
      </CardPanel>
    </Card>
  )
}

function ComparablesEditor({
  valuation,
  leg,
  initial,
}: {
  valuation: Valuation
  leg: LegKind
  initial: ReadonlyArray<ComparableEvidence>
}): React.ReactElement {
  const queryClient = useQueryClient()
  const suggestions = useSuggestions(valuation.id, leg)
  const [selections, setSelections] = useState<SelectionDraft[]>(() => initial.map(fromEvidence))
  const [excluded, setExcluded] = useState<
    ReadonlyArray<{ id: MarketTransactionId; address: string; reason: string }>
  >([])
  const [dirty, setDirty] = useState(false)

  const change = (next: SelectionDraft[]) => {
    setSelections(next)
    setDirty(true)
  }
  const selectedKeys = new Set(selections.map((item) => item.key))
  const excludedIds = new Set(excluded.map((item) => item.id))
  const candidates = (suggestions.data ?? []).filter(
    (item) => !excludedIds.has(item.marketTransactionId),
  )

  const save = useMutation({
    mutationFn: () =>
      rpc.agency((client) =>
        client.ValuationSetComparables({
          valuationId: valuation.id,
          leg,
          selections: selections.map(toInput),
        }),
      ),
    onSuccess: (evidence) => {
      queryClient.setQueryData(
        valuationKeys.comparables(valuation.id),
        (current: ReadonlyArray<ComparableEvidence> | undefined) => [
          ...(current ?? []).filter((item) => item.legKind !== leg),
          ...evidence,
        ],
      )
      void queryClient.invalidateQueries({ queryKey: valuationKeys.detail(valuation.id) })
      setDirty(false)
      toastSuccess(
        "Comparables saved",
        `${evidence.length} for the ${LEG_KIND_LABELS[leg].toLowerCase()} leg`,
      )
    },
    onError: (error) => toastError(error, "Could not save comparables"),
  })

  const updateSelection = (key: string, patch: Partial<SelectionDraft>) =>
    change(selections.map((item) => (item.key === key ? { ...item, ...patch } : item)))

  const short = selections.length < VALUATION_EVIDENCE.minComparablesPerLeg

  return (
    <div className="flex flex-col gap-5">
      <StatBand
        ariaLabel="Evidence summary"
        items={[
          {
            id: "selected",
            label: "Selected",
            value: selections.length,
            hint: `Minimum ${VALUATION_EVIDENCE.minComparablesPerLeg}`,
            meter: {
              filled: Math.min(selections.length, VALUATION_EVIDENCE.minComparablesPerLeg),
              total: VALUATION_EVIDENCE.minComparablesPerLeg,
              tone: short ? "warning" : "success",
            },
          },
          { id: "range", label: "Adjusted range", value: adjustedRange(selections) },
          {
            id: "report",
            label: "Shown in proposal",
            value: Math.min(selections.length, VALUATION_EVIDENCE.maxReportComparables),
          },
        ]}
      />
      {short && (
        <Alert variant="warning">
          <AlertTitle>Fewer than {VALUATION_EVIDENCE.minComparablesPerLeg} comparables</AlertTitle>
          <AlertDescription>
            Add more, or record a reason on the leg tab. Thin evidence needs manager approval.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Selected evidence</CardTitle>
          <CardDescription>
            Adjust for differences such as an extension or condition.
          </CardDescription>
          <CardAction>
            <Button disabled={!dirty || save.isPending} onClick={() => save.mutate()} size="sm">
              <SaveIcon />
              {save.isPending ? "Saving" : "Save"}
            </Button>
          </CardAction>
        </CardHeader>
        <CardPanel className="flex flex-col gap-3">
          {selections.length === 0 && (
            <p className="text-muted-foreground text-sm">Nothing selected yet.</p>
          )}
          {selections.map((item) => (
            <div className="flex flex-col gap-3 rounded-xl border p-3" key={item.key}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col">
                  <span className="truncate font-medium text-sm">{item.address}</span>
                  <span className="text-muted-foreground text-xs">
                    {formatPence(item.amountPence)} on {formatDate(item.transactedOn)},{" "}
                    {item.sourceLabel}
                  </span>
                </div>
                <Button
                  aria-label={`Remove ${item.address}`}
                  onClick={() => change(selections.filter((entry) => entry.key !== item.key))}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <XIcon />
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-end">
                <Field>
                  <FieldLabel>Adjustment</FieldLabel>
                  <AppraisalPenceInput
                    allowNegative
                    aria-label="Adjustment"
                    onValueChange={(value) =>
                      updateSelection(item.key, { adjustmentPence: value ?? 0 })
                    }
                    value={item.adjustmentPence}
                  />
                </Field>
                <Field>
                  <FieldLabel>Reason</FieldLabel>
                  <Input
                    maxLength={VALUATION_TEXT.shortMax}
                    onChange={(event) =>
                      updateSelection(item.key, { adjustmentReason: event.target.value })
                    }
                    placeholder="e.g. Extended kitchen"
                    value={item.adjustmentReason}
                  />
                </Field>
                <span className="pb-2 text-sm tabular-nums">
                  {formatPence(item.amountPence + item.adjustmentPence)}
                </span>
              </div>
            </div>
          ))}
        </CardPanel>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Suggested</CardTitle>
          <CardDescription>Ranked by type, bedrooms, distance and recency.</CardDescription>
        </CardHeader>
        <CardPanel>
          {suggestions.isPending && <Skeleton className="h-32 w-full" />}
          {suggestions.isError && (
            <p className="text-destructive-foreground text-sm">
              {summariseError(suggestions.error).description}
            </p>
          )}
          {suggestions.data && candidates.length === 0 && (
            <p className="text-muted-foreground text-sm">No suggestions nearby.</p>
          )}
          {candidates.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>Address</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Distance</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {candidates.map((item) => {
                  const checked = selectedKeys.has(item.marketTransactionId)
                  return (
                    <TableRow key={item.marketTransactionId}>
                      <TableCell>
                        <Checkbox
                          aria-label={`Select ${item.address}`}
                          checked={checked}
                          onCheckedChange={(next) =>
                            change(
                              next === true
                                ? [...selections, fromCandidate(item)]
                                : selections.filter(
                                    (entry) => entry.key !== item.marketTransactionId,
                                  ),
                            )
                          }
                        />
                      </TableCell>
                      <TableCell className="max-w-56 truncate">
                        {item.address}
                        <span className="block text-muted-foreground text-xs">{item.postcode}</span>
                      </TableCell>
                      <TableCell>
                        {item.propertyType ? PROPERTY_TYPE_LABELS[item.propertyType] : "Unknown"}
                        {item.bedrooms !== null ? `, ${item.bedrooms} bed` : ""}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatPence(item.amountPence)}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatDate(item.transactedOn)}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {item.distanceMetres === null ? "Unknown" : `${item.distanceMetres} m`}
                      </TableCell>
                      <TableCell>
                        <Badge variant={item.source === "agency_completed" ? "success" : "outline"}>
                          {MARKET_SOURCE_LABELS[item.source]}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Button
                          aria-label={`Exclude ${item.address}`}
                          onClick={() => {
                            setExcluded([
                              ...excluded,
                              { id: item.marketTransactionId, address: item.address, reason: "" },
                            ])
                            if (checked)
                              change(
                                selections.filter(
                                  (entry) => entry.key !== item.marketTransactionId,
                                ),
                              )
                          }}
                          size="xs"
                          variant="ghost"
                        >
                          <BanIcon />
                          Exclude
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardPanel>
      </Card>

      {excluded.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Excluded</CardTitle>
            <CardDescription>
              Hidden from suggestions for this session. A reason is optional.
            </CardDescription>
          </CardHeader>
          <CardPanel className="flex flex-col gap-2">
            {excluded.map((item) => (
              <div
                className="flex flex-col gap-2 rounded-lg border px-3 py-2 sm:flex-row sm:items-center"
                key={item.id}
              >
                <span className="min-w-0 flex-1 truncate text-sm">{item.address}</span>
                <Input
                  aria-label={`Reason for excluding ${item.address}`}
                  className="sm:w-64"
                  onChange={(event) =>
                    setExcluded(
                      excluded.map((entry) =>
                        entry.id === item.id ? { ...entry, reason: event.target.value } : entry,
                      ),
                    )
                  }
                  placeholder="Reason"
                  size="sm"
                  value={item.reason}
                />
                <Button
                  onClick={() => setExcluded(excluded.filter((entry) => entry.id !== item.id))}
                  size="xs"
                  variant="ghost"
                >
                  <RotateCcwIcon />
                  Restore
                </Button>
              </div>
            ))}
          </CardPanel>
        </Card>
      )}

      <ManualComparableForm leg={leg} onAdd={(selection) => change([...selections, selection])} />
    </div>
  )
}

export function ComparablesTab({ valuation }: { valuation: Valuation }): React.ReactElement {
  const legs = [valuation.salesLeg, valuation.lettingsLeg]
    .filter((leg) => leg !== null)
    .map((leg) => leg.kind)
  const [legChoice, setLegChoice] = useState<LegKind | null>(null)
  const leg = legChoice ?? legs[0] ?? "sales"
  const evidence = useComparables(valuation.id)

  return (
    <div className="flex flex-col gap-5">
      {legs.length > 1 && (
        <SegmentedControl className="w-fit">
          {legs.map((kind) => (
            <SegmentedControlItem
              aria-pressed={leg === kind}
              data-pressed={leg === kind ? "" : undefined}
              key={kind}
              onClick={() => setLegChoice(kind)}
              type="button"
            >
              {LEG_KIND_LABELS[kind]}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      )}
      {evidence.isPending && <Skeleton className="h-48 w-full rounded-xl" />}
      {evidence.isError && (
        <Alert variant="error">
          <AlertTitle>{summariseError(evidence.error).title}</AlertTitle>
          <AlertDescription>{summariseError(evidence.error).description}</AlertDescription>
        </Alert>
      )}
      {evidence.data && (
        <ComparablesEditor
          initial={evidence.data.filter((item) => item.legKind === leg)}
          key={leg}
          leg={leg}
          valuation={valuation}
        />
      )}
    </div>
  )
}
