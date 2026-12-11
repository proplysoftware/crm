import { Access, type Desk, type WorkOrder, type PortalOrder } from "@proply/contracts/maintenance"
import {
  ActionForm,
  Expand,
  Field,
  Pick,
  Lines,
  Attachment,
  IssueFields,
  when,
  value,
  choice,
  optionalValue,
  instant,
  attachment,
  maybeAttachment,
  details,
  lines,
  gbp,
  human,
  amount,
  type Change,
  type Choice,
} from "./repair-forms"
import { Badge } from "./badge"

type Order = WorkOrder | typeof PortalOrder.Type
type WorkProps = { order: Order; change: Change; keys?: readonly Choice[]; occupied?: boolean }
export function WorkActions({ order: o, change, keys, occupied = true }: WorkProps) {
  const orderId = o.id
  const warranty = "warranty" in o ? o.warranty : o.authorisedLimitPence === 0
  const booking = ["instructed", "no_access"].includes(o.status)
  const cancellable = ["scheduled", "proposed"].includes(o.status)
  const staff = !!keys
  const visit = "visits" in o ? o.visits.at(-1) : null
  const held = visit?.custody === "out"
  const access = occupied
    ? ["tenant", "notice", "keys", "emergency"]
    : ["keys", "lockbox", "concierge", "emergency"]
  return (
    <>
      {booking && (occupied || staff) && (
        <Expand title={staff ? "Arrange a visit" : "Propose a visit"}>
          <ActionForm
            label="Save appointment"
            submit={async (f, key) =>
              change(
                {
                  _tag: "book",
                  ...(value(f, "access") === "notice" ? { noticeProof: await attachment(f) } : {}),
                  orderId,
                  startsAt: instant(f, "start"),
                  endsAt: instant(f, "end"),
                  access: staff ? choice(f, "access", Access.literals) : "tenant",
                  reason: optionalValue(f, "reason"),
                  keySetId: optionalValue(f, "keys"),
                  override: optionalValue(f, "override"),
                  dependencyReason: optionalValue(f, "dependency"),
                },
                key,
              )
            }
          >
            <p className="text-muted-foreground">
              Enter times in {new Intl.DateTimeFormat().resolvedOptions().timeZone}. The schedule
              displays London time.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Starts" name="start" type="datetime-local" />
              <Field label="Ends" name="end" type="datetime-local" />
            </div>
            {staff ? (
              <>
                <Pick
                  name="access"
                  label="Access"
                  items={access}
                  initial={occupied ? "tenant" : null}
                />
                <Pick name="keys" label="Check out key set for key access" items={keys} optional />
                <Field
                  name="reason"
                  type="textarea"
                  label="Access arrangements, emergency reason or written notice record"
                  optional
                />
                {occupied && (
                  <Attachment
                    label="Copy served on all occupiers, required for written notice"
                    optional
                  />
                )}
                <Expand title="Manager overrides">
                  <Field
                    name="dependency"
                    label="Reason to start before the preceding trade"
                    optional
                  />
                  <Field name="override" label="Emergency credential exception" optional />
                </Expand>
              </>
            ) : (
              <p>The resident must confirm this time before you attend.</p>
            )}
          </ActionForm>
        </Expand>
      )}
      {held && staff && (
        <ActionForm
          label="Update key custody"
          submit={(f, key) =>
            change(
              {
                _tag: "keys",
                orderId,
                outcome: choice(f, "outcome", ["returned", "lost"]),
                reason: value(f, "reason"),
              },
              key,
            )
          }
        >
          <Badge variant="warning">Keys checked out</Badge>
          {o.status === "scheduled" && (
            <p>Returning keys before attendance cancels this appointment.</p>
          )}
          <Pick name="outcome" label="Outcome" items={["returned", "lost"]} />
          <Field name="reason" label="Handover or loss details" />
        </ActionForm>
      )}
      {o.status === "scheduled" && (
        <>
          <ActionForm
            label="Record arrival"
            submit={(_, key) => change({ _tag: "attend", orderId }, key)}
          />
          <Expand title="Unable to gain access">
            <ActionForm
              label="Record failed visit"
              submit={async (f, key) =>
                change(
                  {
                    _tag: "noAccess",
                    orderId,
                    notes: value(f, "notes"),
                    file: await attachment(f),
                  },
                  key,
                )
              }
            >
              <Field label="What happened?" name="notes" type="textarea" />
              <Attachment label="Photo of attempted visit" type="image" />
            </ActionForm>
          </Expand>
        </>
      )}
      {o.status === "attended" && !held && (
        <ActionForm
          label="Complete work"
          submit={async (f, key) =>
            change(
              { _tag: "complete", orderId, notes: value(f, "notes"), file: await attachment(f) },
              key,
            )
          }
        >
          <Field label="Work completed" name="notes" type="textarea" />
          <Attachment label="Completion photo or certificate PDF" />
        </ActionForm>
      )}
      {(cancellable || booking) && !held && (
        <Expand title="Change plans">
          {cancellable && (
            <ActionForm
              secondary
              label="Cancel visit"
              submit={(f, key) =>
                change({ _tag: "cancelVisit", orderId, reason: value(f, "reason") }, key)
              }
            >
              <Field name="reason" label="Reason to rearrange" />
            </ActionForm>
          )}
          <ActionForm
            secondary
            label="Hand back order"
            submit={(f, key) =>
              change({ _tag: "handBack", orderId, reason: value(f, "reason") }, key)
            }
          >
            <Field label="Reason to return this job" name="reason" />
          </ActionForm>
        </Expand>
      )}
      {(booking || cancellable || o.status === "attended") &&
        !held &&
        !warranty &&
        !("quoteId" in o && o.quoteId) && (
          <Expand title="Quote for a higher cost">
            <ActionForm
              label="Replace direct order with quote"
              submit={(f, key) =>
                change(
                  {
                    _tag: "quoteInstead",
                    orderId,
                    reason: value(f, "reason"),
                    lines: lines(f),
                    deadline: instant(f, "deadline"),
                  },
                  key,
                )
              }
            >
              <Field name="reason" label="Why has the price changed?" />
              <Field type="datetime-local" label="Valid until (local time)" name="deadline" />
              <Lines />
            </ActionForm>
          </Expand>
        )}
      {[
        "attended",
        "awaiting_sign_off",
        "agency_review",
        "on_hold",
        "confirmed",
        "invoice_submitted",
        "invoiced",
      ].includes(o.status) && (
        <Expand title="Report separate follow-up work">
          <ActionForm
            label="Raise linked repair"
            submit={(f, key) => change({ _tag: "furtherWorks", orderId, ...details(f) }, key)}
            reset
          >
            <IssueFields />
          </ActionForm>
        </Expand>
      )}
      {staff && ["on_hold", "agency_review"].includes(o.status) && (
        <ActionForm
          label="Review work"
          submit={(f, key) =>
            change(
              {
                _tag: "review",
                orderId,
                decision: choice(f, "decision", ["verify", "recall"]),
                reason: value(f, "reason"),
              },
              key,
            )
          }
        >
          <Pick name="decision" label="Decision" items={["verify", "recall"]} />
          <Field label="Review notes" name="reason" type="textarea" />
        </ActionForm>
      )}
      {o.status === "confirmed" && !warranty && (
        <Expand title="Submit an invoice">
          <ActionForm
            label="Submit invoice for review"
            submit={async (f, key) =>
              change(
                {
                  _tag: "invoice",
                  orderId,
                  number: value(f, "number"),
                  lines: lines(f),
                  file: await attachment(f),
                },
                key,
              )
            }
          >
            <Field label="Supplier invoice number" name="number" />
            <Lines />
            <Attachment type="pdf" label="Invoice PDF" />
          </ActionForm>
        </Expand>
      )}
    </>
  )
}
export function ResidentActions({
  order: o,
  change,
  closed,
}: {
  order: typeof PortalOrder.Type
  change: Change
  closed: boolean
}) {
  const orderId = o.id
  const results = ["confirmed_resolved", "still_unresolved", "follow_up_needed"] as const
  const visitId = o.visitId
  return (
    <>
      {!closed && o.status === "proposed" && visitId && (
        <ActionForm
          label="Confirm appointment"
          submit={(_, key) => change({ _tag: "confirmVisit", orderId, visitId }, key)}
        />
      )}
      {!closed && o.status === "awaiting_sign_off" && (
        <ActionForm
          label="Send feedback"
          submit={(f, key) =>
            change(
              {
                _tag: "signOff",
                orderId,
                result: choice(f, "result", results),
                rating: Number(value(f, "rating")) || null,
              },
              key,
            )
          }
        >
          <Pick name="result" label="Has the repair been resolved?" items={results} />
          <Pick
            name="rating"
            label="Rating out of five"
            optional
            items={["1", "2", "3", "4", "5"]}
          />
        </ActionForm>
      )}
      {o.tenantPence !== undefined && (
        <>
          <p>
            Repair charge <strong>{gbp(o.tenantPence)}</strong>
          </p>
          {o.dispute ? (
            <Badge variant="info">{human(o.dispute)}</Badge>
          ) : (
            <Dispute change={change} orderId={orderId} />
          )}
        </>
      )}
    </>
  )
}
function Dispute({ orderId, change }: { orderId: string; change: Change }) {
  return (
    <Expand title="Dispute this charge">
      <ActionForm
        label="Submit dispute"
        submit={async (f, key) => {
          const evidence = await maybeAttachment(f)
          return change(
            {
              _tag: "dispute",
              orderId,
              reason: value(f, "reason"),
              ...(evidence ? { evidence } : {}),
            },
            key,
          )
        }}
      >
        <Field name="reason" type="textarea" label="Why do you disagree?" />
        <Attachment optional label="Supporting evidence (optional)" />
      </ActionForm>
    </Expand>
  )
}
export function StaffInvoice({
  order: o,
  change,
  role,
  closed,
}: {
  order: WorkOrder
  change: Change
  role: Desk["role"]
  closed: boolean
}) {
  const inv = o.invoice
  if (!inv) return null
  const a = inv.amounts
  const finance = ["admin", "manager", "accounts"].includes(role)
  const orderId = o.id
  return (
    <div className="grid gap-3 rounded-lg bg-muted/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>Invoice {inv.number}</strong>
        <Badge variant={inv.postingId ? "success" : "warning"}>
          {inv.postingId ? "Posted" : "Awaiting approval"}
        </Badge>
      </div>
      <dl className="grid grid-cols-2 gap-1.5 text-sm tabular-nums">
        {[
          ["Supplier net", a.netPence],
          ["VAT", a.vatPence],
          ["Landlord", a.landlordPence],
          ["Markup incl. VAT", a.markupNetPence + a.markupVatPence],
          ["Tenant", a.tenantPence],
          ["Agency", a.agencyPence],
          ["Block", a.blockPence],
          ["Credit", inv.creditPence],
        ].map(
          ([name, n]) =>
            typeof n === "number" &&
            n > 0 && (
              <div className="contents" key={name}>
                <dt>{name}</dt>
                <dd className="text-right">{gbp(n)}</dd>
              </div>
            ),
        )}
      </dl>
      {finance && o.status === "invoice_submitted" && (
        <>
          <ActionForm
            label="Approve and post invoice"
            submit={(_, key) => change({ _tag: "approveInvoice", orderId }, key)}
          />
          <ActionForm
            secondary
            label="Return for correction"
            submit={(f, key) =>
              change({ _tag: "returnInvoice", orderId, reason: value(f, "reason") }, key)
            }
          >
            <Field name="reason" label="Reason for return" />
          </ActionForm>
        </>
      )}
      {!closed &&
        ["manager", "admin"].includes(role) &&
        o.status === "invoiced" &&
        !inv.dispute && (
          <Expand title="Correct this invoice">
            <p className="text-sm">
              Reverse the unpaid invoice and linked charges. The replacement needs a new supplier
              reference.
            </p>
            <ActionForm
              secondary
              label="Reverse invoice"
              submit={(f, key) =>
                change(
                  {
                    _tag: "reverseInvoice",
                    orderId,
                    reason: value(f, "reason"),
                  },
                  key,
                )
              }
            >
              <Field name="reason" label="Reason for reversal" />
            </ActionForm>
          </Expand>
        )}
      {inv.dispute && <Badge variant="info">{human(inv.dispute)}</Badge>}
      {finance && inv.tenantInvoiceId && !inv.dispute && (
        <Dispute change={change} orderId={orderId} />
      )}
      {["manager", "admin"].includes(role) && inv.dispute === "disputed" && (
        <ActionForm
          label="Resolve dispute"
          submit={(f, key) =>
            change(
              {
                _tag: "resolve",
                orderId,
                action: choice(f, "decision", ["upheld", "reduced", "waived"]),
                reason: value(f, "reason"),
                creditPence: value(f, "credit") ? amount(f, "credit") : 0,
              },
              key,
            )
          }
        >
          <Pick label="Decision" name="decision" items={["upheld", "reduced", "waived"]} />
          <Field name="credit" label="Credit for a reduction (£)" type="decimal" optional />
          <Field name="reason" label="Decision record" />
        </ActionForm>
      )}
    </div>
  )
}
export function VisitTime({ start, end }: { start: string | null; end: string | null }) {
  if (!start || !end) return null
  return (
    <p className="text-sm tabular-nums">
      {when(start)} – {when(end)} (London)
    </p>
  )
}
