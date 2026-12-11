import {
  CalendarClockIcon,
  CalendarPlusIcon,
  CalendarXIcon,
  CheckCircle2Icon,
  SendIcon,
} from "lucide-react"
import { useRef, useState } from "react"
import type React from "react"

import type {
  PackBlockKey,
  PackSnapshot,
  PlanningFacts,
  PropertyIntelligence,
  PublicPack,
  PublicToken,
  ValuationAppointment,
} from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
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
import { Field, FieldDescription, FieldLabel } from "@proply/ui/components/field"
import {
  OwnerFact,
  OwnerFactList,
  OwnerPerson,
  OwnerQuote,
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
import { Textarea } from "@proply/ui/components/textarea"
import { toastManager } from "@proply/ui/components/toast"

import {
  decodeToken,
  describeFailure,
  usePublicPack,
  useRequestRebook,
  useTrackPackSection,
} from "../lib/owner-api"
import { OWNER_FORM } from "../lib/owner-config"
import {
  formatAddress,
  formatCalendarDate,
  formatCalendarMonth,
  formatClock,
  formatDistance,
  formatLongDate,
  formatPence,
  formatPeriod,
  joinNames,
  MARKET_SOURCE_LABEL,
  minutesBetween,
  MOBILE_COVERAGE_LABEL,
  PROPERTY_TYPE_LABEL,
} from "../lib/owner-format"
import { calendarDataUrl, type CalendarInvite } from "../lib/owner-ics"
import {
  AttributionList,
  InactiveRedirect,
  OwnerFailureView,
  OwnerLoading,
  TrackedBlock,
  useDocumentTitle,
} from "./owner-common"
import { PackQuestionnaire } from "./owner-pack-questionnaire"

interface KnownFact {
  readonly key: string
  readonly label: string
  readonly value: string
  readonly details: ReadonlyArray<string>
  readonly source: string
}

type Provenance = Pick<
  NonNullable<PropertyIntelligence["epc"]>,
  "provider" | "attribution" | "manual"
>

function sourceOf(provenance: Provenance): string {
  if (provenance.attribution !== null) return provenance.attribution
  return provenance.manual ? "Added by our team" : provenance.provider
}

function yesNo(value: boolean): string {
  return value ? "Yes" : "No"
}

function isText(value: string | null): value is string {
  return value !== null
}

const PLANNING_LABEL: Record<keyof PlanningFacts, string> = {
  conservationArea: "Conservation area",
  listedBuildingNearby: "Listed building nearby",
  article4: "Article 4 direction",
  treePreservationZone: "Tree preservation area",
  floodRiskZone: "Flood risk zone",
  greenBelt: "Green belt",
}

const PLANNING_ORDER: ReadonlyArray<keyof PlanningFacts> = [
  "conservationArea",
  "listedBuildingNearby",
  "article4",
  "treePreservationZone",
  "floodRiskZone",
  "greenBelt",
]

function knownFacts(intelligence: PropertyIntelligence | null): ReadonlyArray<KnownFact> {
  if (intelligence === null) return []
  const facts: Array<KnownFact> = []
  const { epc, councilTaxBand, planning, broadband, lastSale } = intelligence
  if (epc !== null && epc.value !== null) {
    facts.push({
      key: "epc",
      label: "Energy rating (EPC)",
      value: `Band ${epc.value.band}, rating ${epc.value.currentRating}`,
      details: [
        epc.value.potentialRating !== null ? `Could reach ${epc.value.potentialRating}` : null,
        epc.value.expiresOn !== null ? `Expires ${formatCalendarDate(epc.value.expiresOn)}` : null,
      ].filter(isText),
      source: sourceOf(epc),
    })
  }
  if (councilTaxBand !== null && councilTaxBand.value !== null) {
    facts.push({
      key: "council_tax",
      label: "Council tax band",
      value: councilTaxBand.value,
      details: [],
      source: sourceOf(councilTaxBand),
    })
  }
  if (planning !== null && planning.value !== null) {
    const flags = planning.value
    for (const flag of PLANNING_ORDER) {
      const value = flags[flag]
      if (value === null) continue
      facts.push({
        key: `planning_${flag}`,
        label: PLANNING_LABEL[flag],
        value: yesNo(value),
        details: [],
        source: sourceOf(planning),
      })
    }
  }
  if (broadband !== null && broadband.value !== null) {
    const { maxDownloadMbps, gigabitAvailable, mobileIndoorCoverage } = broadband.value
    if (maxDownloadMbps !== null) {
      facts.push({
        key: "broadband_speed",
        label: "Broadband speed",
        value: `Up to ${maxDownloadMbps} Mbps`,
        details: [],
        source: sourceOf(broadband),
      })
    }
    if (gigabitAvailable !== null) {
      facts.push({
        key: "broadband_gigabit",
        label: "Gigabit broadband",
        value: gigabitAvailable ? "Available" : "Not available",
        details: [],
        source: sourceOf(broadband),
      })
    }
    if (mobileIndoorCoverage !== null) {
      facts.push({
        key: "mobile",
        label: "Mobile signal indoors",
        value: MOBILE_COVERAGE_LABEL[mobileIndoorCoverage],
        details: [],
        source: sourceOf(broadband),
      })
    }
  }
  if (lastSale !== null && lastSale.value !== null) {
    facts.push({
      key: "last_sale",
      label: "Last recorded sale",
      value: `${formatPence(lastSale.value.amountPence)} in ${formatCalendarMonth(lastSale.value.transactedOn)}`,
      details: [],
      source: sourceOf(lastSale),
    })
  }
  return facts
}

function marketCopy(snapshot: PackSnapshot): string {
  if (snapshot.valuationType === "sales") return snapshot.marketingCopy.trim()
  if (snapshot.valuationType === "lettings") return snapshot.managementCopy.trim()
  return `${snapshot.marketingCopy}${snapshot.managementCopy}`.trim()
}

function blockHasContent(
  key: PackBlockKey,
  snapshot: PackSnapshot,
  facts: ReadonlyArray<KnownFact>,
): boolean {
  switch (key) {
    case "appointment":
      return snapshot.appointment !== null
    case "valuer":
      return snapshot.valuers.length > 0
    case "track_record":
      return snapshot.trackRecord.length > 0
    case "local_market":
      return snapshot.nearbySales.length > 0
    case "what_we_know":
      return facts.length > 0
    case "how_we_market":
      return marketCopy(snapshot).length > 0
    case "help_us_prepare":
      return true
    case "next_steps":
      return true
  }
}

export interface OwnerPackScreenProps {
  token: string
}

export function OwnerPackScreen({ token }: OwnerPackScreenProps): React.ReactElement {
  const decoded = decodeToken(token)
  if (decoded === null) {
    return <OwnerFailureView failure={{ state: "not_found" }} linkKind="pack" onRetry={() => {}} />
  }
  return <PackLoader token={decoded} />
}

interface PackLoaderProps {
  token: PublicToken
}

function PackLoader({ token }: PackLoaderProps): React.ReactElement {
  const query = usePublicPack(token)
  useDocumentTitle(
    query.data ? `Your valuation with ${query.data.snapshot.brandName}` : "Your valuation",
  )
  if (query.isPending) return <OwnerLoading />
  if (query.isError) {
    const failure = describeFailure(query.error)
    if (
      failure.state === "inactive" &&
      failure.redirectToken !== null &&
      failure.redirectToken !== token
    ) {
      return <InactiveRedirect to="/pack/$token" token={failure.redirectToken} />
    }
    return (
      <OwnerFailureView
        failure={failure}
        linkKind="pack"
        onRetry={() => {
          void query.refetch()
        }}
      />
    )
  }
  if (query.data.appointmentCancelled) return <CancelledPack snapshot={query.data.snapshot} />
  return <PackView pack={query.data} />
}

interface SnapshotProps {
  snapshot: PackSnapshot
}

function PackFooter({ snapshot }: SnapshotProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-3 border-t pt-6">
      <p className="font-medium text-foreground">{snapshot.brandName}</p>
      <OwnerContact email={snapshot.branchEmail} phone={snapshot.branchPhone} />
      <p>This page is for you only. Please don't share the link.</p>
    </div>
  )
}

function CancelledPack({ snapshot }: SnapshotProps): React.ReactElement {
  const hasContact = snapshot.branchPhone !== null || snapshot.branchEmail !== null
  return (
    <OwnerPage brandLogoUrl={snapshot.brandLogoUrl} brandName={snapshot.brandName}>
      <OwnerSection
        description={
          hasContact
            ? "Contact us if you'd like to arrange a new time."
            : "Contact the agent who sent you this link if you'd like to arrange a new time."
        }
        headingLevel={1}
        title="This appointment has been cancelled"
      >
        <OwnerContact email={snapshot.branchEmail} phone={snapshot.branchPhone} />
      </OwnerSection>
    </OwnerPage>
  )
}

interface PackViewProps {
  pack: PublicPack
}

function PackView({ pack }: PackViewProps): React.ReactElement {
  const { snapshot } = pack
  const track = useTrackPackSection(pack.token)
  const [knownIssues, setKnownIssues] = useState("")
  const [rebookOpen, setRebookOpen] = useState(false)
  const knownIssuesRef = useRef<HTMLTextAreaElement>(null)
  const facts = knownFacts(snapshot.intelligence)
  const blocks = snapshot.blocks.filter(
    (key, index, all) => all.indexOf(key) === index && blockHasContent(key, snapshot, facts),
  )
  const canCorrect = blocks.includes("help_us_prepare") && !pack.questionnaireCompleted

  function reportWrong(fact: KnownFact): void {
    const line = `${fact.label} (${fact.value}) is wrong. Correct details: `
    setKnownIssues((current) =>
      (current.trim().length === 0 ? line : `${current.trimEnd()}\n${line}`).slice(
        0,
        OWNER_FORM.longTextMax,
      ),
    )
    const field = knownIssuesRef.current
    if (field !== null) {
      field.focus({ preventScroll: true })
      field.scrollIntoView({ block: "center" })
    }
  }

  function renderBlock(key: PackBlockKey): React.ReactNode {
    switch (key) {
      case "appointment":
        return snapshot.appointment === null ? null : (
          <AppointmentBlock
            appointment={snapshot.appointment}
            onRebook={() => setRebookOpen(true)}
            pack={pack}
          />
        )
      case "valuer":
        return <ValuerBlock snapshot={snapshot} />
      case "track_record":
        return <TrackRecordBlock snapshot={snapshot} />
      case "local_market":
        return <LocalMarketBlock snapshot={snapshot} />
      case "what_we_know":
        return <KnownFactsBlock facts={facts} onReportWrong={canCorrect ? reportWrong : null} />
      case "how_we_market":
        return <HowWeMarketBlock snapshot={snapshot} />
      case "help_us_prepare":
        return (
          <OwnerSection
            description="A few questions so your valuer arrives ready. Every question is optional."
            eyebrow="Help us prepare"
            title="Tell us about your home"
          >
            {pack.questionnaireCompleted ? (
              <Alert role="status" variant="success">
                <CheckCircle2Icon aria-hidden="true" />
                <AlertTitle>Thanks, we have your answers</AlertTitle>
                <AlertDescription>
                  Your valuer will go through them with you at the visit.
                </AlertDescription>
              </Alert>
            ) : (
              <PackQuestionnaire
                branchEmail={snapshot.branchEmail}
                branchPhone={snapshot.branchPhone}
                knownIssues={knownIssues}
                knownIssuesRef={knownIssuesRef}
                onKnownIssuesChange={setKnownIssues}
                token={pack.token}
                valuationType={snapshot.valuationType}
              />
            )}
          </OwnerSection>
        )
      case "next_steps":
        return <NextStepsBlock snapshot={snapshot} />
    }
  }

  return (
    <OwnerPage
      brandLogoUrl={snapshot.brandLogoUrl}
      brandName={snapshot.brandName}
      footer={<PackFooter snapshot={snapshot} />}
    >
      <OwnerSection
        description={formatAddress(snapshot.address)}
        eyebrow="Before we visit"
        headingLevel={1}
        title="Preparing for your valuation"
      >
        <div className="flex flex-col gap-3">
          <p className="font-medium">Hello {snapshot.ownerName},</p>
          {snapshot.introCopy.trim().length > 0 ? <OwnerProse text={snapshot.introCopy} /> : null}
        </div>
      </OwnerSection>
      {blocks.map((key) => (
        <TrackedBlock blockKey={key} key={key} onView={track}>
          {renderBlock(key)}
        </TrackedBlock>
      ))}
      <RebookDialog onOpenChange={setRebookOpen} open={rebookOpen} token={pack.token} />
    </OwnerPage>
  )
}

interface AppointmentBlockProps {
  pack: PublicPack
  appointment: ValuationAppointment
  onRebook: () => void
}

function AppointmentBlock({
  pack,
  appointment,
  onRebook,
}: AppointmentBlockProps): React.ReactElement {
  const { snapshot } = pack
  const valuers = snapshot.valuers.filter((valuer) =>
    appointment.valuerUserIds.includes(valuer.userId),
  )
  const missed = appointment.status === "not_attended"
  const completed = appointment.status === "completed"
  const address = formatAddress(snapshot.address)
  const invite: CalendarInvite = {
    uid: appointment.id,
    stampAt: snapshot.generatedAt,
    startAt: appointment.startAt,
    endAt: appointment.endAt,
    summary: `Valuation with ${snapshot.brandName}`,
    location: address,
    description:
      valuers.length > 0
        ? `Your valuer: ${joinNames(valuers.map((valuer) => valuer.displayName))}`
        : "Valuation visit",
  }
  return (
    <OwnerSection
      description={`${formatClock(appointment.startAt)} to ${formatClock(appointment.endAt)}, UK time`}
      eyebrow="Your appointment"
      title={formatLongDate(appointment.startAt)}
    >
      {missed ? (
        <Alert variant="warning">
          <CalendarXIcon aria-hidden="true" />
          <AlertTitle>Sorry we missed you</AlertTitle>
          <AlertDescription>Choose a new time and we'll confirm it with you.</AlertDescription>
        </Alert>
      ) : null}
      {completed ? (
        <Alert role="status" variant="success">
          <CheckCircle2Icon aria-hidden="true" />
          <AlertTitle>Visit complete</AlertTitle>
          <AlertDescription>
            Thank you for your time. Your written proposal will follow.
          </AlertDescription>
        </Alert>
      ) : null}
      <OwnerFactList>
        <OwnerFact label="Address" value={address} />
        <OwnerFact
          label="Length of visit"
          value={`About ${minutesBetween(appointment.startAt, appointment.endAt)} minutes`}
        />
      </OwnerFactList>
      {valuers.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {valuers.map((valuer) => (
            <li key={valuer.userId}>
              <OwnerPerson
                name={valuer.displayName}
                photoUrl={valuer.photoUrl}
                subtitle="Your valuer"
              />
            </li>
          ))}
        </ul>
      ) : null}
      {pack.rebookRequested && !completed ? (
        <Alert role="status" variant="info">
          <CalendarClockIcon aria-hidden="true" />
          <AlertTitle>We have your request for a new time</AlertTitle>
          <AlertDescription>We'll be in touch to confirm it.</AlertDescription>
        </Alert>
      ) : null}
      {completed ? null : (
        <div className="flex flex-col gap-2 sm:flex-row print:hidden">
          {missed ? null : (
            <Button
              render={<a download="valuation-appointment.ics" href={calendarDataUrl(invite)} />}
              size="lg"
              variant="outline"
            >
              <CalendarPlusIcon aria-hidden="true" />
              Add to calendar
            </Button>
          )}
          {pack.rebookRequested ? null : (
            <Button onClick={onRebook} size="lg" variant={missed ? "default" : "ghost"}>
              <CalendarClockIcon aria-hidden="true" />
              Choose a new time
            </Button>
          )}
        </div>
      )}
    </OwnerSection>
  )
}

interface RebookDialogProps {
  token: PublicToken
  open: boolean
  onOpenChange: (open: boolean) => void
}

function RebookDialog({ token, open, onOpenChange }: RebookDialogProps): React.ReactElement {
  const [preferredTimes, setPreferredTimes] = useState("")
  const [missing, setMissing] = useState(false)
  const rebook = useRequestRebook(token)

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    const value = preferredTimes.trim()
    if (value.length === 0) {
      setMissing(true)
      return
    }
    rebook.mutate(
      { preferredTimes: value },
      {
        onSuccess: () => {
          onOpenChange(false)
          setPreferredTimes("")
          toastManager.add({ title: "Request sent", type: "success" })
        },
      },
    )
  }

  const failure = rebook.isError ? describeFailure(rebook.error) : null

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogPopup>
        <form className="contents" noValidate onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Choose a new time</DialogTitle>
            <DialogDescription>
              Tell us a few days and times that suit you. We'll confirm a new appointment.
            </DialogDescription>
          </DialogHeader>
          <DialogPanel className="flex flex-col gap-4">
            <Field invalid={missing}>
              <FieldLabel>Days and times that suit you</FieldLabel>
              <Textarea
                maxLength={OWNER_FORM.longTextMax}
                onChange={(event) => {
                  setPreferredTimes(event.currentTarget.value)
                  setMissing(false)
                }}
                placeholder="For example, Tuesday or Thursday after 4pm"
                required
                value={preferredTimes}
              />
              <FieldDescription>
                {missing ? "Please tell us at least one time." : "We'll reply to confirm."}
              </FieldDescription>
            </Field>
            {failure !== null ? (
              <Alert variant="error">
                <AlertTitle>Your request wasn't sent</AlertTitle>
                <AlertDescription>
                  {failure.state === "inactive"
                    ? "This page is no longer active. Please contact us directly."
                    : failure.state === "precondition"
                      ? failure.message
                      : "Please try again."}
                </AlertDescription>
              </Alert>
            ) : null}
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
            <Button loading={rebook.isPending} type="submit">
              <SendIcon aria-hidden="true" />
              Send request
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  )
}

function ValuerBlock({ snapshot }: SnapshotProps): React.ReactElement {
  const valuerIds = new Set(snapshot.valuers.map((valuer) => valuer.userId))
  const testimonials = snapshot.testimonials.filter(
    (testimonial) =>
      testimonial.consentRecorded &&
      (testimonial.staffUserId === null || valuerIds.has(testimonial.staffUserId)),
  )
  const single = snapshot.valuers.length === 1
  const first = snapshot.valuers[0]
  return (
    <OwnerSection
      eyebrow={single ? "Your valuer" : "Your valuers"}
      title={single && first !== undefined ? `Meet ${first.displayName}` : "Meet your valuers"}
    >
      <ul className="flex flex-col gap-8">
        {snapshot.valuers.map((valuer) => (
          <li className="flex flex-col gap-4" key={valuer.userId}>
            <OwnerPerson
              name={valuer.displayName}
              photoUrl={valuer.photoUrl}
              size="lg"
              subtitle={
                valuer.yearsInArea !== null
                  ? `${valuer.yearsInArea} ${valuer.yearsInArea === 1 ? "year" : "years"} in the area`
                  : undefined
              }
            />
            {valuer.bio !== null && valuer.bio.trim().length > 0 ? (
              <OwnerProse text={valuer.bio} />
            ) : null}
            {valuer.qualifications.length + valuer.languages.length + valuer.areasCovered.length >
            0 ? (
              <OwnerFactList>
                {valuer.qualifications.length > 0 ? (
                  <OwnerFact
                    label="Qualifications"
                    value={
                      <ul className="flex flex-wrap gap-1.5">
                        {valuer.qualifications.map((qualification) => (
                          <li key={qualification}>
                            <Badge size="lg" variant="secondary">
                              {qualification}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    }
                  />
                ) : null}
                {valuer.languages.length > 0 ? (
                  <OwnerFact label="Languages" value={joinNames(valuer.languages)} />
                ) : null}
                {valuer.areasCovered.length > 0 ? (
                  <OwnerFact label="Areas covered" value={joinNames(valuer.areasCovered)} />
                ) : null}
              </OwnerFactList>
            ) : null}
          </li>
        ))}
      </ul>
      {testimonials.length > 0 ? (
        <OwnerSubsection title="What owners say">
          <div className="flex flex-col gap-5">
            {testimonials.map((testimonial) => (
              <OwnerQuote
                attribution={testimonial.attribution}
                detail={formatCalendarMonth(testimonial.givenOn)}
                key={testimonial.id}
                text={testimonial.text}
              />
            ))}
          </div>
        </OwnerSubsection>
      ) : null}
    </OwnerSection>
  )
}

function TrackRecordBlock({ snapshot }: SnapshotProps): React.ReactElement {
  return (
    <OwnerSection
      description="Every figure comes from our own completed sales and lets."
      eyebrow="Our local track record"
      title="How we've done near you"
    >
      <OwnerStatGrid>
        {snapshot.trackRecord.map((stat) => (
          <OwnerStat
            key={`${stat.label}-${stat.periodFrom}`}
            label={stat.label}
            note={`Based on ${stat.sampleSize} ${stat.sampleSize === 1 ? "home" : "homes"}`}
            period={formatPeriod(stat.periodFrom, stat.periodTo)}
            source={`Source: ${stat.source}`}
            value={stat.value}
          />
        ))}
      </OwnerStatGrid>
    </OwnerSection>
  )
}

function LocalMarketBlock({ snapshot }: SnapshotProps): React.ReactElement {
  const hasLets = snapshot.nearbySales.some((sale) => sale.kind === "let")
  const hasSales = snapshot.nearbySales.some((sale) => sale.kind === "sold")
  const title =
    hasLets && hasSales
      ? "Recent sales and lets near you"
      : hasLets
        ? "Recent lets near you"
        : "Recent sales near you"
  return (
    <OwnerSection eyebrow="Your local market" title={title}>
      <ul className="flex flex-col divide-y">
        {snapshot.nearbySales.map((sale) => (
          <li
            className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4 print:break-inside-avoid"
            key={sale.marketTransactionId}
          >
            <div className="flex min-w-0 flex-col gap-1">
              <p className="font-medium text-sm">
                {sale.address}, {sale.postcode}
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground text-xs">
                {sale.propertyType !== null ? (
                  <span>{PROPERTY_TYPE_LABEL[sale.propertyType]}</span>
                ) : null}
                {sale.bedrooms !== null ? (
                  <span>
                    {sale.bedrooms} {sale.bedrooms === 1 ? "bedroom" : "bedrooms"}
                  </span>
                ) : null}
                {sale.distanceMetres !== null ? (
                  <span>{formatDistance(sale.distanceMetres)} away</span>
                ) : null}
                <span>Source: {MARKET_SOURCE_LABEL[sale.source]}</span>
              </div>
            </div>
            <div className="flex shrink-0 flex-col sm:items-end">
              <p className="font-semibold text-base tabular-nums">
                {formatPence(sale.amountPence)}
                {sale.kind === "let" ? (
                  <span className="font-normal text-muted-foreground text-sm"> rent</span>
                ) : null}
              </p>
              <p className="text-muted-foreground text-xs">
                {sale.kind === "let" ? "Let" : "Sold"} {formatCalendarDate(sale.transactedOn)}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <AttributionList items={snapshot.attributions} />
    </OwnerSection>
  )
}

interface KnownFactsBlockProps {
  facts: ReadonlyArray<KnownFact>
  onReportWrong: ((fact: KnownFact) => void) | null
}

function KnownFactsBlock({ facts, onReportWrong }: KnownFactsBlockProps): React.ReactElement {
  return (
    <OwnerSection
      description="Public records can be out of date. Let us know if anything looks wrong."
      eyebrow="What we already know"
      title="Your home on record"
    >
      <OwnerFactList>
        {facts.map((fact) => (
          <OwnerFact
            action={
              onReportWrong === null ? undefined : (
                <Button
                  onClick={() => onReportWrong(fact)}
                  size="xs"
                  variant="link"
                  className="h-auto px-0"
                >
                  Tell us if this is wrong
                  <span className="sr-only">: {fact.label}</span>
                </Button>
              )
            }
            detail={
              <>
                {fact.details.map((detail) => (
                  <span key={detail}>{detail}</span>
                ))}
                <span>Source: {fact.source}</span>
              </>
            }
            key={fact.key}
            label={fact.label}
            value={fact.value}
          />
        ))}
      </OwnerFactList>
    </OwnerSection>
  )
}

function HowWeMarketBlock({ snapshot }: SnapshotProps): React.ReactElement {
  const type = snapshot.valuationType
  const title =
    type === "sales"
      ? "How we'll sell your home"
      : type === "lettings"
        ? "How we'll let and manage your home"
        : "How we'll sell or let your home"
  return (
    <OwnerSection eyebrow={type === "lettings" ? "How we manage" : "How we market"} title={title}>
      {type === "sales_and_lettings" ? (
        <div className="flex flex-col gap-6">
          {snapshot.marketingCopy.trim().length > 0 ? (
            <OwnerSubsection title="Selling">
              <OwnerProse text={snapshot.marketingCopy} />
            </OwnerSubsection>
          ) : null}
          {snapshot.managementCopy.trim().length > 0 ? (
            <OwnerSubsection title="Letting and management">
              <OwnerProse text={snapshot.managementCopy} />
            </OwnerSubsection>
          ) : null}
        </div>
      ) : (
        <OwnerProse text={marketCopy(snapshot)} />
      )}
    </OwnerSection>
  )
}

function NextStepsBlock({ snapshot }: SnapshotProps): React.ReactElement {
  const hasContact = snapshot.branchPhone !== null || snapshot.branchEmail !== null
  return (
    <OwnerSection eyebrow="What happens next" title="Next steps">
      {snapshot.nextStepsCopy.trim().length > 0 ? (
        <OwnerProse text={snapshot.nextStepsCopy} />
      ) : null}
      {hasContact ? (
        <OwnerSubsection title="Questions before the visit?">
          <OwnerContact email={snapshot.branchEmail} phone={snapshot.branchPhone} />
        </OwnerSubsection>
      ) : null}
    </OwnerSection>
  )
}
