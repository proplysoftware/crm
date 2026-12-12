import { useQuery } from "@tanstack/react-query"
import { ArrowLeftIcon, ArrowRightIcon, RefreshCwIcon } from "lucide-react"
import type { Link } from "@proply/contracts/lettings"
import { ActionFieldsDialog } from "@proply/ui/components/action-fields-dialog"
import { AppraisalDefinitionList } from "@proply/ui/components/appraisal-definition-list"
import { Button } from "@proply/ui/components/button"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { RecordMetaGrid, RecordSection, RecordTimeline } from "@proply/ui/components/record-drawer"
import { StatusPill } from "@proply/ui/components/status-dot"
import { rpc } from "../lib/rpc"
import { useLettingEditor } from "./lettings/editor"
import {
  actions,
  day,
  errorProps,
  human,
  labels,
  money,
  rent,
  titles,
  tone,
} from "./lettings/labels"

export function TenancyDetailScreen({ target }: { target: Link }) {
  const { show, open, dialog, role, back, workspace } = useLettingEditor()
  const query = useQuery({
    queryKey: ["lettings", target.kind, target.id],
    queryFn: () => rpc.agency((c) => c.LettingsGet(target)),
  })
  const d = query.data
  const t = d?.tenancy
  const hd = d?.holding
  const next = d?.next,
    previous = d?.previous
  const options = d ? actions(d, role) : []
  const managed = role === "manager" || role === "admin" || role === "accounts"
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5 overflow-auto p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => back(target.kind)} size="sm" variant="ghost">
          <ArrowLeftIcon />
          {titles[target.kind]}
        </Button>
        {previous && (
          <Button onClick={() => show(previous)} size="sm" variant="outline">
            View {previous.kind}
          </Button>
        )}
        {next && (
          <Button onClick={() => show(next)} size="sm">
            View {next.kind}
            <ArrowRightIcon />
          </Button>
        )}
        <Button
          aria-label="Refresh"
          className="ms-auto"
          loading={query.isFetching}
          onClick={() => void query.refetch()}
          size="icon-sm"
          variant="outline"
        >
          <RefreshCwIcon />
        </Button>
      </div>
      {query.error ? (
        <ErrorAlert {...errorProps(query.error)} onRetry={() => void query.refetch()} />
      ) : !d ? (
        <p role="status">Loading record…</p>
      ) : (
        <>
          <PageHeader
            badge={<StatusPill label={human(d.status)} tone={tone(d.status)} />}
            description={d.address}
            title={d.reference}
          />
          {options.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {options.map((tag) => (
                <Button
                  key={tag}
                  onClick={() => open(tag, d)}
                  size="sm"
                  variant={
                    ["activate", "acceptApplication", "acceptOffer", "checkIn"].includes(tag)
                      ? "default"
                      : "outline"
                  }
                >
                  {labels[tag]}
                </Button>
              ))}
            </div>
          )}
          {d.blockers.length > 0 && (
            <ErrorAlert
              items={d.blockers}
              title={t ? "Before activation" : "Before opening the tenancy"}
              variant="warning"
            />
          )}
          {t?.tdpStatutoryBreach && (
            <ErrorAlert
              title="Deposit deadline missed"
              message="Escalate to the branch manager and review the protection record."
            />
          )}
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)]">
            <div className="flex min-w-0 flex-col gap-5">
              <RecordSection title="Agreed terms">
                <RecordMetaGrid
                  items={[
                    { label: "Rent", value: rent(d) },
                    { label: "Start date", value: day(d.startDate) },
                    { label: "Tenancy", value: human(d.tenancyType) },
                    { label: "Term", value: d.termMonths ? d.termMonths + " months" : "Periodic" },
                    { label: "Service", value: human(d.serviceLevel) },
                    {
                      label: "Property",
                      value: d.roomId ? human(d.roomId) : d.isHmo ? "Joint HMO" : "Whole property",
                    },
                    ...(d.offer
                      ? [
                          { label: "Pets", value: d.offer.pets ? "Yes" : "No" },
                          { label: "Smokers", value: d.offer.smokers ? "Yes" : "No" },
                        ]
                      : [
                          { label: "Deposit", value: money(d.depositPence) },
                          {
                            label: "Deposit limit",
                            value: d.depositCap === null ? "Exempt" : money(d.depositCap),
                          },
                        ]),
                    ...(t
                      ? [
                          { label: "Next rent due", value: day(t.nextRentDueDate) },
                          { label: "Next inspection", value: day(t.nextInspectionDate) },
                        ]
                      : []),
                  ]}
                />
                {d.offer?.conditions && <p className="text-sm">{d.offer.conditions}</p>}
                {d.reason && <p className="text-sm">{d.reason}</p>}
              </RecordSection>
              <RecordSection title={d.offer ? "Applicant" : "Household and checks"}>
                {d.members.map((m) => (
                  <AppraisalDefinitionList
                    key={m.partyId}
                    items={[
                      {
                        id: "name",
                        label: human(m.role),
                        value: m.name,
                        meta: m.dateOfBirth ? day(m.dateOfBirth) : human(m.kind),
                      },
                      ...(d.offer
                        ? []
                        : [
                            { id: "rent", label: "Rent share", value: money(m.rentSharePence) },
                            {
                              id: "income",
                              label: "Required annual income",
                              value: money(m.requiredIncomePence),
                            },
                          ]),
                      ...d.checks
                        .filter((c) => c.partyId === m.partyId)
                        .map((c) => ({
                          id: c.kind,
                          label: human(c.kind),
                          value: human(c.result),
                          meta: c.followUpOn
                            ? "Follow up by " + day(c.followUpOn)
                            : "Checked " + day(c.checkedOn),
                        })),
                    ]}
                  />
                ))}
              </RecordSection>
              {t && (
                <RecordSection
                  title="Signed documents"
                  action={
                    <Button render={<a href="/documents" />} size="sm" variant="outline">
                      Documents
                    </Button>
                  }
                >
                  <p className="break-all text-muted-foreground text-sm">
                    Link the agreement and any guarantor deed to {t.id}.
                  </p>
                  {d.envelopes.length > 0 && (
                    <AppraisalDefinitionList
                      items={d.envelopes.map((e) => ({
                        id: e.id,
                        label: e.title,
                        value: human(e.status),
                        meta: e.sealed
                          ? "Signed copy and audit certificate available"
                          : e.status === "completed"
                            ? "Waiting for signed files"
                            : undefined,
                      }))}
                    />
                  )}
                </RecordSection>
              )}
              {t && (
                <RecordSection title="Move-in account">
                  <div className="flex flex-wrap gap-2">
                    {managed && (
                      <Button render={<a href="/accounts" />} size="sm" variant="outline">
                        Accounts
                      </Button>
                    )}
                    {managed && (
                      <Button render={<a href="/accounts/arrears" />} size="sm" variant="outline">
                        Arrears
                      </Button>
                    )}
                    {["active", "ending"].includes(t.status) && (
                      <Button
                        render={
                          <a href={"/tenancies/" + encodeURIComponent(t.id) + "/lifecycle"} />
                        }
                        size="sm"
                        variant="outline"
                      >
                        Tenancy lifecycle
                        <ArrowRightIcon />
                      </Button>
                    )}
                  </div>
                  {d.charges.length > 0 ? (
                    <AppraisalDefinitionList
                      items={d.charges.map((c) => ({
                        id: c.id,
                        label: human(c.kind),
                        value: money(c.totalPence),
                        meta: human(c.status) + " (" + money(c.balancePence) + " outstanding)",
                      }))}
                    />
                  ) : (
                    <p className="text-muted-foreground text-sm">
                      {t.serviceLevel === "let_only"
                        ? "The landlord collects the rent and deposit."
                        : "No opening charges."}
                    </p>
                  )}
                </RecordSection>
              )}
              {d.inspection && (
                <RecordSection title="Completed handover">
                  <AppraisalDefinitionList
                    items={[
                      {
                        id: "date",
                        label: "Keys issued",
                        value: day(d.inspection.date),
                        meta: d.members.find((m) => m.partyId === d.inspection?.recipientPartyId)
                          ?.name,
                      },
                      { id: "alarm", label: "Alarm test", value: d.inspection.alarmTestProof },
                      { id: "inventory", label: "Inventory", value: d.inspection.inventory },
                      ...d.inspection.readings.map((r) => ({
                        id: r.utility,
                        label: human(r.utility),
                        value: r.reading,
                        meta: r.photo,
                      })),
                    ]}
                  />
                </RecordSection>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-5">
              {d.kind !== "offer" && (
                <RecordSection title="Holding deposit">
                  <RecordMetaGrid
                    items={[
                      { label: "Amount", value: hd ? money(hd.amountPence) : "Not received" },
                      {
                        label: "Limit",
                        value: d.holdingCap === null ? "Exempt" : money(d.holdingCap),
                      },
                      ...(hd
                        ? [
                            { label: "Status", value: human(hd.status) },
                            { label: "Received", value: day(hd.receivedOn) },
                            { label: "Agreement deadline", value: day(hd.agreementDeadlineAt) },
                            ...(hd.refundDue
                              ? [{ label: "Refund due", value: day(hd.refundDue) }]
                              : []),
                            ...(hd.noticeDue
                              ? [{ label: "Notice due", value: day(hd.noticeDue) }]
                              : []),
                          ]
                        : []),
                    ]}
                  />
                </RecordSection>
              )}
              {t && (
                <RecordSection title="Deposit protection">
                  <RecordMetaGrid
                    items={[
                      { label: "Held by", value: human(t.depositHeldBy) },
                      { label: "Scheme", value: human(t.tdpScheme) },
                      { label: "Reference", value: t.tdpReference ?? "Not recorded" },
                      { label: "Deadline", value: day(t.tdpDeadlineAt) },
                      { label: "Protected", value: day(t.depositProtectedAt) },
                      { label: "Information served", value: day(t.prescribedInfoServedAt) },
                    ]}
                  />
                </RecordSection>
              )}
              {d.reminders.length > 0 && (
                <RecordSection title="Deadlines">
                  <RecordTimeline
                    entries={d.reminders.map((r, i) => ({
                      id: String(i),
                      text: r.title,
                      when: day(r.dueOn),
                    }))}
                  />
                </RecordSection>
              )}
              <RecordSection title="History">
                <RecordTimeline
                  entries={d.history.map((event, i) => ({
                    id: String(i),
                    text: human(event.action),
                    when: day(event.at),
                    detail:
                      workspace?.staff.find((m) => m.userId === event.actor)?.name ??
                      (event.actor ? "Staff" : "System"),
                  }))}
                />
              </RecordSection>
            </div>
          </div>
        </>
      )}
      {dialog && <ActionFieldsDialog {...dialog} />}
    </div>
  )
}
