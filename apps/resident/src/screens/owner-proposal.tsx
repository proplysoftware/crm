import { AlertTriangleIcon, PrinterIcon, SendIcon } from "lucide-react"
import { useState } from "react"
import type React from "react"

import type {
  ComparableEvidence,
  LegKind,
  LettingsTerms,
  OwnerResponse,
  PublicReport,
  PublicToken,
  ReportLegContent,
  SalesTerms,
  SellVsLet,
} from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { OwnerChoiceGroup, type OwnerChoiceOption } from "@proply/ui/components/owner-choice"
import {
  OwnerFact,
  OwnerFactList,
  OwnerFigure,
  OwnerStat,
  OwnerStatGrid,
} from "@proply/ui/components/owner-data"
import {
  OwnerContact,
  OwnerPage,
  OwnerProse,
  OwnerSection,
  OwnerSubsection,
} from "@proply/ui/components/owner-page"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@proply/ui/components/table"
import { Textarea } from "@proply/ui/components/textarea"

import { decodeToken, describeFailure, usePublicReport, useRespondToReport } from "../lib/owner-api"
import { OWNER_FORM, OWNER_UNITS } from "../lib/owner-config"
import {
  formatAddress,
  formatBasisPoints,
  formatCalendarDate,
  formatDateTimeDay,
  formatDistance,
  formatPence,
  formatPenceRange,
  formatPercent,
  formatPeriod,
  formatRent,
  joinNames,
  LEG_TITLE,
  MARKET_SOURCE_LABEL,
  OWNER_RESPONSE,
  OWNER_RESPONSE_ORDER,
  PRICE_QUALIFIER_LABEL,
  PRICE_QUALIFIER_REASON,
  PROPERTY_TYPE_LABEL,
  RENT_FREQUENCY_LABEL,
  SALES_AGENCY_TYPE,
  SERVICE_LEVEL,
  SERVICE_LEVEL_ORDER,
  SOLE_SELLING_RIGHTS_EXPLANATION,
  withVat,
  withVatPence,
} from "../lib/owner-format"
import {
  AttributionList,
  InactiveRedirect,
  OwnerFailureView,
  OwnerLoading,
  useDocumentTitle,
} from "./owner-common"

const RESPONSE_OPTIONS: ReadonlyArray<OwnerChoiceOption<OwnerResponse>> = OWNER_RESPONSE_ORDER.map(
  (value) => ({ value, label: OWNER_RESPONSE[value].label }),
)

const RESPOND_HEADING: Record<LegKind, string> = {
  sales: "Selling your home",
  lettings: "Letting your home",
}

function amountFor(leg: ReportLegContent, pence: number): string {
  return leg.kind === "lettings" ? formatRent(pence, leg.rentFrequency) : formatPence(pence)
}

function rangeFor(leg: ReportLegContent): string | null {
  const range = formatPenceRange(leg.lowAmountPence, leg.highAmountPence)
  if (range === null) return null
  return leg.kind === "lettings" && leg.rentFrequency !== null
    ? `Range ${range} ${RENT_FREQUENCY_LABEL[leg.rentFrequency]}`
    : `Range ${range}`
}

function ownerExpectationOf(leg: ReportLegContent): number | null {
  if (leg.kind === "sales") return leg.salesTerms?.ownerExpectationPence ?? null
  return leg.lettingsTerms?.ownerExpectationPence ?? null
}

function legNoun(leg: ReportLegContent): { readonly figure: string; readonly audience: string } {
  return leg.kind === "sales"
    ? { figure: "price", audience: "buyers" }
    : { figure: "rent", audience: "tenants" }
}

function marketingTitle(legs: ReadonlyArray<ReportLegContent>): string {
  const kinds = new Set(legs.map((leg) => leg.kind))
  if (kinds.has("sales") && kinds.has("lettings")) return "How we'll sell or let your home"
  return kinds.has("lettings") ? "How we'll let your home" : "How we'll sell your home"
}

export interface OwnerProposalScreenProps {
  token: string
}

export function OwnerProposalScreen({ token }: OwnerProposalScreenProps): React.ReactElement {
  const decoded = decodeToken(token)
  if (decoded === null) {
    return (
      <OwnerFailureView failure={{ state: "not_found" }} linkKind="proposal" onRetry={() => {}} />
    )
  }
  return <ReportLoader token={decoded} />
}

interface ReportLoaderProps {
  token: PublicToken
}

function ReportLoader({ token }: ReportLoaderProps): React.ReactElement {
  const query = usePublicReport(token)
  useDocumentTitle(
    query.data ? `Your valuation proposal from ${query.data.brandName}` : "Your valuation proposal",
  )
  if (query.isPending) return <OwnerLoading />
  if (query.isError) {
    const failure = describeFailure(query.error)
    if (
      failure.state === "inactive" &&
      failure.redirectToken !== null &&
      failure.redirectToken !== token
    ) {
      return <InactiveRedirect to="/proposal/$token" token={failure.redirectToken} />
    }
    return (
      <OwnerFailureView
        failure={failure}
        linkKind="proposal"
        onRetry={() => {
          void query.refetch()
        }}
      />
    )
  }
  return <ReportView report={query.data} />
}

interface ReportProps {
  report: PublicReport
}

function ReportView({ report }: ReportProps): React.ReactElement {
  const multi = report.legs.length > 1
  const lettingsLeg = report.legs.find((leg) => leg.kind === "lettings")
  const blockers = lettingsLeg?.beforeYouCanLet ?? []
  const hasEvidence = report.legs.some((leg) => leg.comparables.length > 0)
  return (
    <OwnerPage
      brandLogoUrl={report.brandLogoUrl}
      brandName={report.brandName}
      footer={<ReportFooter report={report} />}
      headerAction={
        <Button onClick={() => window.print()} size="sm" variant="outline">
          <PrinterIcon aria-hidden="true" />
          Print or save
        </Button>
      }
    >
      <CoverBlock report={report} />
      <RecommendationBlock report={report} />
      {hasEvidence ? <EvidenceBlock report={report} /> : null}
      {hasEvidence || report.attributions.length > 0 ? <LocalMarketBlock report={report} /> : null}
      {report.marketingPlanCopy.trim().length > 0 ? (
        <OwnerSection eyebrow="Marketing plan" title={marketingTitle(report.legs)}>
          <OwnerProse text={report.marketingPlanCopy} />
        </OwnerSection>
      ) : null}
      {blockers.length > 0 ? <BeforeYouCanLetBlock items={blockers} /> : null}
      <FeesBlock report={report} />
      {report.mode === "combined" && report.sellVsLet !== null ? (
        <SellVsLetBlock comparison={report.sellVsLet} />
      ) : null}
      <OwnerSection
        description={
          multi
            ? "Let us know for each option. You can add a message if you like."
            : "Let us know what you think. You can add a message if you like."
        }
        eyebrow="Next steps"
        title="What would you like to do?"
      >
        <div className="flex flex-col gap-6 print:hidden">
          {report.legs.map((leg) => (
            <LegResponse
              heading={multi ? RESPOND_HEADING[leg.kind] : null}
              key={`${leg.kind}-${leg.ownerResponse ?? "open"}-${leg.ownerRespondedAt ?? ""}`}
              leg={leg}
              token={report.token}
            />
          ))}
        </div>
        {report.branchPhone !== null || report.branchEmail !== null ? (
          <OwnerSubsection title="Prefer to talk?">
            <OwnerContact email={report.branchEmail} phone={report.branchPhone} />
          </OwnerSubsection>
        ) : null}
      </OwnerSection>
    </OwnerPage>
  )
}

function ReportFooter({ report }: ReportProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-3 border-t pt-6">
      <p className="font-medium text-foreground">{report.brandName}</p>
      <OwnerContact
        className="print:hidden"
        email={report.branchEmail}
        phone={report.branchPhone}
      />
      <p>
        Version {report.versionNumber}, published {formatDateTimeDay(report.publishedAt)}.
      </p>
      <p>This proposal is for you only. Please don't share the link.</p>
    </div>
  )
}

function CoverBlock({ report }: ReportProps): React.ReactElement {
  const letters = [
    ...new Set(
      report.legs
        .map((leg) => leg.introMessage?.trim() ?? "")
        .filter((message) => message.length > 0),
    ),
  ]
  const signedBy = joinNames(report.valuerNames)
  return (
    <OwnerSection
      description={formatAddress(report.address)}
      eyebrow="Your valuation proposal"
      headingLevel={1}
      title={report.address.line1}
    >
      <OwnerFactList>
        <OwnerFact label="Prepared for" value={report.ownerName} />
        {signedBy.length > 0 ? <OwnerFact label="Prepared by" value={signedBy} /> : null}
        <OwnerFact
          detail={`Version ${report.versionNumber}`}
          label="Date"
          value={formatDateTimeDay(report.publishedAt)}
        />
      </OwnerFactList>
      {letters.length > 0 ? (
        <div className="flex flex-col gap-3 rounded-xl border bg-background p-5 print:border-0 print:p-0">
          <p className="font-medium">Dear {report.ownerName},</p>
          {letters.map((letter) => (
            <OwnerProse key={letter} text={letter} />
          ))}
          {signedBy.length > 0 ? <p className="font-medium">{signedBy}</p> : null}
        </div>
      ) : null}
    </OwnerSection>
  )
}

function expectationNote(leg: ReportLegContent): string | null {
  const expectation = ownerExpectationOf(leg)
  const recommended = leg.recommendedAmountPence
  if (expectation === null || recommended === null || expectation === recommended) return null
  const nouns = legNoun(leg)
  const hoped = amountFor(leg, expectation)
  return expectation > recommended
    ? `You told us you hoped for ${hoped}. The evidence below supports ${amountFor(leg, recommended)}. A ${nouns.figure} in line with the evidence gives you the best chance of strong interest from ${nouns.audience} early on.`
    : `You told us you hoped for ${hoped}. The evidence below supports a higher ${nouns.figure} of ${amountFor(leg, recommended)}.`
}

function RecommendationBlock({ report }: ReportProps): React.ReactElement | null {
  const legs = report.legs.filter((leg) => leg.recommendedAmountPence !== null)
  if (legs.length === 0) return null
  const multi = legs.length > 1
  const only = legs[0]
  const title =
    multi || only === undefined
      ? "What we recommend"
      : only.kind === "sales"
        ? "Our recommended price"
        : "Our recommended rent"
  return (
    <OwnerSection eyebrow="Our recommendation" title={title}>
      <div className={multi ? "grid grid-cols-1 gap-3 md:grid-cols-2" : "flex flex-col gap-3"}>
        {legs.map((leg) => {
          const qualifier =
            leg.priceQualifier === null ? null : PRICE_QUALIFIER_LABEL[leg.priceQualifier]
          const reason =
            leg.priceQualifier === null ? null : PRICE_QUALIFIER_REASON[leg.priceQualifier]
          const note = expectationNote(leg)
          return (
            <OwnerFigure
              key={leg.kind}
              label={leg.kind === "sales" ? "Recommended price" : "Recommended rent"}
              qualifier={qualifier}
              range={rangeFor(leg)}
              value={
                leg.recommendedAmountPence === null
                  ? ""
                  : amountFor(leg, leg.recommendedAmountPence)
              }
            >
              {reason !== null ? <p className="text-muted-foreground text-sm">{reason}</p> : null}
              {note !== null ? <p className="text-sm">{note}</p> : null}
            </OwnerFigure>
          )
        })}
      </div>
    </OwnerSection>
  )
}

function comparableSource(comparable: ComparableEvidence): string {
  if (comparable.attribution !== null) return comparable.attribution
  if (comparable.source === "provider" && comparable.providerName !== null)
    return comparable.providerName
  return MARKET_SOURCE_LABEL[comparable.source]
}

function signedPence(pence: number): string {
  if (pence === 0) return "None"
  return pence > 0 ? `+${formatPence(pence)}` : `−${formatPence(Math.abs(pence))}`
}

interface EvidenceTableProps {
  leg: ReportLegContent
}

function EvidenceTable({ leg }: EvidenceTableProps): React.ReactElement {
  const noun = leg.kind === "sales" ? "sales" : "lets"
  return (
    <Table className="min-w-xl">
      <TableCaption className="sr-only">Comparable {noun} with adjustments</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Property</TableHead>
          <TableHead scope="col">Date</TableHead>
          <TableHead className="text-right" scope="col">
            {leg.kind === "sales" ? "Sold for" : "Let for"}
          </TableHead>
          <TableHead className="text-right" scope="col">
            Adjustment
          </TableHead>
          <TableHead className="text-right" scope="col">
            Adjusted
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {leg.comparables.map((comparable) => (
          <TableRow className="align-top print:break-inside-avoid" key={comparable.id}>
            <TableCell className="whitespace-normal">
              <div className="flex min-w-48 flex-col gap-1">
                <span className="font-medium">
                  {comparable.address}, {comparable.postcode}
                </span>
                <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground text-xs">
                  {comparable.propertyType !== null ? (
                    <span>{PROPERTY_TYPE_LABEL[comparable.propertyType]}</span>
                  ) : null}
                  {comparable.bedrooms !== null ? <span>{comparable.bedrooms} bed</span> : null}
                  {comparable.floorAreaSqFt !== null ? (
                    <span>{comparable.floorAreaSqFt} sq ft</span>
                  ) : null}
                  {comparable.distanceMetres !== null ? (
                    <span>{formatDistance(comparable.distanceMetres)} away</span>
                  ) : null}
                </span>
                <span className="text-muted-foreground text-xs">
                  Source: {comparableSource(comparable)}
                </span>
              </div>
            </TableCell>
            <TableCell>{formatCalendarDate(comparable.transactedOn)}</TableCell>
            <TableCell className="text-right tabular-nums">
              {comparable.rentFrequency !== null
                ? formatRent(comparable.amountPence, comparable.rentFrequency)
                : formatPence(comparable.amountPence)}
            </TableCell>
            <TableCell className="whitespace-normal text-right tabular-nums">
              <div className="flex flex-col items-end gap-0.5">
                <span>{signedPence(comparable.adjustmentPence)}</span>
                {comparable.adjustmentReason !== null ? (
                  <span className="max-w-40 text-muted-foreground text-xs">
                    {comparable.adjustmentReason}
                  </span>
                ) : null}
              </div>
            </TableCell>
            <TableCell className="text-right font-medium tabular-nums">
              {formatPence(Math.max(0, comparable.amountPence + comparable.adjustmentPence))}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function EvidenceBlock({ report }: ReportProps): React.ReactElement {
  const legs = report.legs.filter((leg) => leg.comparables.length > 0)
  const multi = legs.length > 1
  return (
    <OwnerSection
      description="We adjust each figure for the ways a home differs from yours."
      eyebrow="The evidence"
      title="Homes we compared"
    >
      {legs.map((leg) =>
        multi ? (
          <OwnerSubsection key={leg.kind} title={LEG_TITLE[leg.kind]}>
            <EvidenceTable leg={leg} />
          </OwnerSubsection>
        ) : (
          <EvidenceTable key={leg.kind} leg={leg} />
        ),
      )}
    </OwnerSection>
  )
}

function LocalMarketBlock({ report }: ReportProps): React.ReactElement {
  const legs = report.legs.filter((leg) => leg.comparables.length > 0)
  return (
    <OwnerSection eyebrow="Your local market" title="Activity near you">
      {legs.length > 0 ? (
        <OwnerStatGrid>
          {legs.map((leg) => {
            const dates = leg.comparables.map((comparable) => comparable.transactedOn)
            const distances = leg.comparables
              .map((comparable) => comparable.distanceMetres)
              .filter((distance): distance is number => distance !== null)
            const first = dates.reduce<string | undefined>(
              (earliest, date) => (earliest === undefined || date < earliest ? date : earliest),
              undefined,
            )
            const last = dates.reduce<string | undefined>(
              (latest, date) => (latest === undefined || date > latest ? date : latest),
              undefined,
            )
            return (
              <OwnerStat
                key={leg.kind}
                label={leg.kind === "sales" ? "Comparable sales" : "Comparable lets"}
                note={
                  distances.length > 0
                    ? `Closest ${formatDistance(Math.min(...distances))} away`
                    : undefined
                }
                period={
                  first !== undefined && last !== undefined ? formatPeriod(first, last) : undefined
                }
                value={leg.comparables.length}
              />
            )
          })}
        </OwnerStatGrid>
      ) : null}
      <AttributionList items={report.attributions} />
    </OwnerSection>
  )
}

interface BeforeYouCanLetBlockProps {
  items: ReadonlyArray<{ readonly item: string; readonly action: string }>
}

function BeforeYouCanLetBlock({ items }: BeforeYouCanLetBlockProps): React.ReactElement {
  return (
    <OwnerSection
      description="These need to be in place before a tenant moves in. We can help with each one."
      eyebrow="Before you can let"
      title="What needs sorting first"
    >
      <ul className="flex flex-col gap-3">
        {items.map((entry) => (
          <li
            className="flex items-start gap-3 rounded-xl border bg-background p-4 print:break-inside-avoid"
            key={`${entry.item}-${entry.action}`}
          >
            <AlertTriangleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="flex flex-col gap-0.5">
              <p className="font-medium text-sm">{entry.item}</p>
              <p className="text-muted-foreground text-sm">{entry.action}</p>
            </div>
          </li>
        ))}
      </ul>
    </OwnerSection>
  )
}

interface SalesFeesProps {
  readonly vatRateBps: number
  terms: SalesTerms
  recommendedPence: number | null
}

function SalesFees({ terms, recommendedPence, vatRateBps }: SalesFeesProps): React.ReactElement {
  const agency = terms.agencyType === null ? null : SALES_AGENCY_TYPE[terms.agencyType]
  const feePercent =
    terms.feeType === "percentage" && terms.feeValue !== null
      ? withVat(terms.feeValue, terms.vatType, vatRateBps)
      : null
  return (
    <OwnerFactList>
      {agency !== null ? (
        <OwnerFact
          detail={
            <>
              <span>{agency.explanation}</span>
              {terms.soleSellingRights ? <span>{SOLE_SELLING_RIGHTS_EXPLANATION}</span> : null}
            </>
          }
          label="Type of agreement"
          value={agency.label}
        />
      ) : null}
      {feePercent !== null ? (
        <OwnerFact
          detail={
            recommendedPence !== null
              ? `About ${formatPence(Math.round((recommendedPence * feePercent) / OWNER_UNITS.percentPerWhole))} at our recommended price`
              : undefined
          }
          label="Our fee"
          value={`${formatPercent(feePercent)} of the sale price, including VAT`}
        />
      ) : null}
      {terms.feeType === "fixed" && terms.feeValue !== null ? (
        <OwnerFact
          label="Our fee"
          value={`${formatPence(withVatPence(terms.feeValue, terms.vatType, vatRateBps))} including VAT`}
        />
      ) : null}
      {terms.upfrontFeePence !== null && terms.upfrontFeePence > 0 ? (
        <OwnerFact
          label="Paid upfront"
          value={`${formatPence(withVatPence(terms.upfrontFeePence, terms.vatType, vatRateBps))} including VAT`}
        />
      ) : null}
      {terms.contractLengthWeeks !== null ? (
        <OwnerFact label="Agreement length" value={`${terms.contractLengthWeeks} weeks`} />
      ) : null}
      {terms.noticePeriodDays !== null ? (
        <OwnerFact label="Notice to end it" value={`${terms.noticePeriodDays} days`} />
      ) : null}
    </OwnerFactList>
  )
}

interface LettingsFeesProps {
  readonly vatRateBps: number
  terms: LettingsTerms
  recommendedPence: number | null
}

function LettingsFees({
  terms,
  recommendedPence,
  vatRateBps,
}: LettingsFeesProps): React.ReactElement {
  const proposed = terms.proposedServiceLevel
  const feePercent =
    terms.managementFeeType === "percentage" && terms.managementFeeValue !== null
      ? withVat(terms.managementFeeValue, terms.vatType, vatRateBps)
      : null
  const feeLabel = proposed === "let_only" ? "Letting fee" : "Management fee"
  return (
    <div className="flex flex-col gap-5">
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {SERVICE_LEVEL_ORDER.map((level) => (
          <li
            aria-current={level === proposed ? "true" : undefined}
            className={
              level === proposed
                ? "flex flex-col gap-2 rounded-xl border border-primary/60 bg-primary/4 p-4 print:break-inside-avoid"
                : "flex flex-col gap-2 rounded-xl border bg-background p-4 print:break-inside-avoid"
            }
            key={level}
          >
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium text-sm">{SERVICE_LEVEL[level].label}</p>
              {level === proposed ? <Badge variant="info">Proposed</Badge> : null}
            </div>
            <p className="text-muted-foreground text-sm">{SERVICE_LEVEL[level].explanation}</p>
          </li>
        ))}
      </ul>
      <OwnerFactList>
        {feePercent !== null ? (
          <OwnerFact
            detail={
              recommendedPence !== null
                ? `About ${formatRent(Math.round((recommendedPence * feePercent) / OWNER_UNITS.percentPerWhole), terms.rentFrequency)} at our recommended rent`
                : undefined
            }
            label={feeLabel}
            value={`${formatPercent(feePercent)} of the rent, including VAT`}
          />
        ) : null}
        {terms.managementFeeType === "fixed" && terms.managementFeeValue !== null ? (
          <OwnerFact
            label={feeLabel}
            value={`${formatPence(withVatPence(terms.managementFeeValue, terms.vatType, vatRateBps))} including VAT`}
          />
        ) : null}
        {terms.setupFeePence !== null ? (
          <OwnerFact
            label="Set-up fee"
            value={`${formatPence(withVatPence(terms.setupFeePence, terms.vatType, vatRateBps))} including VAT`}
          />
        ) : null}
        {terms.inventoryFeePence !== null ? (
          <OwnerFact
            label="Inventory"
            value={`${formatPence(withVatPence(terms.inventoryFeePence, terms.vatType, vatRateBps))} including VAT`}
          />
        ) : null}
        {terms.renewalFeePence !== null ? (
          <OwnerFact
            label="Tenancy renewal"
            value={`${formatPence(withVatPence(terms.renewalFeePence, terms.vatType, vatRateBps))} including VAT`}
          />
        ) : null}
      </OwnerFactList>
    </div>
  )
}

function FeesBlock({ report }: ReportProps): React.ReactElement | null {
  const legs = report.legs.filter(
    (leg) =>
      (leg.kind === "sales" && leg.salesTerms !== null) ||
      (leg.kind === "lettings" && leg.lettingsTerms !== null),
  )
  if (legs.length === 0) return null
  const multi = legs.length > 1
  return (
    <OwnerSection
      description={`All fees include VAT at ${formatBasisPoints(report.vatRateBps)}.`}
      eyebrow="Services and fees"
      title="What you get and what it costs"
    >
      {legs.map((leg) => {
        const content =
          leg.kind === "sales" && leg.salesTerms !== null ? (
            <SalesFees
              recommendedPence={leg.recommendedAmountPence}
              terms={leg.salesTerms}
              vatRateBps={report.vatRateBps}
            />
          ) : leg.lettingsTerms !== null ? (
            <LettingsFees
              recommendedPence={leg.recommendedAmountPence}
              terms={leg.lettingsTerms}
              vatRateBps={report.vatRateBps}
            />
          ) : null
        return multi ? (
          <OwnerSubsection key={leg.kind} title={LEG_TITLE[leg.kind]}>
            {content}
          </OwnerSubsection>
        ) : (
          <div key={leg.kind}>{content}</div>
        )
      })}
    </OwnerSection>
  )
}

interface SellVsLetBlockProps {
  comparison: SellVsLet
}

function SellVsLetBlock({ comparison }: SellVsLetBlockProps): React.ReactElement {
  return (
    <OwnerSection
      description="Estimates before mortgage, tax and other costs."
      eyebrow="Sell or let"
      title="Comparing your options"
    >
      <OwnerStatGrid>
        <OwnerStat
          label="If you sell"
          note="Sale price less our fee, including VAT"
          value={formatPence(comparison.netSaleProceedsPence)}
        />
        <OwnerStat
          label="If you let, each year"
          note={`${formatPence(comparison.annualRentPence)} rent less our management fee, including VAT`}
          value={formatPence(comparison.annualNetRentPence)}
        />
        <OwnerStat
          label="Gross yield"
          note="Annual rent as a share of the sale price"
          value={formatBasisPoints(comparison.grossYieldBps)}
        />
        <OwnerStat
          label="Net yield"
          note="Annual rent after our fee as a share of the sale price"
          value={formatBasisPoints(comparison.netYieldBps)}
        />
      </OwnerStatGrid>
    </OwnerSection>
  )
}

interface LegResponseProps {
  token: PublicToken
  leg: ReportLegContent
  heading: string | null
}

function LegResponse({ token, leg, heading }: LegResponseProps): React.ReactElement {
  const [editing, setEditing] = useState(leg.ownerResponse === null)
  const [choice, setChoice] = useState<OwnerResponse | null>(leg.ownerResponse)
  const [message, setMessage] = useState("")
  const [missingChoice, setMissingChoice] = useState(false)
  const respond = useRespondToReport(token)

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (choice === null) {
      setMissingChoice(true)
      return
    }
    const trimmed = message.trim()
    respond.mutate(
      { leg: leg.kind, response: choice, message: trimmed.length > 0 ? trimmed : null },
      {
        onSuccess: () => {
          setEditing(false)
          setMessage("")
        },
      },
    )
  }

  if (!editing && leg.ownerResponse !== null) {
    const answered = OWNER_RESPONSE[leg.ownerResponse]
    return (
      <div className="flex flex-col gap-3 rounded-xl border bg-background p-4" role="status">
        {heading !== null ? (
          <h3 className="font-heading font-semibold text-base">{heading}</h3>
        ) : null}
        <p className="font-medium">{answered.thanks}</p>
        <OwnerFactList>
          <OwnerFact
            detail={
              leg.ownerRespondedAt !== null
                ? `Sent ${formatDateTimeDay(leg.ownerRespondedAt)}`
                : undefined
            }
            label="Your answer"
            value={answered.label}
          />
          {leg.ownerResponseMessage !== null ? (
            <OwnerFact
              label="Your message"
              value={<span className="whitespace-pre-line">{leg.ownerResponseMessage}</span>}
            />
          ) : null}
        </OwnerFactList>
        <div>
          <Button onClick={() => setEditing(true)} size="sm" variant="outline">
            Change my answer
          </Button>
        </div>
      </div>
    )
  }

  const failure = respond.isError ? describeFailure(respond.error) : null

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit}>
      <OwnerChoiceGroup
        columns={2}
        description={missingChoice ? "Choose one answer to continue." : undefined}
        legend={heading ?? "Your answer"}
        onValueChange={(value) => {
          setChoice(value)
          setMissingChoice(false)
        }}
        options={RESPONSE_OPTIONS}
        value={choice}
      />
      <Field>
        <FieldLabel>Message (optional)</FieldLabel>
        <Textarea
          maxLength={OWNER_FORM.longTextMax}
          onChange={(event) => setMessage(event.currentTarget.value)}
          value={message}
        />
      </Field>
      {failure !== null ? (
        <Alert variant="error">
          <AlertTitle>Your answer wasn't sent</AlertTitle>
          <AlertDescription>
            {failure.state === "inactive"
              ? "This proposal has been replaced or withdrawn. Please contact us."
              : failure.state === "precondition"
                ? failure.message
                : "Please try again."}
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button loading={respond.isPending} type="submit">
          <SendIcon aria-hidden="true" />
          Send
        </Button>
        {leg.ownerResponse !== null ? (
          <Button onClick={() => setEditing(false)} variant="ghost">
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  )
}
