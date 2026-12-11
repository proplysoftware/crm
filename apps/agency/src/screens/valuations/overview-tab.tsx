import {
  ArrowRightLeftIcon,
  CalendarClockIcon,
  CalendarXIcon,
  CheckCircle2Icon,
  ClipboardCheckIcon,
  LogInIcon,
  LogOutIcon,
  PlusIcon,
  RotateCcwIcon,
  UserXIcon,
} from "lucide-react"
import type React from "react"

import type {
  LettingsLeg,
  SalesLeg,
  Valuation,
  ValuationAppointment,
  Workspace,
} from "@proply/contracts/appraisal"
import { Alert, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { Button } from "@proply/ui/components/button"
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@proply/ui/components/card"
import { StatusPill } from "@proply/ui/components/status-dot"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@proply/ui/components/table"

import type { ValuationDialog } from "./action-dialogs"
import { VALUATION_APPOINTMENTS } from "./config"
import {
  formatDate,
  formatDateTime,
  formatFee,
  formatPence,
  formatSlot,
  formatTime,
  formatYield,
  staffName,
  staffNames,
  webLink,
} from "./format"
import { useNow } from "./hooks"
import {
  APPOINTMENT_STATUS_META,
  LEG_KIND_LABELS,
  LEG_STATUS_META,
  LOST_REASON_LABELS,
  NO_SHOW_REASON_LABELS,
  OUTCOME_META,
  RENT_FREQUENCY_LABELS,
  SALES_AGENCY_TYPE_LABELS,
  SERVICE_LEVEL_LABELS,
  VAT_LABELS,
} from "./labels"
import { useValuationAction } from "./queries"

export function currentAppointment(valuation: Valuation): ValuationAppointment | null {
  return (
    valuation.nextAppointment ?? valuation.appointments[valuation.appointments.length - 1] ?? null
  )
}

export function noShowAvailableAt(appointment: ValuationAppointment): Date {
  return new Date(new Date(appointment.startAt).getTime() + VALUATION_APPOINTMENTS.noShowWaitMs)
}

const LOCKED_LEG_STATUSES = new Set(["instructed", "cancelled", "lost"])
const CONVERTIBLE_LEG_STATUSES = new Set(["pending", "completed", "awaiting_response", "deferred"])

export function useAppointmentActions(valuation: Valuation) {
  const base = { valuationId: valuation.id }
  const confirm = useValuationAction({
    ...base,
    run: (client, _input: null) =>
      client.ValuationConfirm({ valuationId: valuation.id, expectedVersion: valuation.version }),
    successTitle: "Appointment confirmed",
  })
  const checkIn = useValuationAction({
    ...base,
    run: (client, _input: null) => client.ValuationCheckIn({ valuationId: valuation.id }),
    successTitle: "Checked in",
  })
  const checkOut = useValuationAction({
    ...base,
    run: (client, _input: null) => client.ValuationCheckOut({ valuationId: valuation.id }),
    successTitle: "Checked out safely",
  })
  const complete = useValuationAction({
    ...base,
    run: (client, _input: null) =>
      client.ValuationComplete({ valuationId: valuation.id, expectedVersion: valuation.version }),
    successTitle: "Appointment completed",
  })
  return { confirm, checkIn, checkOut, complete }
}

function AppointmentCard({
  valuation,
  workspace,
  onOpenDialog,
  onOpenVisit,
}: {
  valuation: Valuation
  workspace: Workspace | undefined
  onOpenDialog: (dialog: ValuationDialog) => void
  onOpenVisit: () => void
}): React.ReactElement {
  const now = useNow(VALUATION_APPOINTMENTS.clockTickMs)
  const appointment = currentAppointment(valuation)
  const actions = useAppointmentActions(valuation)
  const status = valuation.appointmentStatus
  const meta = APPOINTMENT_STATUS_META[status]
  const noShowFrom = appointment ? noShowAvailableAt(appointment) : null
  const noShowReady = noShowFrom !== null && now.getTime() >= noShowFrom.getTime()
  const busy =
    actions.confirm.isPending ||
    actions.checkIn.isPending ||
    actions.checkOut.isPending ||
    actions.complete.isPending

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarClockIcon className="size-4" />
          Appointment
        </CardTitle>
        <CardDescription>
          {appointment
            ? formatSlot(appointment.startAt, appointment.endAt)
            : "No appointment booked"}
        </CardDescription>
        <CardAction>
          <StatusPill label={meta.label} tone={meta.tone} />
        </CardAction>
      </CardHeader>
      <CardPanel className="flex flex-col gap-4">
        {appointment && (
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground text-xs">Valuers</dt>
              <dd>{staffNames(workspace, appointment.valuerUserIds)}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground text-xs">Arrived</dt>
              <dd className="tabular-nums">
                {appointment.arrivedAt ? formatTime(appointment.arrivedAt) : "Not yet"}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground text-xs">Left</dt>
              <dd className="tabular-nums">
                {appointment.departedAt ? formatTime(appointment.departedAt) : "Not yet"}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted-foreground text-xs">Missed visits</dt>
              <dd className="tabular-nums">{valuation.noShowCount}</dd>
            </div>
          </dl>
        )}

        <div className="flex flex-wrap gap-2">
          {status === "provisional" && (
            <Button disabled={busy} onClick={() => actions.confirm.mutate(null)} size="sm">
              <CheckCircle2Icon />
              Confirm slot
            </Button>
          )}
          {status === "booked" && appointment && !appointment.arrivedAt && (
            <Button disabled={busy} onClick={() => actions.checkIn.mutate(null)} size="sm">
              <LogInIcon />
              Check in
            </Button>
          )}
          {status === "booked" && appointment?.arrivedAt && !appointment.departedAt && (
            <Button disabled={busy} onClick={() => actions.checkOut.mutate(null)} size="sm">
              <LogOutIcon />
              Left safely
            </Button>
          )}
          {status === "booked" && (
            <Button
              disabled={busy}
              onClick={() => actions.complete.mutate(null)}
              size="sm"
              variant="outline"
            >
              <ClipboardCheckIcon />
              Complete
            </Button>
          )}
          {(status === "booked" || status === "completed") && (
            <Button onClick={onOpenVisit} size="sm" variant="outline">
              <ClipboardCheckIcon />
              Visit capture
            </Button>
          )}
          {status === "booked" && (
            <Button
              disabled={!noShowReady}
              onClick={() => onOpenDialog({ kind: "no_show" })}
              size="sm"
              title={
                noShowReady || !noShowFrom
                  ? undefined
                  : `Available from ${formatTime(noShowFrom.toISOString())}`
              }
              variant="outline"
            >
              <UserXIcon />
              Owner not here
            </Button>
          )}
          {(status === "provisional" || status === "booked") && (
            <Button
              onClick={() => onOpenDialog({ kind: "reschedule" })}
              size="sm"
              variant="outline"
            >
              <CalendarClockIcon />
              Reschedule
            </Button>
          )}
          {(status === "provisional" || status === "booked") && (
            <Button
              onClick={() => onOpenDialog({ kind: "cancel" })}
              size="sm"
              variant="destructive-outline"
            >
              <CalendarXIcon />
              Cancel
            </Button>
          )}
          {(status === "not_attended" || status === "cancelled") && (
            <Button onClick={() => onOpenDialog({ kind: "rebook" })} size="sm">
              <RotateCcwIcon />
              Rebook
            </Button>
          )}
        </div>
        {status === "booked" && !noShowReady && noShowFrom && (
          <p className="text-muted-foreground text-xs">
            Owner not here unlocks at {formatTime(noShowFrom.toISOString())}.
          </p>
        )}
      </CardPanel>
    </Card>
  )
}

function legFigure(leg: SalesLeg | LettingsLeg): string {
  if (leg.kind === "sales") return formatPence(leg.terms.recommendedAmountPence)
  const rent = formatPence(leg.terms.recommendedRentPence)
  return leg.terms.recommendedRentPence === null
    ? rent
    : `${rent} ${RENT_FREQUENCY_LABELS[leg.terms.rentFrequency].toLowerCase()}`
}

function legTerms(leg: SalesLeg | LettingsLeg): string {
  if (leg.kind === "sales") {
    const agency = leg.terms.agencyType
      ? SALES_AGENCY_TYPE_LABELS[leg.terms.agencyType]
      : "Agency type not set"
    return `${agency}, fee ${formatFee(leg.terms.feeType, leg.terms.feeValue, VAT_LABELS[leg.terms.vatType])}`
  }
  const level = leg.terms.proposedServiceLevel
    ? SERVICE_LEVEL_LABELS[leg.terms.proposedServiceLevel]
    : "Service not set"
  return `${level}, fee ${formatFee(
    leg.terms.managementFeeType,
    leg.terms.managementFeeValue,
    VAT_LABELS[leg.terms.vatType],
    RENT_FREQUENCY_LABELS[leg.terms.rentFrequency],
  )}`
}

function CompetitorListingFacts({
  leg,
  onEdit,
}: {
  leg: SalesLeg | LettingsLeg
  onEdit: () => void
}): React.ReactElement {
  const listing = leg.competitorListing
  const href = listing?.portalUrl ? webLink(listing.portalUrl) : null
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-sm">Their listing</span>
        <Button onClick={onEdit} size="xs" variant="outline">
          {listing ? "Edit" : "Record"}
        </Button>
      </div>
      {listing ? (
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">Asking</dt>
            <dd className="tabular-nums">{formatPence(listing.askingPence)}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">Listed</dt>
            <dd>{formatDate(listing.listedOn)}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">Withdrawn</dt>
            <dd>{listing.withdrawnOn ? formatDate(listing.withdrawnOn) : "Still listed"}</dd>
          </div>
          {listing.portalUrl && (
            <div className="col-span-2 flex min-w-0 flex-col gap-0.5">
              <dt className="text-muted-foreground text-xs">Portal</dt>
              <dd className="truncate">
                {href ? (
                  <a
                    className="text-primary underline-offset-4 hover:underline"
                    href={href}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {listing.portalUrl}
                  </a>
                ) : (
                  listing.portalUrl
                )}
              </dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="text-muted-foreground text-xs">
          Record it so price drops and withdrawals raise a re-approach task.
        </p>
      )}
    </div>
  )
}

function LegCard({
  leg,
  workspace,
  onOpenDialog,
}: {
  leg: SalesLeg | LettingsLeg
  workspace: Workspace | undefined
  onOpenDialog: (dialog: ValuationDialog) => void
}): React.ReactElement {
  const meta = LEG_STATUS_META[leg.legStatus]
  const locked = LOCKED_LEG_STATUSES.has(leg.legStatus)
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{LEG_KIND_LABELS[leg.kind]} leg</span>
        <StatusPill label={meta.label} tone={meta.tone} />
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground text-xs">Valuer</dt>
          <dd>{staffName(workspace, leg.valuerUserId)}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground text-xs">Recommended</dt>
          <dd className="tabular-nums">{legFigure(leg)}</dd>
        </div>
        <div className="col-span-2 flex flex-col gap-0.5">
          <dt className="text-muted-foreground text-xs">Terms</dt>
          <dd>{legTerms(leg)}</dd>
        </div>
        {leg.kind === "lettings" && leg.estimatedGrossYieldBps !== null && (
          <div className="col-span-2 flex flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs">Gross yield</dt>
            <dd className="tabular-nums">{formatYield(leg.estimatedGrossYieldBps)}</dd>
          </div>
        )}
      </dl>
      {leg.legStatus === "deferred" && (
        <p className="text-muted-foreground text-xs">
          Follow up {formatDate(leg.deferredUntil)}
          {leg.deferralReason ? `. ${leg.deferralReason}` : ""}
        </p>
      )}
      {leg.lostDetail && (
        <p className="text-muted-foreground text-xs">
          {LOST_REASON_LABELS[leg.lostDetail.lostReason]}
          {leg.lostDetail.competitorAgency ? ` to ${leg.lostDetail.competitorAgency}` : ""}
          {leg.lostDetail.competitorLockInEndsOn
            ? `. Their contract ends ${formatDate(leg.lostDetail.competitorLockInEndsOn)}`
            : ""}
        </p>
      )}
      {leg.legStatus === "lost" && (
        <CompetitorListingFacts
          leg={leg}
          onEdit={() => onOpenDialog({ kind: "competitor_listing", leg: leg.kind })}
        />
      )}
      {leg.cancellationReason && (
        <p className="text-muted-foreground text-xs">Cancelled: {leg.cancellationReason}</p>
      )}
      {!locked && (
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => onOpenDialog({ kind: "defer_leg", leg: leg.kind })}
            size="xs"
            variant="outline"
          >
            Defer
          </Button>
          <Button
            onClick={() => onOpenDialog({ kind: "mark_lost", leg: leg.kind })}
            size="xs"
            variant="outline"
          >
            Mark lost
          </Button>
          <Button
            onClick={() => onOpenDialog({ kind: "cancel_leg", leg: leg.kind })}
            size="xs"
            variant="ghost"
          >
            Cancel leg
          </Button>
        </div>
      )}
    </div>
  )
}

function AppointmentHistory({
  valuation,
  workspace,
}: {
  valuation: Valuation
  workspace: Workspace | undefined
}): React.ReactElement {
  const rows = valuation.appointments.toSorted((a, b) => b.startAt.localeCompare(a.startAt))
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Appointment history</CardTitle>
        <CardDescription>Every attempt on this valuation.</CardDescription>
      </CardHeader>
      <CardPanel>
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">No appointments yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Valuers</TableHead>
                <TableHead>Notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((appointment) => {
                const meta = APPOINTMENT_STATUS_META[appointment.status]
                const note = appointment.noShowReason
                  ? NO_SHOW_REASON_LABELS[appointment.noShowReason]
                  : (appointment.cancellationReason ?? "")
                return (
                  <TableRow key={appointment.id}>
                    <TableCell className="tabular-nums">
                      {formatDateTime(appointment.startAt)}
                    </TableCell>
                    <TableCell>
                      <StatusPill label={meta.label} tone={meta.tone} />
                    </TableCell>
                    <TableCell>{staffNames(workspace, appointment.valuerUserIds)}</TableCell>
                    <TableCell className="max-w-64 truncate text-muted-foreground">
                      {note}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </CardPanel>
    </Card>
  )
}

export function OverviewTab({
  valuation,
  workspace,
  onOpenDialog,
  onOpenVisit,
}: {
  valuation: Valuation
  workspace: Workspace | undefined
  onOpenDialog: (dialog: ValuationDialog) => void
  onOpenVisit: () => void
}): React.ReactElement {
  const legs = [valuation.salesLeg, valuation.lettingsLeg].filter((leg) => leg !== null)
  const missingLeg =
    valuation.salesLeg === null ? "sales" : valuation.lettingsLeg === null ? "lettings" : null
  const canConvert = legs.some((leg) => CONVERTIBLE_LEG_STATUSES.has(leg.legStatus))
  const outcome = OUTCOME_META[valuation.overallOutcome]
  const escalate =
    valuation.appointmentStatus === "not_attended" &&
    valuation.noShowCount >= VALUATION_APPOINTMENTS.noShowMaxRebooks

  return (
    <div className="flex flex-col gap-5">
      {escalate && (
        <Alert variant="warning">
          <UserXIcon />
          <AlertTitle>The owner has missed {valuation.noShowCount} appointments</AlertTitle>
          <AlertDescription>
            Defer the legs with a follow-up date, or mark them lost as unresponsive.
          </AlertDescription>
        </Alert>
      )}

      <AppointmentCard
        onOpenDialog={onOpenDialog}
        onOpenVisit={onOpenVisit}
        valuation={valuation}
        workspace={workspace}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Outcome</CardTitle>
          <CardDescription>Each leg is decided on its own.</CardDescription>
          <CardAction>
            <StatusPill label={outcome.label} tone={outcome.tone} />
          </CardAction>
        </CardHeader>
        <CardPanel className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {legs.map((leg) => (
              <LegCard key={leg.kind} leg={leg} onOpenDialog={onOpenDialog} workspace={workspace} />
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {canConvert && (
              <Button onClick={() => onOpenDialog({ kind: "convert" })} size="sm">
                <ArrowRightLeftIcon />
                Convert to instructions
              </Button>
            )}
            {missingLeg && valuation.appointmentStatus !== "cancelled" && (
              <Button
                onClick={() => onOpenDialog({ kind: "add_leg", leg: missingLeg })}
                size="sm"
                variant="outline"
              >
                <PlusIcon />
                Add {LEG_KIND_LABELS[missingLeg].toLowerCase()} leg
              </Button>
            )}
          </div>
        </CardPanel>
      </Card>

      <AppointmentHistory valuation={valuation} workspace={workspace} />
    </div>
  )
}
