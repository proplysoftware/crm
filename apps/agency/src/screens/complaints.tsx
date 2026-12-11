import { useState } from "react"
import {
  Channel,
  ComplaintCategory,
  ComplaintCommand,
  Region,
  Scheme,
  Outcome,
  type CaseFile,
} from "@proply/contracts/accounting"
import {
  ActionForm,
  ActionPanel,
  TextField,
  CheckField,
  ChoiceField,
  NoteField,
} from "@proply/ui/components/action-form"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { PageHeader } from "@proply/ui/components/page-header"
import { Input } from "@proply/ui/components/input"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { savePdf } from "@proply/ui/lib/pdf"
import {
  accounts,
  decimal,
  field,
  money,
  options,
  pence,
  title,
  useDesk,
  validate,
} from "./accounting-desk"

interface Props {
  branchId?: string
  complaintId?: string
  onOpenComplaint: (id: string) => void
  onBack: () => void
}
const closed = (c: CaseFile) => ["resolved", "adjudicated_closed"].includes(c.status)
const nextDeadline = (c: CaseFile) =>
  closed(c) || c.status === "ombudsman_referred"
    ? null
    : c.status === "logged"
      ? c.ackDue
      : ["acknowledged", "investigating"].includes(c.status)
        ? c.stageDue
        : (c.referralDue ?? c.finalDue)
const stamp = (value: string) =>
  new Date(value).toLocaleString("en-GB", { timeZone: "Europe/London" })
const schemes = Scheme.literals.map((value) => ({ value, label: value.toUpperCase() }))
const amount = {
  name: "amount",
  label: "Amount (£)",
  inputMode: "decimal",
  placeholder: "0.00",
} as const
export function ComplaintsScreen({
  branchId: initial,
  complaintId,
  onOpenComplaint,
  onBack,
}: Props) {
  const { branchId, view, staff, branches, user, select, save, status } = useDesk(
    "complaint",
    initial,
    (id) => accounts((c) => c.ComplaintsView({ branchId: id })),
  )
  const [query, setQuery] = useState("")
  const managers = staff
    .filter(
      (s) => s.branchIds.some((id) => id === branchId) && ["manager", "admin"].includes(s.role),
    )
    .map((s) => ({ value: String(s.userId), label: s.name }))
  const record = view?.cases.find((c) => c.id === complaintId)
  const people = (id: string | null) => staff.find((s) => s.userId === id)?.name ?? id ?? "System"
  const reviewers = managers.filter((m) => m.value !== record?.investigatorUserId)
  const matches = view?.cases.filter((c) =>
    [c.reference, c.contact, c.summary, c.category, title(c.status)].some((t) =>
      t.toLowerCase().includes(query.toLowerCase()),
    ),
  )
  const post = (action: ComplaintCommand["action"]) => (form: FormData, idempotencyKey: string) => {
    const read = (name: string) => field(form, name)
    const command = validate(ComplaintCommand, {
      branchId,
      complaintId,
      action,
      idempotencyKey,
      contact: read("contact"),
      category: read("category"),
      summary: read("summary"),
      channel: read("channel"),
      receivedAt: read("receivedAt") ? new Date(read("receivedAt")).toISOString() : undefined,
      linkedEntityId: read("link") || null,
      parentComplaintId: complaintId ?? null,
      region: read("region"),
      stageFromReceipt: form.has("receipt"),
      managerLimitPence: read("limit") ? pence(read("limit")) : 0n,
      investigatorUserId: read("investigator"),
      reviewerUserId: read("reviewer"),
      evidence: read("evidence"),
      detail: read("detail"),
      findings: read("findings"),
      rootCause: read("rootCause"),
      reason: read("reason"),
      invoiceId: read("invoiceId"),
      amountPence: read("amount") ? pence(read("amount")) : 0n,
      outcome: read("outcome"),
      directions: read("directions"),
      scheme: read("scheme"),
      referralNoticeIncluded: form.has("notice"),
      caseId: read("caseId"),
    })
    return save(() => accounts((c) => c.ComplaintPost({ command }), idempotencyKey)).then((r) => {
      if (action === "log") onOpenComplaint(r.id)
    })
  }
  const intake = (
    <ActionPanel title={record ? "Log linked follow-up" : "Log complaint"}>
      <ActionForm label="Open case" onSubmit={post("log")}>
        <TextField
          name="contact"
          label="Complainant and contact details"
          defaultValue={record?.contact}
        />
        <TextField name="receivedAt" type="datetime-local" label="Received at (your local time)" />
        <ChoiceField
          name="category"
          label="Category"
          options={options(ComplaintCategory.literals)}
          initial={record?.category}
        />
        <ChoiceField name="channel" label="Received via" options={options(Channel.literals)} />
        <TextField
          name="link"
          label="Linked record ID (optional)"
          required={false}
          defaultValue={record?.linkedEntityId ?? ""}
        />
        <p className="text-xs text-muted-foreground">For remedial work, link the property ID.</p>
        <NoteField label="Summary" name="summary" />
      </ActionForm>
    </ActionPanel>
  )
  const state = record?.status
  const canRefer =
    record &&
    view &&
    (state === "final_viewpoint" ||
      ((state === "investigating" || state === "escalated_stage_2") &&
        view.today > record.finalDue))
  return (
    <div className="flex min-h-full flex-col gap-5 p-5 sm:p-6">
      <PageHeader
        title={record?.reference ?? "Complaints"}
        description={
          record ? record.contact : "Review deadlines, record outcomes and track redress."
        }
        actions={
          <AppraisalOptionSelect
            aria-label="Branch"
            value={branchId}
            options={branches}
            onValueChange={select}
          />
        }
      />
      {complaintId && (
        <Button className="self-start" variant="outline" onClick={onBack}>
          All complaints
        </Button>
      )}
      {status && <p role="status">{status}</p>}
      {view && !complaintId && (
        <div key={branchId} className="grid gap-4">
          <div className="grid items-start gap-3 lg:grid-cols-2">
            {intake}
            {user?.role === "admin" && (
              <ActionPanel title="Branch policy">
                <ActionForm label="Save policy" onSubmit={post("policy")}>
                  <ChoiceField
                    name="region"
                    label="Working day calendar"
                    options={options(Region.literals)}
                    initial={view.policy.region}
                  />
                  <TextField
                    label="Manager approval limit (£)"
                    inputMode="decimal"
                    name="limit"
                    defaultValue={decimal(view.policy.managerLimitPence)}
                  />
                  <CheckField
                    name="receipt"
                    label="Count stage one from receipt"
                    defaultChecked={view.policy.stageFromReceipt}
                  />
                </ActionForm>
              </ActionPanel>
            )}
          </div>
          <Input
            type="search"
            aria-label="Find a complaint"
            placeholder="Search by reference, contact, stage or summary"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!matches?.length && (
            <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              {query ? "No matching complaints." : "No complaints for this branch."}
            </p>
          )}
          {matches?.map((c) => {
            const due = nextDeadline(c)
            return (
              <article
                key={c.id}
                className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4 text-sm shadow-xs"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{c.reference}</strong>
                    <Badge variant={closed(c) ? "success" : "secondary"}>{title(c.status)}</Badge>
                    <span>{title(c.category)}</span>
                  </div>
                  <p className="font-medium">{c.contact}</p>
                  <p className="truncate text-muted-foreground">{c.summary}</p>
                </div>
                {due && (
                  <Badge variant={due < view.today ? "error" : "outline"}>
                    {due < view.today ? "Overdue " : "Due "}
                    {due}
                  </Badge>
                )}
                <Button variant="outline" onClick={() => onOpenComplaint(c.id)}>
                  Open case
                </Button>
              </article>
            )
          })}
        </div>
      )}
      {view && complaintId && !record && (
        <p role="alert">This case is unavailable in the selected branch.</p>
      )}
      {view && record && (
        <div key={record.id} className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <section className="grid content-start gap-4 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <Badge>{title(record.status)}</Badge>
              <span>{title(record.category)}</span>
              <span>{title(record.channel)}</span>
              <span>{stamp(record.receivedAt)}</span>
            </div>
            <p className="whitespace-pre-wrap wrap-anywhere">{record.summary}</p>
            {record.linkedEntityId && <p>Linked record {record.linkedEntityId}</p>}
            {record.parentComplaintId && (
              <Button
                className="justify-self-start"
                variant="outline"
                onClick={() => onOpenComplaint(record.parentComplaintId ?? "")}
              >
                Open previous case
              </Button>
            )}
            {!closed(record) && (
              <dl className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4">
                {[
                  ["Acknowledgement", record.ackDue],
                  ["Stage one", record.stageDue],
                  ["Final viewpoint", record.finalDue],
                  ["Referral window", record.referralDue],
                ].map(
                  ([label, date]) =>
                    date && (
                      <div key={label}>
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd
                          className={
                            nextDeadline(record) === date && date < view.today
                              ? "font-semibold text-destructive"
                              : "font-medium"
                          }
                        >
                          {date}
                        </dd>
                      </div>
                    ),
                )}
              </dl>
            )}
            {record.investigatorUserId && <p>Investigator {people(record.investigatorUserId)}</p>}
            {record.reviewerUserId && <p>Reviewer {people(record.reviewerUserId)}</p>}
            <ActionForm
              compact
              label="Download case PDF"
              success=""
              onSubmit={async () =>
                savePdf(
                  await accounts((c) => c.ComplaintPack({ branchId, complaintId: record.id })),
                )
              }
            />
            <h2 className="font-semibold">Case history</h2>
            <ol className="divide-y rounded-xl border bg-card px-4">
              {record.events.map((e) => (
                <li key={e.id} className="space-y-2 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{title(e.action)}</strong>
                    {e.amountPence > 0n && <Badge variant="outline">{money(e.amountPence)}</Badge>}
                  </div>
                  <p className="whitespace-pre-wrap wrap-anywhere">{e.detail}</p>
                  {e.work && (
                    <Badge variant={e.work.resultId ? "success" : "warning"}>
                      {e.work.resultId
                        ? "Maintenance record " + e.work.resultId
                        : "Awaiting a maintenance record"}
                    </Badge>
                  )}
                  <p className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    <span>{people(e.actorId)}</span>
                    <span>{stamp(e.createdAt)}</span>
                  </p>
                </li>
              ))}
            </ol>
          </section>
          <section key={state} className="grid content-start gap-3">
            {closed(record) ? (
              intake
            ) : (
              <>
                {state === "logged" && (
                  <ActionPanel title="Acknowledge and assign" expanded>
                    <ActionForm
                      label="Record acknowledgement"
                      disabled={!managers.length}
                      onSubmit={post("acknowledge")}
                    >
                      <ChoiceField name="investigator" label="Investigator" options={managers} />
                      <TextField name="evidence" label="Sent acknowledgement reference" />
                    </ActionForm>
                  </ActionPanel>
                )}
                {state === "acknowledged" && record.investigatorUserId === user?.userId && (
                  <ActionPanel title="Start investigation" expanded>
                    <ActionForm label="Start investigation" onSubmit={post("investigate")}>
                      <NoteField name="detail" label="Evidence and steps to investigate" />
                    </ActionForm>
                  </ActionPanel>
                )}
                {state === "investigating" && record.investigatorUserId === user?.userId && (
                  <ActionPanel title="Stage one response" expanded>
                    <ActionForm label="Record response" onSubmit={post("stage_1")}>
                      <TextField name="rootCause" label="Root cause" />
                      <TextField name="evidence" label="Sent letter reference" />
                      <NoteField name="findings" label="Findings" />
                    </ActionForm>
                  </ActionPanel>
                )}
                {state === "stage_1_issued" && (
                  <ActionPanel title="Escalate to stage two" expanded>
                    {!reviewers.length && (
                      <p className="text-sm">
                        A different branch manager or administrator must review this case.
                      </p>
                    )}
                    <ActionForm
                      label="Assign reviewer"
                      disabled={!reviewers.length}
                      onSubmit={post("escalate")}
                    >
                      <ChoiceField
                        name="reviewer"
                        label="Independent reviewer"
                        options={reviewers}
                      />
                      <NoteField name="reason" label="Reason for escalation" />
                    </ActionForm>
                  </ActionPanel>
                )}
                {state === "escalated_stage_2" && record.reviewerUserId === user?.userId && (
                  <ActionPanel title="Final viewpoint" expanded>
                    <ActionForm label="Record final viewpoint" onSubmit={post("final")}>
                      <TextField name="evidence" label="Sent final letter reference" />
                      <ChoiceField name="scheme" label="Redress scheme" options={schemes} />
                      <CheckField
                        required
                        name="notice"
                        label="The letter contains scheme contacts and the 12-month referral notice"
                      />
                    </ActionForm>
                  </ActionPanel>
                )}
                {(state === "stage_1_issued" || state === "final_viewpoint") && (
                  <ActionPanel title="Resolve case">
                    <ActionForm label="Close case" onSubmit={post("resolve")}>
                      <NoteField name="detail" label="Outcome and confirmation of acceptance" />
                    </ActionForm>
                  </ActionPanel>
                )}
                {canRefer && (
                  <ActionPanel title="Ombudsman referral">
                    <ActionForm label="Record referral" onSubmit={post("refer")}>
                      <ChoiceField
                        name="scheme"
                        label="Redress scheme"
                        options={schemes}
                        initial={record.scheme ?? undefined}
                      />
                      <TextField name="caseId" label="Scheme case ID" />
                    </ActionForm>
                  </ActionPanel>
                )}
                {state === "ombudsman_referred" ? (
                  <ActionPanel title="Adjudication" expanded>
                    <ActionForm label="Record award and close" onSubmit={post("adjudicate")}>
                      <ChoiceField
                        name="outcome"
                        label="Outcome"
                        options={options(Outcome.literals)}
                      />
                      <TextField
                        {...amount}
                        label="Award paid from office (£)"
                        defaultValue="0.00"
                      />
                      <NoteField name="directions" label="Directions and fulfilment" />
                      <TextField name="evidence" label="Decision and payment evidence" />
                    </ActionForm>
                  </ActionPanel>
                ) : (
                  <>
                    <h2 className="mt-2 font-semibold">Redress</h2>
                    <p className="text-sm text-muted-foreground">
                      Manager approval limit {money(view.policy.managerLimitPence)}. An
                      administrator must record higher amounts.
                    </p>
                    <ActionPanel title="Goodwill payment">
                      <ActionForm label="Post office payment" onSubmit={post("goodwill_payment")}>
                        <TextField {...amount} />
                        <TextField name="evidence" label="Office payment reference" />
                      </ActionForm>
                    </ActionPanel>
                    <ActionPanel title="Fee waiver">
                      <ActionForm label="Credit invoice" onSubmit={post("fee_waiver")}>
                        <TextField {...amount} />
                        <TextField name="invoiceId" label="Landlord invoice ID" />
                        <NoteField name="reason" label="Reason" />
                      </ActionForm>
                    </ActionPanel>
                    <ActionPanel title="Apology">
                      <ActionForm label="Record apology" onSubmit={post("apology")}>
                        <TextField name="evidence" label="Sent apology reference" />
                      </ActionForm>
                    </ActionPanel>
                    {record.linkedEntityId && (
                      <ActionPanel title="Remedial work">
                        <ActionForm
                          label="Request agency-funded work"
                          success="Request logged"
                          onSubmit={post("remedial_work")}
                        >
                          <p className="text-xs text-muted-foreground">
                            Use a property ID. The agency pays for this work. Maintenance reviews
                            the request before dispatch.
                          </p>
                          <NoteField name="detail" label="Internal repair scope" />
                        </ActionForm>
                      </ActionPanel>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
