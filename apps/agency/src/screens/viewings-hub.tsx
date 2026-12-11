import { useDeferredValue, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CalendarPlusIcon, KeyRoundIcon } from "lucide-react"
import { VIEWING_LIMITS, type Viewing, type KeySummary } from "@proply/contracts/viewing"
import { Button } from "@proply/ui/components/button"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { Input } from "@proply/ui/components/input"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { SelectField } from "@proply/ui/components/settings-select-field"
import { SettingsFact, SettingsSection } from "@proply/ui/components/settings-section"
import { Skeleton } from "@proply/ui/components/skeleton"
import { StatusPill } from "@proply/ui/components/status-dot"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@proply/ui/components/table"
import { Tabs, TabsList, TabsTab } from "@proply/ui/components/tabs"
import { rpc } from "../lib/rpc"
import { useStaffAccess } from "./instructions/shared/queries"
import {
  formatDateTime,
  londonToday,
  shiftIsoDate,
  formatPercent,
} from "./instructions/shared/format"
import { type Action, type Command, type Receipt, failure, label, titles } from "./viewings/actions"
import { ViewingActionDialog } from "./viewings/dialog"

const tabs = { listing: "Listings", diary: "Diary", follow: "Follow-ups", keys: "Keys" }
type Mode = keyof typeof tabs
interface Scope {
  propertyId?: string
  listingId?: string
  start?: Mode
}
const status = (v: Viewing) => (
  <StatusPill
    label={label(v.status)}
    tone={
      v.status === "attended" || v.status === "confirmed"
        ? "success"
        : v.status === "cancelled" || v.status === "no_show"
          ? "neutral"
          : "warning"
    }
  />
)
const percentage = (bps: number) => formatPercent(bps / 100)
const flag = (text: string, done: boolean) => (
  <StatusPill
    tone={done ? "success" : "warning"}
    label={text + (done ? " confirmed" : " pending")}
  />
)
const queryError = (q: { error: unknown; refetch: () => Promise<unknown> }) => (
  <ErrorAlert {...failure(q.error)} onRetry={() => void q.refetch()} />
)
const time = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", timeStyle: "short" }).format(
    new Date(iso),
  )

export function ViewingsHubScreen({ propertyId, listingId, start = "listing" }: Scope) {
  const { workspace } = useStaffAccess()
  const cache = useQueryClient()
  const reassign = useMutation({
    mutationFn: ({ viewing, keySetId }: { viewing: Viewing; keySetId: string }) =>
      rpc.agency((c) =>
        c.ViewingUpdate({
          viewingId: viewing.id,
          version: viewing.version,
          access: { ...viewing.access, keySetId },
        }),
      ),
    retry: false,
    onSuccess: () => cache.invalidateQueries({ queryKey: ["viewing"] }),
  })
  const repair = useMutation({
    mutationFn: (target: { viewingId: string; keySetId: string }) =>
      rpc.agency((c) => c.ViewingRaiseLocksmith(target)),
    retry: false,
  })
  const embedded = !!propertyId
  const [mode, setMode] = useState<Mode>(start)
  const [search, setSearch] = useState("")
  const [chosen, choose] = useState("")
  const [selected, select] = useState("")
  const [command, setCommand] = useState<Command | null>(null)
  const [branch, setBranch] = useState("")
  const [all, setAll] = useState(start !== "follow")
  const [fromDate, from] = useState(londonToday)
  const [toDate, to] = useState(() => shiftIsoDate(londonToday(), VIEWING_LIMITS.diaryDays - 1))
  const [overdue, includeOverdue] = useState(true)
  const filter = useDeferredValue(search.trim())
  const scope = branch ? { branchId: branch } : {}
  const searchBy = listingId || filter
  const deskFilters = {
    ...scope,
    ...(propertyId && { propertyId }),
    ...(searchBy && { search: searchBy }),
  }
  const desk = useQuery({
    queryKey: ["viewing", "desk", deskFilters],
    queryFn: () => rpc.agency((c) => c.ViewingDesk(deskFilters)),
    enabled: mode === "listing" || mode === "keys",
    retry: false,
  })
  const choices = desk.data?.listings ?? []
  const listing =
    choices.find((l) => l.id === (listingId || chosen)) ?? (listingId ? undefined : choices[0])
  const currentListingId = listing?.id ?? ""
  const visits = useQuery({
    queryKey: ["viewing", "listing", currentListingId],
    queryFn: () => rpc.agency((c) => c.ViewingListForListing({ listingId: currentListingId })),
    enabled: !!currentListingId && mode === "listing",
    retry: false,
  })
  const leads = useQuery({
    queryKey: ["viewing", "demand", currentListingId],
    queryFn: () => rpc.agency((c) => c.ViewingListDemand({ listingId: currentListingId })),
    enabled: !!currentListingId && mode === "listing",
    retry: false,
  })
  const summary = useQuery({
    queryKey: ["viewing", "summary", currentListingId],
    queryFn: () => rpc.agency((c) => c.ViewingGetListingSummary({ listingId: currentListingId })),
    enabled: !!currentListingId && mode === "listing",
    retry: false,
  })
  const dates = { ...scope, fromDate, toDate, allUsers: all }
  const diary = useQuery({
    queryKey: ["viewing", "diary", dates],
    queryFn: () => rpc.agency((c) => c.ViewingListDiary(dates)),
    enabled: mode === "diary" && !!fromDate && !!toDate,
    retry: false,
  })
  const queue = useQuery({
    queryKey: ["viewing", "follow", dates, overdue],
    queryFn: () => rpc.agency((c) => c.ViewingListFollowUps({ ...dates, dashboard: overdue })),
    enabled: mode === "follow" && !!fromDate && !!toDate,
    retry: false,
  })
  const keys = desk.data?.keys ?? []
  const sets = keys.filter(
    (k) => k.propertyId === listing?.propertyId && k.branchId === listing.branchId,
  )
  const staff = (id: string) =>
    workspace?.staff.find((p) => p.userId === id)?.name ?? "Staff member"
  const navigate = (targetListingId: string, viewingId = "") => {
    choose(targetListingId)
    setSearch(targetListingId)
    select(viewingId)

    setMode("listing")
  }
  const open = (action: Action, viewing?: Viewing) => {
    if (listing) setCommand({ action, listing, ...(viewing && { viewing }) })
  }
  const close = (result?: Receipt) => {
    if (result?.selected) {
      select(result.selected)
    }
    setCommand(null)
  }
  const onCalendar = mode === "diary" || mode === "follow"
  const list = mode === "diary" ? diary : mode === "follow" ? queue : visits
  const rows = list.data ?? []
  const v = rows.find((row) => row.id === selected) ?? rows[0]
  const key = sets.find((k) => k.id === v?.access.keySetId)
  const active = v && !["cancelled", "attended", "no_show"].includes(v.status)
  const canConfirm =
    active &&
    !v.provisional &&
    v.status !== "awaiting_tenant_notice" &&
    !v.accessBlockedReason &&
    !v.rescheduleRequest
  const action = (value: Action, primary = false) => (
    <Button
      type="button"
      size="sm"
      variant={primary ? "default" : "outline"}
      onClick={() => open(value, v)}
    >
      {titles[value]}
    </Button>
  )
  const stats = summary.data
  const register = (data: readonly KeySummary[]) => (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Key tag</TableHead>
          <TableHead>Property</TableHead>
          <TableHead>Custody</TableHead>
          <TableHead>Due back</TableHead>
          <TableHead>Visit</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.map((k) => {
          const property = choices.find(
            (p) => p.propertyId === k.propertyId && p.branchId === k.branchId,
          )
          return (
            <TableRow key={k.id}>
              <TableCell>{k.tag}</TableCell>
              <TableCell>{property?.address}</TableCell>
              <TableCell>
                <div className="flex items-center gap-2">
                  <StatusPill
                    label={label(k.status)}
                    tone={
                      k.status === "lost"
                        ? "destructive"
                        : k.status === "checked_in"
                          ? "success"
                          : "warning"
                    }
                  />
                  {k.holderUserId && staff(k.holderUserId)}
                </div>
              </TableCell>
              <TableCell>{formatDateTime(k.expectedReturnAt, "—")}</TableCell>
              <TableCell>
                {property && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      navigate(k.listingId ?? property.id, k.viewingId ?? k.incidentViewingId ?? "")
                    }
                  >
                    Open listing
                  </Button>
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
  return (
    <div className={embedded ? "flex flex-col gap-4" : "flex min-h-full flex-col gap-5 p-4 sm:p-6"}>
      {!embedded && (
        <>
          <PageHeader
            title={
              start === "keys" ? "Key register" : start === "diary" ? "Viewing diary" : "Viewings"
            }
            description="Manage appointments, access and feedback across your branches."
            actions={
              <SelectField
                label="Branch"
                hideLabel
                options={[
                  { value: "", label: "All branches" },
                  ...(workspace?.branches.map((b) => ({ value: b.id, label: b.name })) ?? []),
                ]}
                value={branch}
                onValueChange={(id) => {
                  setBranch(id)
                  setSearch("")
                  choose("")
                  select("")
                }}
              />
            }
          />
          <Tabs
            value={mode}
            onValueChange={(value) => {
              if (
                value === "listing" ||
                value === "diary" ||
                value === "follow" ||
                value === "keys"
              )
                setMode(value)
            }}
          >
            <TabsList>
              {Object.entries(tabs).map(([value, title]) => (
                <TabsTab value={value} key={value}>
                  {title}
                </TabsTab>
              ))}
            </TabsList>
          </Tabs>
        </>
      )}
      {onCalendar ? (
        <SettingsSection
          title={mode === "diary" ? "Viewing appointments" : "Due for follow-up"}
          description={
            mode === "diary"
              ? "All times are UK local time. Select an appointment to manage it."
              : "Shows attended viewings and past confirmations awaiting an outcome."
          }
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field>
              <FieldLabel>From</FieldLabel>
              <Input
                type="date"
                value={fromDate}
                disabled={mode === "follow" && overdue}
                onChange={(e) => from(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel>To</FieldLabel>
              <Input type="date" value={toDate} onChange={(e) => to(e.target.value)} />
            </Field>
            <SelectField
              label="Assigned to"
              value={all ? "all" : "me"}
              options={[
                { value: "all", label: "All staff" },
                { value: "me", label: "Me" },
              ]}
              onValueChange={(next) => setAll(next === "all")}
            />
            {mode === "follow" && (
              <SelectField
                label="Overdue"
                value={overdue ? "include" : "range"}
                options={[
                  { value: "include", label: "Include earlier dates" },
                  { value: "range", label: "Selected dates only" },
                ]}
                onValueChange={(next) => includeOverdue(next === "include")}
              />
            )}
          </div>
        </SettingsSection>
      ) : (
        <>
          <SettingsSection
            title={mode === "keys" ? "Property keys" : "Viewing arrangements"}
            description={
              listingId ? undefined : "Search by address, postcode or listing reference."
            }
            action={
              listing &&
              mode === "listing" && (
                <>
                  <Button variant="outline" size="sm" onClick={() => open("enquiry")}>
                    Log enquiry
                  </Button>
                  <Button size="sm" onClick={() => open("book")}>
                    <CalendarPlusIcon />
                    Book viewing
                  </Button>
                </>
              )
            }
          >
            <div className="grid items-end gap-3 md:grid-cols-2">
              {!embedded && (
                <Field>
                  <FieldLabel>Search listings</FieldLabel>
                  <Input
                    type="search"
                    value={search}
                    placeholder="Address or postcode"
                    onChange={(e) => {
                      setSearch(e.target.value)
                      choose("")
                      select("")
                    }}
                  />
                </Field>
              )}
              {!listingId && choices.length > 0 && (
                <SelectField
                  label="Listing"
                  options={choices.map((l) => ({
                    value: l.id,
                    label: label(l.kind) + " — " + l.address + " (" + label(l.status) + ")",
                  }))}
                  value={currentListingId}
                  onValueChange={(id) => {
                    choose(id)
                    select("")
                  }}
                />
              )}
            </div>
            {desk.isPending ? (
              <Skeleton className="h-12" />
            ) : desk.isError ? (
              queryError(desk)
            ) : !listing ? (
              <p className="text-sm text-muted-foreground">
                No matching listings in your branches.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <StatusPill
                    tone={listing.effectivelyOnMarket ? "success" : "neutral"}
                    label={label(listing.status)}
                  />
                  <span>{label(listing.kind)}</span>
                  <span>{label(listing.access.occupantType)}</span>
                  <span>{label(listing.access.accessMethod)}</span>
                  <Button size="sm" variant="outline" onClick={() => open("defaults")}>
                    Set access defaults
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => open("lockbox")}>
                    {titles.lockbox}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => open("register")}>
                    <KeyRoundIcon />
                    Register keys
                  </Button>
                </div>
                {mode === "keys" ? (
                  keys.length ? (
                    register(keys)
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No key sets registered for these properties.
                    </p>
                  )
                ) : (
                  sets.length > 0 && (
                    <details className="text-sm">
                      <summary className="cursor-pointer">Property keys ({sets.length})</summary>
                      {register(sets)}
                    </details>
                  )
                )}
              </>
            )}
          </SettingsSection>
        </>
      )}
      {mode === "listing" && listing && leads.isError && queryError(leads)}
      {mode === "listing" && listing && leads.data && leads.data.length > 0 && (
        <SettingsSection
          title="Enquiries and new matches"
          description="Choose the applicant to book a visit using their existing details."
        >
          {leads.data.map((lead) => (
            <div
              className="flex flex-wrap items-center justify-between gap-3 text-sm"
              key={lead.id}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{lead.displayName}</span>
                <StatusPill label={label(lead.source)} tone="info" />
                {lead.reference && <span className="text-muted-foreground">{lead.reference}</span>}
                {lead.noShowCount > 0 && (
                  <StatusPill label={"Recent no-shows (" + lead.noShowCount + ")"} tone="warning" />
                )}
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setCommand({ action: "book", listing, lead })}
              >
                Book viewing
              </Button>
            </div>
          ))}
        </SettingsSection>
      )}
      {mode === "listing" && listing && summary.isError && queryError(summary)}
      {mode === "listing" && listing && stats && (
        <SettingsSection title="Marketing results" tone="muted">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <SettingsFact label="Booked" value={stats.totalBookedCount} />
            <SettingsFact label="Attended" value={stats.attendedCount} />
            <SettingsFact label="Offers" value={stats.offersCount} />
            <SettingsFact
              label="Viewing to offer"
              value={percentage(stats.viewingToOfferRateBps)}
            />
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer">Price feedback and attendance</summary>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <SettingsFact label="Unique applicants" value={stats.uniqueAttendedApplicants} />
              <SettingsFact
                label="No-shows"
                value={stats.noShowCount + " (" + percentage(stats.noShowRateBps) + ")"}
              />
              <SettingsFact
                label="Follow-on viewings"
                value={
                  stats.secondViewingCount + " (" + percentage(stats.secondViewingRateBps) + ")"
                }
              />
              <SettingsFact label="Cancellations" value={stats.cancelledCount} />
              {Object.entries(stats.pricePerceptionBreakdown).map(([k, n]) => (
                <SettingsFact key={k} label={label(k)} value={n} />
              ))}
              <SettingsFact label="Portal enquiries" value={stats.portalEnquiries} />
              <SettingsFact label="Matches sent" value={stats.matchesSent} />
            </div>
            <p className="mt-3">
              Cancellations by{" "}
              {Object.entries(stats.cancelledBy)
                .map(([k, n]) => k + " (" + n + ")")
                .join(", ")}
            </p>
            <p className="mt-2">
              Top concerns —{" "}
              {stats.topObjections.map((o) => label(o.tag) + " (" + o.count + ")").join(", ") ||
                "None recorded"}
            </p>
            {stats.sharedSummaries.map((s, index) => (
              <p className="mt-2" key={s + index}>
                {s}
              </p>
            ))}
          </details>
        </SettingsSection>
      )}
      {(onCalendar || (mode === "listing" && listing)) && (
        <SettingsSection
          title={mode === "follow" ? "Follow-up queue" : "Appointments"}
          description={rows.length + " records"}
        >
          {list.isError ? (
            queryError(list)
          ) : list.isPending ? (
            <Skeleton className="h-20" />
          ) : rows.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {mode === "follow" ? "No follow-ups due." : "No appointments found."}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{mode === "follow" ? "Due" : "Start"}</TableHead>
                  <TableHead>Applicant</TableHead>
                  {onCalendar && <TableHead>Listing</TableHead>}
                  <TableHead>Negotiator</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Outcome</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow
                    key={row.id}
                    data-state={!onCalendar && v?.id === row.id ? "selected" : undefined}
                  >
                    <TableCell>
                      {formatDateTime(mode === "follow" ? row.followUpDueAt : row.startAt)}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="link"
                        size="sm"
                        onClick={() => {
                          if (onCalendar) navigate(row.listingId, row.id)
                          else {
                            select(row.id)
                          }
                        }}
                      >
                        {row.applicantName}
                      </Button>
                    </TableCell>
                    {onCalendar && <TableCell>{row.address}</TableCell>}
                    <TableCell>{staff(row.assignedUserId)}</TableCell>
                    <TableCell>{status(row)}</TableCell>
                    <TableCell>
                      {row.status === "attended" || row.status === "no_show"
                        ? label(row.outcome)
                        : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SettingsSection>
      )}
      {mode === "listing" && listing && v && (
        <SettingsSection
          title={v.applicantName}
          description={formatDateTime(v.startAt) + " to " + time(v.endAt) + " UK time"}
          action={status(v)}
        >
          <div className="flex flex-wrap gap-3 text-sm">
            <span>{v.applicantPhone}</span>
            <span>{v.applicantEmail}</span>
            <span>{label(v.viewingMode)}</span>
            {v.parentViewingId && (
              <Button
                variant="link"
                size="xs"
                onClick={() => {
                  select(v.parentViewingId ?? "")
                }}
              >
                Previous viewing
              </Button>
            )}
          </div>
          {v.noShowCount > 0 && (
            <ErrorAlert variant="warning" title={"Recent no-shows (" + v.noShowCount + ")"} />
          )}
          {v.rescheduleRequest && (
            <ErrorAlert
              variant="warning"
              title="Change of time requested"
              message={v.rescheduleRequest}
            />
          )}
          {v.accessBlockedReason && (
            <ErrorAlert title="Access blocked" message={label(v.accessBlockedReason)} />
          )}
          {v.cancellationReason && (
            <ErrorAlert
              variant="default"
              title={"Cancelled by " + v.cancelledBy}
              message={label(v.cancellationReason)}
            />
          )}
          {active && (
            <>
              <div className="flex flex-wrap gap-2">
                {v.access.viewingArrangements !== "unaccompanied" &&
                  flag("Agent", v.agentConfirmed)}
                {flag("Applicant", v.applicantConfirmed)}
                {v.access.occupantType !== "vacant" && flag("Occupier", v.occupantConfirmed)}
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <SettingsFact label="Entry" value={label(v.access.accessMethod)} />
                <SettingsFact label="Arrangements" value={label(v.access.viewingArrangements)} />
                <SettingsFact label="Follow-up" value={formatDateTime(v.followUpDueAt, "Off")} />
              </div>
              {v.access.viewingInstructions && (
                <p className="text-sm">{v.access.viewingInstructions}</p>
              )}
              {v.tenancyId && (
                <ErrorAlert
                  title={
                    v.occupantNoticeSentAt
                      ? "Notice recorded on " + formatDateTime(v.occupantNoticeSentAt)
                      : "Written notice required"
                  }
                  variant={v.shortNotice || !v.occupantNoticeSentAt ? "warning" : "default"}
                  message={
                    v.shortNotice
                      ? "Each adult must accept short notice through their private link."
                      : "Verify delivery to all adult occupiers."
                  }
                  items={v.affectedOccupierPartyIds.map(
                    (id) =>
                      (v.recipients.find((p) => p.id === id)?.displayName ?? id) +
                      (v.noticeWaiverPartyIds.includes(id) ? " (agreed)" : ""),
                  )}
                />
              )}
              <div className="flex flex-wrap gap-2">
                {v.provisional && action("promote", true)}
                {v.status === "awaiting_tenant_notice" && action("notice", true)}
                {canConfirm && (
                  <>
                    {!v.agentConfirmed &&
                      v.access.viewingArrangements !== "unaccompanied" &&
                      action("agent", true)}
                    {!v.applicantConfirmed && action("applicant")}
                    {!v.occupantConfirmed && v.access.occupantType === "owner" && action("owner")}
                    {!v.occupantConfirmed && v.tenancyId && !v.shortNotice && action("tenant")}
                    {v.siteVisitId && action("add")}
                    {action("link")}
                  </>
                )}
                {v.tenancyId && !v.provisional && !v.occupantAccessRefused && (
                  <>
                    {action("refuse")}
                    {action("alternative")}
                  </>
                )}
                {v.status === "confirmed" && (
                  <>
                    {v.access.accessMethod === "lockbox" && action("reveal")}
                    {action("attend", true)}
                    {action("missed")}
                  </>
                )}
                {v.viewingMode === "open_house" &&
                  v.status === "awaiting_confirmation" &&
                  !v.applicantConfirmed &&
                  action("attend")}
              </div>
              <div className="flex flex-wrap gap-2">
                {action("access")}
                {action("move")}
                {action("cancel")}
              </div>
            </>
          )}
          {key && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <KeyRoundIcon className="size-4" />
              {key.tag}
              <StatusPill
                label={label(key.status)}
                tone={key.status === "lost" ? "destructive" : "neutral"}
              />
              {active && key.status === "lost" && (
                <>
                  {sets.some((s) => s.status === "checked_in") ? (
                    <>
                      <p>Changing keys resets notice and confirmations for the whole visit.</p>
                      {sets
                        .filter((s) => s.status === "checked_in")
                        .map((s) => (
                          <Button
                            key={s.id}
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={reassign.isPending}
                            onClick={() => reassign.mutate({ viewing: v, keySetId: s.id })}
                          >
                            Use spare {s.tag}
                          </Button>
                        ))}
                    </>
                  ) : (
                    <p>Change the access method or arrange a new visit.</p>
                  )}
                  {reassign.isError && reassign.variables.viewing.id === v.id && (
                    <ErrorAlert {...failure(reassign.error)} />
                  )}
                </>
              )}
              {key.status === "checked_in" && v.status === "confirmed" && action("checkout")}
              {key.viewingId === v.id && v.status === "no_show" && (
                <ErrorAlert title="Return the checked-out keys" variant="warning" />
              )}
              {key.viewingId === v.id && key.holderUserId === workspace?.me.userId && (
                <>
                  {action("checkin")}
                  {action("lost")}
                </>
              )}
            </div>
          )}
          {sets
            .filter((k) => k.incidentViewingId === v.id && k.status === "lost")
            .map((k) => {
              const current = repair.variables?.keySetId === k.id
              return (
                <SettingsSection
                  key={k.id}
                  title={"Lost keys — " + k.tag}
                  description="Contact the property owners and all adult occupiers immediately. Raising a repair records an emergency issue without dispatching a contractor."
                >
                  {current && repair.isSuccess ? (
                    <SettingsFact label="Locksmith repair" value={repair.data.issueId} />
                  ) : (
                    <Button
                      type="button"
                      disabled={repair.isPending}
                      loading={current && repair.isPending}
                      onClick={() => repair.mutate({ viewingId: v.id, keySetId: k.id })}
                    >
                      Raise locksmith repair
                    </Button>
                  )}
                  {current && repair.isError && <ErrorAlert {...failure(repair.error)} />}
                </SettingsSection>
              )
            })}
          {v.qualification && (
            <details className="text-sm">
              <summary className="cursor-pointer">Applicant requirements</summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {Object.entries(v.qualification).map(([name, value]) => (
                  <SettingsFact
                    key={name}
                    label={label(name.replace(/[A-Z]/g, (c) => " " + c.toLowerCase()))}
                    value={label(String(value))}
                  />
                ))}
              </div>
            </details>
          )}
          {v.status === "attended" && (
            <>
              <div className="grid gap-2 sm:grid-cols-3">
                <SettingsFact label="Outcome" value={label(v.outcome)} />
                <SettingsFact
                  label="Follow-up"
                  value={
                    v.outcome === "awaiting_follow_up"
                      ? formatDateTime(v.followUpDueAt, "Off")
                      : "Complete"
                  }
                />
                <SettingsFact
                  label="Owner report"
                  value={
                    v.ownerViewedAt
                      ? "Read " + formatDateTime(v.ownerViewedAt)
                      : v.sharedWithOwnerAt
                        ? "Shared " + formatDateTime(v.sharedWithOwnerAt)
                        : "Private"
                  }
                />
              </div>
              {v.feedback && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <SettingsFact
                    label="Applicant comments"
                    value={v.feedback.applicantComments || "None"}
                  />
                  <SettingsFact
                    label="Private staff notes"
                    value={v.feedback.internalNotes || "None"}
                  />
                  <SettingsFact
                    label="Owner summary"
                    value={v.feedback.vendorSafeSummary || "Not written"}
                  />
                  <SettingsFact
                    label="Price"
                    value={label(v.feedback.pricePerception ?? "unrated")}
                  />
                </div>
              )}
            </>
          )}
          {v.convertedOfferId && <SettingsFact label="Linked offer" value={v.convertedOfferId} />}
          <div className="flex flex-wrap gap-2">
            {!v.convertedOfferId &&
              v.status !== "cancelled" &&
              v.status !== "no_show" &&
              action("follow")}
            {v.status === "attended" && !v.convertedOfferId && (
              <>
                {action("feedback", true)}
                {action("offer")}
              </>
            )}
            {v.status === "attended" && v.feedback && !v.sharedWithOwnerAt && action("share")}
            {v.status === "attended" &&
              (v.sharedWithOwnerAt || !v.convertedOfferId) &&
              action("link")}
            {(v.status === "no_show" || v.status === "attended") && !v.convertedOfferId && (
              <>
                {action("next")}
                {!v.feedback && action("correct")}
              </>
            )}
          </div>
        </SettingsSection>
      )}
      {command && <ViewingActionDialog command={command} keys={sets} onClose={close} />}
    </div>
  )
}
