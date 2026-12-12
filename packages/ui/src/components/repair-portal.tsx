import { useState } from "react"
import {
  Fault,
  type SavedRepair,
  type PortalCommand,
  type PortalView,
  type Receipt,
} from "@proply/contracts/maintenance"
import { Badge } from "./badge"
import { Button } from "./button"
import { PageHeader } from "./page-header"
import {
  ActionForm,
  Attachment,
  Check,
  Decision,
  Documents,
  Expand,
  Field,
  Messages,
  Pick,
  QuoteForm,
  RepairState,
  Section,
  amount,
  choice,
  gbp,
  human,
  maybeAttachment,
  optionalValue,
  value,
  when,
  type Change,
  type Download,
} from "./repair-forms"
import { ResidentActions, VisitTime, WorkActions } from "./repair-work"

type Send = (command: PortalCommand, key: string) => Promise<Receipt>
type Link = typeof SavedRepair.Type
type Resource<T> = {
  data?: T | undefined
  isPending: boolean
  isError: boolean
  refetch: () => unknown
}
interface AccessProps {
  links: Resource<readonly Link[]>
  login: (email: string, password: string, name?: string) => Promise<void>
  logout: () => Promise<void>
  save: (token: string) => Promise<void>
}
interface ViewProps {
  query: Resource<PortalView | null>
  done: boolean
  command: Send
  document: Download
}
const linkNames = {
  report: "Report a repair",
  track: "Track repair",
  jobs: "Work order",
  quote: "Quote request",
  approve: "Quote decision",
  notice: "Landlord notice",
  "confirm-limits": "Grant one-off authority",
}
function Account({ access, token }: { access: AccessProps; token?: string }) {
  const [register, setRegister] = useState(false)
  if (access.links.isPending) return <RepairState busy />
  if (access.links.isError)
    return (
      <div className="grid gap-3">
        <ActionForm
          label={register ? "Create account" : "Sign in"}
          submit={(f) =>
            access.login(
              value(f, "email"),
              String(f.get("password") ?? ""),
              register ? value(f, "name") : undefined,
            )
          }
        >
          {register && <Field name="name" label="Your name" />}
          <Field name="email" type="email" label="Email" />
          <Field name="password" type="password" label="Password" />
        </ActionForm>
        <Button variant="ghost" onClick={() => setRegister(!register)}>
          {register ? "Use an existing account" : "Create an account"}
        </Button>
      </div>
    )
  return (
    <div className="flex flex-wrap gap-3">
      {token && <ActionForm label="Save to my account" submit={() => access.save(token)} />}
      <ActionForm label="Sign out" secondary submit={access.logout} success="" />
    </div>
  )
}
function Report({ view, send }: { view: PortalView; send: Send }) {
  return (
    <>
      {view.drafts.map((d) => {
        const fault = view.faults.find((item) => item.id === d.fault)
        return (
          <Section key={d.id} title={fault?.label ?? human(d.fault)} hint="Draft">
            <p className="whitespace-pre-wrap">{d.description}</p>
            {fault?.advice && !d.emergency && (
              <>
                <p>{fault.advice}</p>
                <ActionForm
                  label="This is resolved"
                  secondary
                  submit={(_, key) => send({ _tag: "deflect", draftId: d.id }, key)}
                />
              </>
            )}
            <ActionForm
              label="Submit repair"
              submit={(f, key) =>
                send({ _tag: "commit", draftId: d.id, acknowledged: f.has("acknowledged") }, key)
              }
            >
              {d.emergency && (
                <>
                  <Badge variant="error">Emergency</Badge>
                  <p>
                    Use the emergency contact provided by your agency now. This form does not
                    provide an immediate response.
                  </p>
                  <Check
                    name="acknowledged"
                    required
                    label="I understand that I need to contact the emergency service directly."
                  />
                </>
              )}
            </ActionForm>
          </Section>
        )
      })}
      <Section
        title="Report a problem"
        hint="Save the details, then review and submit your report."
      >
        <ActionForm
          label="Save and review"
          reset
          submit={async (f, key) =>
            send(
              {
                _tag: "draft",
                draft: {
                  description: value(f, "description"),
                  fault: choice(f, "fault", Fault.literals),
                  emergency: f.has("emergency"),
                  vulnerable: f.has("vulnerable"),
                  accessNotes: optionalValue(f, "access"),
                  allowKeys: f.has("allowKeys"),
                },
                file: await maybeAttachment(f),
              },
              key,
            )
          }
        >
          <Pick
            name="fault"
            label="What is wrong?"
            items={view.faults.map((x) => ({ id: x.id, name: x.label }))}
          />
          <Field name="description" type="textarea" label="Describe the problem and where it is" />
          <Check name="emergency" label="I need urgent help with an emergency" />
          <Check name="vulnerable" label="Someone in the home is especially vulnerable" />
          {!view.communal && (
            <>
              <Field
                name="access"
                type="textarea"
                optional
                label="Access instructions (optional)"
              />
              <Check
                name="allowKeys"
                label="I give permission to use agency keys for this repair"
              />
            </>
          )}
          <Attachment optional label="Photo or PDF (optional)" />
        </ActionForm>
      </Section>
    </>
  )
}
function RepairView({
  view,
  send,
  download,
}: {
  view: PortalView
  send: Send
  download: Download
}) {
  const i = view.issue
  if (!i) return <Report view={view} send={send} />
  const change: Change = (action, key) =>
    send({ _tag: "change", issueId: i.id, version: i.version, action }, key)
  const supplier = view.kind === "jobs"
  const owner = view.kind === "approve" || view.kind === "confirm-limits" || view.kind === "notice"
  const closed = i.status === "closed"
  return (
    <>
      <Section title={i.title} hint={i.reference}>
        <div className="flex flex-wrap gap-2">
          <Badge variant="info">{human(i.status)}</Badge>
          <Badge variant={i.priority === "emergency" ? "error" : "outline"}>
            {human(i.priority)}
          </Badge>
        </div>
        {i.description && <p className="whitespace-pre-wrap">{i.description}</p>}
        <Documents files={i.files} download={download} />
        {view.kind === "confirm-limits" && (
          <ActionForm
            label="Grant authority"
            submit={(f, key) =>
              change({ _tag: "authority", wal: amount(f, "wal"), evidence: null }, key)
            }
          >
            <Field type="decimal" label="Maximum authorised spend for this repair (£)" name="wal" />
            <Check
              required
              name="consent"
              label="I authorise the agency to arrange this repair up to my limit."
            />
          </ActionForm>
        )}
      </Section>
      {i.quotes.map((q) => (
        <Section
          key={q.id}
          title={human(q.trade) + " quote"}
          hint={"Deadline " + when(q.deadline) + " (London)"}
        >
          {view.kind === "quote" ? (
            <QuoteForm id={q.id} change={change} />
          ) : (
            <>
              {q.lines.map((line, n) => (
                <p key={n}>{line}</p>
              ))}
              {q.price !== null && <strong className="text-xl tabular-nums">{gbp(q.price)}</strong>}
              <Decision change={change} id={q.id} />
            </>
          )}
        </Section>
      ))}
      {i.orders.map((o) => (
        <Section title={human(o.trade) + " work"} hint={o.reference} key={o.id}>
          <Badge variant="secondary">{human(o.status)}</Badge>
          {o.authorisedLimitPence !== undefined && (
            <p>
              Authorised up to <strong>{gbp(o.authorisedLimitPence)}</strong>
            </p>
          )}
          {o.invoiceNumber && <p>Invoice {o.invoiceNumber}</p>}
          {o.estimatedCompletion && <p>Estimated finish {when(o.estimatedCompletion)} (London)</p>}
          <VisitTime start={o.startsAt} end={o.endsAt} />
          {o.access && <p>Access by {human(o.access).toLowerCase()}</p>}
          {o.accessNotes && <p>{o.accessNotes}</p>}
          {o.completionNotes && <p>{o.completionNotes}</p>}
          {supplier && !closed && <WorkActions order={o} change={change} />}
          {!supplier && !view.communal && (
            <ResidentActions order={o} change={change} closed={closed} />
          )}
        </Section>
      ))}
      {!view.communal && (i.messages.length > 0 || owner || supplier || view.kind === "track") && (
        <Section title="Updates">
          <Messages items={i.messages} />
          {!closed && (owner || supplier || view.kind === "track") && (
            <ActionForm
              label="Send message"
              reset
              submit={(f, key) =>
                change(
                  {
                    _tag: "message",
                    body: value(f, "message"),
                    audience: owner
                      ? "landlord_visible"
                      : supplier
                        ? "contractor_visible"
                        : "tenant_visible",
                    contractorId: null,
                  },
                  key,
                )
              }
            >
              <Field
                label={
                  owner || supplier ? "Message the agency" : "Message the agency and co-tenants"
                }
                type="textarea"
                name="message"
              />
            </ActionForm>
          )}
        </Section>
      )}
    </>
  )
}
export interface RepairAccessProps {
  role: "tenant" | "landlord" | "contractor" | "private"
  token?: string
  access: AccessProps
  portal: ViewProps
  selected: string | null
  onSelect: (id: string | null) => void
}
export function RepairAccess({
  role,
  token,
  access,
  portal,
  selected,
  onSelect,
}: RepairAccessProps) {
  const { query, done } = portal
  const links =
    access.links.data?.filter((l) =>
      role === "tenant"
        ? ["report", "track"].includes(l.kind)
        : role === "contractor"
          ? ["quote", "jobs"].includes(l.kind)
          : ["approve", "confirm-limits", "notice"].includes(l.kind),
    ) ?? []
  const title =
    role === "tenant"
      ? "My repairs"
      : role === "landlord"
        ? "Repair approvals"
        : role === "contractor"
          ? "Work orders and quotes"
          : "Repairs"
  return (
    <div className="grid min-w-0 content-start gap-5">
      <meta name="robots" content="noindex,nofollow" />
      <meta name="referrer" content="no-referrer" />
      {selected && (
        <Button variant="outline" className="justify-self-start" onClick={() => onSelect(null)}>
          All repairs
        </Button>
      )}
      {token || selected ? (
        done ? (
          <Section title="Response recorded">
            <p>Thank you. The agency has received your response.</p>
          </Section>
        ) : query.isPending || query.isError || !query.data ? (
          <RepairState busy={query.isPending} retry={query.refetch}>
            This link is unavailable. Check your connection or request a new link from the agency.
          </RepairState>
        ) : (
          <>
            <PageHeader title={linkNames[query.data.kind]} description={query.data.location} />
            <RepairView view={query.data} send={portal.command} download={portal.document} />
            {token && (
              <Section title="Keep this repair handy">
                <Expand title="Save this link to your account">
                  <Account access={access} token={token} />
                </Expand>
              </Section>
            )}
          </>
        )
      ) : (
        <Section title={title} hint="Open a private link from your agency to add it here.">
          {!access.links.isError &&
            !access.links.isPending &&
            (links.length ? (
              links.map((l) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-b pb-3"
                  key={l.id}
                >
                  <div className="grid gap-1">
                    <strong>
                      {linkNames[l.kind]} {l.reference}
                    </strong>
                    <span className="text-muted-foreground text-xs">
                      Expires {when(l.expiresAt)} (London)
                    </span>
                  </div>
                  <Button variant="outline" onClick={() => onSelect(l.id)}>
                    Open
                  </Button>
                </div>
              ))
            ) : (
              <p>No saved repairs.</p>
            ))}
          <Account access={access} />
        </Section>
      )}
    </div>
  )
}
