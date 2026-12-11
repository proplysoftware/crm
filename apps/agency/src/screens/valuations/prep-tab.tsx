import { useMutation, useQueryClient } from "@tanstack/react-query"
import { MessageSquareWarningIcon, PhoneIcon, RefreshCwIcon } from "lucide-react"
import type React from "react"
import { useState } from "react"

import {
  EpcBand,
  type EpcFacts,
  type PlanningFacts,
  type PropertyIntelligence,
  type Valuation,
  type ValuationPrep,
} from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { AppraisalDefinitionList } from "@proply/ui/components/appraisal-definition-list"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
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
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@proply/ui/components/dialog"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatBand } from "@proply/ui/components/stat-band"
import { StatusPill } from "@proply/ui/components/status-dot"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@proply/ui/components/table"

import { rpc } from "../../lib/rpc"
import { summariseError, toastError, toastSuccess } from "./errors"
import { formatDate, formatDateTime, formatPence, parseIntOrNull, toIsoDate } from "./format"
import {
  EPC_BAND_LABELS,
  INSTRUCTION_STATUS_LABELS,
  LEG_KIND_LABELS,
  MARKET_SOURCE_LABELS,
  OUTCOME_META,
  PACK_BLOCK_LABELS,
  PROPERTY_TYPE_LABELS,
  SUBJECT_ROLE_LABELS,
  VALUATION_TYPE_LABELS,
  optionsOf,
} from "./labels"
import { QuestionnaireAnswers } from "./questionnaire-answers"
import { usePrep } from "./queries"

type Correction = "epc" | "planning" | "council_tax"

const PLANNING_FLAGS: ReadonlyArray<{ key: keyof PlanningFacts; label: string }> = [
  { key: "conservationArea", label: "Conservation area" },
  { key: "listedBuildingNearby", label: "Listed building" },
  { key: "article4", label: "Article 4 direction" },
  { key: "treePreservationZone", label: "Tree preservation" },
  { key: "floodRiskZone", label: "Flood risk zone" },
  { key: "greenBelt", label: "Green belt" },
]

const COUNCIL_TAX_BANDS = ["A", "B", "C", "D", "E", "F", "G", "H", "I"] as const

function provenanceMeta(
  source: {
    provider: string
    fetchedAt: string
    attribution: string | null
    manual: boolean
  } | null,
) {
  if (!source) return "No data source"
  const origin = source.manual ? "Corrected by staff" : source.provider
  return `${origin}, ${formatDateTime(source.fetchedAt)}${source.attribution ? `. ${source.attribution}` : ""}`
}

function IntelligenceCard({
  intelligence,
  propertyId,
  onCorrect,
}: {
  intelligence: PropertyIntelligence | null
  propertyId: Valuation["property"]["id"]
  onCorrect: (kind: Correction) => void
}): React.ReactElement {
  const queryClient = useQueryClient()
  const refresh = useMutation({
    mutationFn: () => rpc.agency((client) => client.PropertyRefreshIntelligence({ propertyId })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["valuation"] })
      void queryClient.invalidateQueries({ queryKey: ["property", propertyId] })
      toastSuccess("Property data refreshed")
    },
    onError: (error) => toastError(error, "Could not refresh"),
  })
  const epc = intelligence?.epc ?? null
  const planning = intelligence?.planning ?? null
  const broadband = intelligence?.broadband ?? null
  const lastSale = intelligence?.lastSale ?? null
  const councilTax = intelligence?.councilTaxBand ?? null
  const correctButton = (kind: Correction) => (
    <Button onClick={() => onCorrect(kind)} size="xs" variant="ghost">
      <MessageSquareWarningIcon />
      Tell us if wrong
    </Button>
  )
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">What we know</CardTitle>
        <CardDescription>Each value shows where it came from.</CardDescription>
        <CardAction>
          <Button
            disabled={refresh.isPending}
            onClick={() => refresh.mutate()}
            size="sm"
            variant="outline"
          >
            <RefreshCwIcon />
            {refresh.isPending ? "Refreshing" : "Refresh"}
          </Button>
        </CardAction>
      </CardHeader>
      <CardPanel>
        <AppraisalDefinitionList
          emptyValue="Not known"
          items={[
            {
              id: "epc",
              label: "EPC",
              value: epc?.value
                ? `Band ${epc.value.band} (${epc.value.currentRating})${epc.value.expiresOn ? `, expires ${formatDate(epc.value.expiresOn)}` : ""}`
                : null,
              meta: provenanceMeta(epc),
              action: correctButton("epc"),
            },
            {
              id: "planning",
              label: "Planning",
              value: planning?.value
                ? PLANNING_FLAGS.filter((item) => planning.value?.[item.key] === true)
                    .map((item) => item.label)
                    .join(", ") || "No constraints found"
                : null,
              meta: provenanceMeta(planning),
              action: correctButton("planning"),
            },
            {
              id: "council",
              label: "Council tax band",
              value: councilTax?.value ?? null,
              meta: provenanceMeta(councilTax),
              action: correctButton("council_tax"),
            },
            {
              id: "broadband",
              label: "Broadband",
              value: broadband?.value
                ? `${broadband.value.maxDownloadMbps ?? "Unknown"} Mbps${broadband.value.gigabitAvailable ? ", gigabit available" : ""}`
                : null,
              meta: provenanceMeta(broadband),
            },
            {
              id: "lastSale",
              label: "Last sale",
              value: lastSale?.value
                ? `${formatPence(lastSale.value.amountPence)} on ${formatDate(lastSale.value.transactedOn)}`
                : null,
              meta: provenanceMeta(lastSale),
            },
          ]}
        />
      </CardPanel>
    </Card>
  )
}

function CorrectionDialog({
  kind,
  intelligence,
  propertyId,
  onClose,
}: {
  kind: Correction
  intelligence: PropertyIntelligence | null
  propertyId: Valuation["property"]["id"]
  onClose: () => void
}): React.ReactElement {
  const queryClient = useQueryClient()
  const currentEpc = intelligence?.epc?.value ?? null
  const currentPlanning = intelligence?.planning?.value ?? null
  const [band, setBand] = useState<EpcBand | null>(currentEpc?.band ?? null)
  const [rating, setRating] = useState(currentEpc ? String(currentEpc.currentRating) : "")
  const [expires, setExpires] = useState(currentEpc?.expiresOn ?? "")
  const [planning, setPlanning] = useState<PlanningFacts>(
    currentPlanning ?? {
      conservationArea: null,
      listedBuildingNearby: null,
      article4: null,
      treePreservationZone: null,
      floodRiskZone: null,
      greenBelt: null,
    },
  )
  const [councilTax, setCouncilTax] = useState<string | null>(
    intelligence?.councilTaxBand?.value ?? null,
  )

  const correct = useMutation({
    mutationFn: () => {
      if (kind === "epc") {
        const currentRating = parseIntOrNull(rating)
        const epc: EpcFacts | null =
          band === null || currentRating === null
            ? null
            : {
                band,
                currentRating,
                potentialRating: currentEpc?.potentialRating ?? null,
                certificateNumber: currentEpc?.certificateNumber ?? null,
                lodgedOn: currentEpc?.lodgedOn ?? null,
                expiresOn: toIsoDate(expires),
                floorAreaSqM: currentEpc?.floorAreaSqM ?? null,
              }
        return rpc.agency((client) => client.PropertyCorrectIntelligence({ propertyId, epc }))
      }
      if (kind === "planning") {
        return rpc.agency((client) => client.PropertyCorrectIntelligence({ propertyId, planning }))
      }
      return rpc.agency((client) =>
        client.PropertyCorrectIntelligence({ propertyId, councilTaxBand: councilTax }),
      )
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["valuation"] })
      void queryClient.invalidateQueries({ queryKey: ["property", propertyId] })
      toastSuccess("Correction saved", "Your value now wins over provider data.")
      onClose()
    },
    onError: (error) => toastError(error, "Could not save the correction"),
  })

  const triState = [
    { value: "yes", label: "Yes" },
    { value: "no", label: "No" },
  ] as const

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      open
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Correct this information</DialogTitle>
          <DialogDescription>
            Corrections are marked as staff entered until cleared.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="flex flex-col gap-4">
          {kind === "epc" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel>Band</FieldLabel>
                <AppraisalOptionSelect
                  aria-label="EPC band"
                  clearLabel="No EPC"
                  onValueChange={setBand}
                  options={optionsOf(EPC_BAND_LABELS, EpcBand.literals)}
                  value={band}
                />
              </Field>
              <Field>
                <FieldLabel>Rating</FieldLabel>
                <Input
                  inputMode="numeric"
                  onChange={(event) => setRating(event.target.value)}
                  type="number"
                  value={rating}
                />
              </Field>
              <Field>
                <FieldLabel>Expires</FieldLabel>
                <Input
                  onChange={(event) => setExpires(event.target.value)}
                  type="date"
                  value={expires}
                />
              </Field>
            </div>
          )}
          {kind === "planning" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {PLANNING_FLAGS.map((item) => (
                <Field key={item.key}>
                  <FieldLabel>{item.label}</FieldLabel>
                  <AppraisalOptionSelect
                    aria-label={item.label}
                    clearLabel="Unknown"
                    onValueChange={(value) =>
                      setPlanning({
                        ...planning,
                        [item.key]: value === null ? null : value === "yes",
                      })
                    }
                    options={triState}
                    placeholder="Unknown"
                    value={planning[item.key] === null ? null : planning[item.key] ? "yes" : "no"}
                  />
                </Field>
              ))}
            </div>
          )}
          {kind === "council_tax" && (
            <Field>
              <FieldLabel>Council tax band</FieldLabel>
              <AppraisalOptionSelect
                aria-label="Council tax band"
                clearLabel="Not known"
                onValueChange={setCouncilTax}
                options={COUNCIL_TAX_BANDS.map((value) => ({ value, label: value }))}
                value={councilTax}
              />
            </Field>
          )}
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button disabled={correct.isPending} onClick={() => correct.mutate()}>
            Save correction
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}

function OwnersCard({ prep }: { prep: ValuationPrep }): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Owners</CardTitle>
        <CardDescription>Contact details and marketing consent.</CardDescription>
      </CardHeader>
      <CardPanel className="flex flex-col gap-2">
        {prep.owners.length === 0 && (
          <p className="text-muted-foreground text-sm">No owners recorded.</p>
        )}
        {prep.owners.map((owner) => (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5"
            key={owner.party.id}
          >
            <div className="flex min-w-0 flex-col">
              <span className="font-medium text-sm">{owner.party.displayName}</span>
              <span className="text-muted-foreground text-xs">
                {SUBJECT_ROLE_LABELS[owner.role]}
                {owner.sharePercent !== null ? `, ${owner.sharePercent}% share` : ""}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {owner.party.phone && (
                <Button
                  render={<a href={`tel:${owner.party.phone}`} />}
                  size="xs"
                  variant="outline"
                >
                  <PhoneIcon />
                  {owner.party.phone}
                </Button>
              )}
              {owner.party.email && (
                <Button
                  render={<a href={`mailto:${owner.party.email}`} />}
                  size="xs"
                  variant="ghost"
                >
                  {owner.party.email}
                </Button>
              )}
              <Badge variant={owner.party.marketingConsent ? "success" : "outline"}>
                {owner.party.marketingConsent ? "Marketing ok" : "No marketing"}
              </Badge>
            </div>
          </div>
        ))}
      </CardPanel>
    </Card>
  )
}

function ComparablesCard({ prep }: { prep: ValuationPrep }): React.ReactElement {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Suggested comparables</CardTitle>
        <CardDescription>
          Nearby sales and lets ranked by similarity. Pick them on the Comparables tab.
        </CardDescription>
      </CardHeader>
      <CardPanel>
        {prep.suggestedComparables.length === 0 ? (
          <p className="text-muted-foreground text-sm">No candidates found nearby.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Address</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Source</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {prep.suggestedComparables.map((item) => (
                <TableRow key={item.marketTransactionId}>
                  <TableCell className="max-w-64 truncate">{item.address}</TableCell>
                  <TableCell>
                    {item.propertyType ? PROPERTY_TYPE_LABELS[item.propertyType] : "Unknown"}
                    {item.bedrooms !== null ? `, ${item.bedrooms} bed` : ""}
                  </TableCell>
                  <TableCell className="tabular-nums">{formatPence(item.amountPence)}</TableCell>
                  <TableCell className="tabular-nums">{formatDate(item.transactedOn)}</TableCell>
                  <TableCell>{MARKET_SOURCE_LABELS[item.source]}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardPanel>
    </Card>
  )
}

function HistoryCard({ prep }: { prep: ValuationPrep }): React.ReactElement {
  const { pastValuations, pastInstructions } = prep.history
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Property history</CardTitle>
        <CardDescription>Earlier valuations and instructions in Proply.</CardDescription>
      </CardHeader>
      <CardPanel className="flex flex-col gap-3">
        {pastValuations.length === 0 && pastInstructions.length === 0 && (
          <p className="text-muted-foreground text-sm">No earlier history.</p>
        )}
        {pastValuations.map((item) => (
          <div
            className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
            key={item.id}
          >
            <span className="flex flex-col">
              <span className="font-mono text-xs">{item.reference}</span>
              <span className="text-muted-foreground text-xs">
                {VALUATION_TYPE_LABELS[item.valuationType]} valuation, {formatDate(item.createdAt)}
              </span>
            </span>
            <StatusPill
              label={OUTCOME_META[item.overallOutcome].label}
              tone={OUTCOME_META[item.overallOutcome].tone}
            />
          </div>
        ))}
        {pastInstructions.map((item) => (
          <div
            className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
            key={item.id}
          >
            <span className="flex flex-col">
              <span className="font-mono text-xs">{item.reference}</span>
              <span className="text-muted-foreground text-xs">
                {LEG_KIND_LABELS[item.kind]} instruction, {formatDate(item.createdAt)}
              </span>
            </span>
            <Badge variant="outline">{INSTRUCTION_STATUS_LABELS[item.status]}</Badge>
          </div>
        ))}
      </CardPanel>
    </Card>
  )
}

export function PrepTab({ valuation }: { valuation: Valuation }): React.ReactElement {
  const prep = usePrep(valuation.id)
  const [correction, setCorrection] = useState<Correction | null>(null)

  if (prep.isPending) return <Skeleton className="h-64 w-full rounded-xl" />
  if (prep.isError) {
    const summary = summariseError(prep.error)
    return (
      <Alert variant="error">
        <AlertTitle>{summary.title}</AlertTitle>
        <AlertDescription>{summary.description}</AlertDescription>
      </Alert>
    )
  }
  const data = prep.data
  const pack = data.pack
  return (
    <div className="flex flex-col gap-5">
      <OwnersCard prep={data} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Pack engagement</CardTitle>
          <CardDescription>
            {pack ? `Pack version ${pack.version}` : "No pack sent."}
          </CardDescription>
        </CardHeader>
        {pack && (
          <CardPanel className="flex flex-col gap-4">
            <StatBand
              ariaLabel="Pack engagement summary"
              items={[
                { id: "opens", label: "Opens", value: pack.viewCount },
                { id: "sections", label: "Sections read", value: pack.sectionsViewed.length },
                {
                  id: "answers",
                  label: "Answers",
                  value: pack.questionnaireCompletedAt ? "In" : "Not yet",
                },
                { id: "uploads", label: "Uploads", value: pack.uploadedDocumentNames.length },
              ]}
            />
            {pack.sectionsViewed.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {pack.sectionsViewed.map((block) => (
                  <Badge key={block} variant="secondary">
                    {PACK_BLOCK_LABELS[block]}
                  </Badge>
                ))}
              </div>
            )}
            {pack.questionnaire && <QuestionnaireAnswers answers={pack.questionnaire} />}
            {pack.uploadedDocumentNames.length > 0 && (
              <p className="text-muted-foreground text-sm">
                Uploaded: {pack.uploadedDocumentNames.join(", ")}
              </p>
            )}
          </CardPanel>
        )}
      </Card>
      <IntelligenceCard
        intelligence={data.intelligence}
        onCorrect={setCorrection}
        propertyId={valuation.property.id}
      />
      <ComparablesCard prep={data} />
      <HistoryCard prep={data} />
      {correction && (
        <CorrectionDialog
          intelligence={data.intelligence}
          kind={correction}
          onClose={() => setCorrection(null)}
          propertyId={valuation.property.id}
        />
      )}
    </div>
  )
}
