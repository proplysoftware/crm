import {
  Allocation,
  Audience,
  Trade,
  type Issue,
  type Quote,
  type WorkOrder,
} from "@proply/contracts/maintenance"
import { Badge } from "./badge"
import { Button } from "./button"
import { PageHeader } from "./page-header"
import { ActiveLinks, Invite, type Office } from "./repair-registry"
import { StaffInvoice, VisitTime, WorkActions } from "./repair-work"
import {
  ActionForm,
  Attachment,
  Decision,
  Documents,
  Expand,
  Field,
  Pick,
  Check,
  QuoteForm,
  Messages,
  Section,
  amount,
  attachment,
  choice,
  display,
  gbp,
  human,
  instant,
  maybeAmount,
  maybeAttachment,
  optionalValue,
  value,
  when,
  type Change,
  type Download,
} from "./repair-forms"

interface Context {
  office: Office
  issue: Issue
  change: Change
  download: Download
}
function Dispatch({ office: { desk }, issue: i, change }: Context) {
  const block = desk.blocks.find((b) => b.id === i.target.blockId)
  const allocation = (f: FormData): Allocation => ({
    kind:
      i.source === "viewing" || i.source === "agency_remedial_work"
        ? "agency"
        : block
          ? "block_cost_code"
          : choice(f, "allocation", Allocation.fields.kind.literals),
    tenantBps: maybeAmount(f, "share") ?? 0,
    costCodeId: block?.costCode ?? null,
    evidence: optionalValue(f, "evidence"),
  })
  const options = desk.suppliers.filter((s) => s.active)
  const fields = (
    <>
      <Pick name="trade" label="Trade" items={Trade.literals} />
      {i.source === "agency_remedial_work" ? (
        <Badge variant="outline">Agency-funded repair</Badge>
      ) : i.source === "viewing" ? (
        <Badge variant="outline">Agency pays for replacement locks</Badge>
      ) : block ? (
        <p>Block cost code {block.costCode}</p>
      ) : (
        <>
          <Pick
            name="allocation"
            label="Payer"
            items={Allocation.fields.kind.literals.filter((k) => k !== "block_cost_code")}
            initial="landlord"
          />
          <Field
            name="share"
            label="Tenant share (%), 100 for full recharge"
            type="decimal"
            optional
          />
          <Field name="evidence" label="Reason and evidence for a recharge" optional />
        </>
      )}
      {i.priority === "emergency" && (
        <Field name="override" label="Manager reason for expired credentials (optional)" optional />
      )}
    </>
  )
  return (
    <Section
      title="Arrange work"
      hint={
        desk.preferredId
          ? "Preferred contractor is " + display(options, desk.preferredId)
          : "Select a contractor with current cover and trade credentials."
      }
    >
      <Expand title="Request quotes">
        <ActionForm
          label="Request quotes"
          submit={(f, key) =>
            change(
              {
                _tag: "requestQuotes",
                trade: choice(f, "trade", Trade.literals),
                allocation: allocation(f),
                override: optionalValue(f, "override"),
                contractorIds: options.filter((o) => f.has(o.id)).map((o) => o.id),
                deadline: instant(f, "deadline"),
              },
              key,
            )
          }
        >
          {options.map((o) => (
            <Check name={o.id} key={o.id} label={o.name} />
          ))}
          <Field name="deadline" label="Quote deadline (local time)" type="datetime-local" />
          {fields}
        </ActionForm>
      </Expand>
      <Expand title="Instruct a contractor">
        <ActionForm
          label="Issue work order"
          submit={(f, key) =>
            change(
              {
                _tag: "instruct",
                contractorId: value(f, "supplier"),
                trade: choice(f, "trade", Trade.literals),
                authorisedLimitPence: amount(f, "limit"),
                allocation: allocation(f),
                dependsOn: optionalValue(f, "previous"),
                estimate: value(f, "estimate") ? instant(f, "estimate") : null,
                emergencyReason: optionalValue(f, "emergency"),
                override: optionalValue(f, "override"),
              },
              key,
            )
          }
        >
          <Pick name="supplier" label="Contractor" items={options} initial={desk.preferredId} />
          <Field name="limit" type="decimal" label="Maximum gross cost (£)" />
          <Pick
            name="previous"
            label="Wait for work order"
            optional
            items={i.orders.map((o) => ({ id: o.id, name: o.reference }))}
          />
          <Field
            name="estimate"
            type="datetime-local"
            label="Estimated finish (local time)"
            optional
          />
          {fields}
          {i.priority === "emergency" && (
            <Field name="emergency" label="Emergency spend authority reason (optional)" optional />
          )}
        </ActionForm>
      </Expand>
    </Section>
  )
}
function Tender({ office, issue: i, change, quote: q }: Context & { quote: Quote }) {
  const owner = i.target.terms.landlordId
  const canAct = !i.closedReason && office.desk.role !== "accounts"
  const a = q.amounts
  return (
    <div className="grid gap-3 border-b pb-4 last:border-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{display(office.desk.suppliers, q.contractorId)}</strong>
        <Badge variant="outline">{human(q.status)}</Badge>
      </div>
      <p>
        {human(q.trade)} quote due {when(q.deadline)}
      </p>
      {q.lines.map((l, n) => (
        <div key={n} className="flex flex-wrap justify-between gap-2">
          <span>{l.description}</span>
          <span>
            {gbp(l.netPence)} + {l.vat}% VAT
          </span>
        </div>
      ))}
      {a && (
        <div className="grid gap-1">
          <strong>Supplier total {gbp(a.netPence + a.vatPence)}</strong>
          <span>Landlord {gbp(a.landlordPence)}</span>
          <span>Tenant {gbp(a.tenantPence)}</span>
        </div>
      )}
      {i.signedAuthorities?.some((s) => s.quoteId === q.id) && (
        <Badge variant="success">Landlord signature checked</Badge>
      )}
      {canAct && q.status === "requested" && (
        <>
          <Invite
            {...office}
            target={i.target}
            kind="quote"
            partyId={q.contractorId}
            subjectId={q.id}
          />
          <Expand title="Enter a received quote">
            <QuoteForm change={change} id={q.id} />
          </Expand>
        </>
      )}
      {canAct && q.status === "submitted" && (
        <>
          {owner && (
            <ActionForm
              label="Request landlord approval"
              secondary
              submit={(_, key) => change({ _tag: "requestApproval", quoteId: q.id }, key)}
            />
          )}
          <Expand title="Decide within authority">
            <Decision change={change} id={q.id} />
          </Expand>
        </>
      )}
      {canAct && q.status === "awaiting_approval" && owner && (
        <Invite {...office} target={i.target} kind="approve" partyId={owner} subjectId={q.id} />
      )}
    </div>
  )
}
function Order(props: Context & { order: WorkOrder }) {
  const { office, change, issue: i, order: o, download } = props
  const { desk } = office
  const keys = desk.keys
    .filter((k) =>
      i.target.propertyId ? k.propertyId === i.target.propertyId : k.blockId === i.target.blockId,
    )
    .map((k) => ({ ...k, name: k.name + " (" + human(k.status) + ")" }))
  return (
    <Section
      title={o.reference + " / " + human(o.trade)}
      hint={display(desk.suppliers, o.contractorId)}
    >
      <div className="flex flex-wrap gap-2">
        <Badge variant="info">{human(o.status)}</Badge>
        <Badge variant="outline">{human(o.allocation.kind)}</Badge>
        <strong>{gbp(o.authorisedLimitPence)} authorised</strong>
      </div>
      {o.dependsOn && <p>After {i.orders.find((row) => row.id === o.dependsOn)?.reference}</p>}
      {o.estimatedCompletion && <p>Estimated finish {when(o.estimatedCompletion)}</p>}
      {o.visits.map((v) => (
        <div key={v.id} className="grid gap-1 border-l-2 pl-3">
          <VisitTime start={v.startsAt} end={v.endsAt} />
          <span>
            {human(v.access)} access ({human(v.status)})
          </span>
          {v.reason && <span>{v.reason}</span>}
          {v.custody && <strong>Keys {v.custody}</strong>}
          {v.noticeProof && <Documents files={[v.noticeProof]} download={download} />}
          {v.proof && <Documents files={[v.proof]} download={download} />}
        </div>
      ))}
      {o.completionNotes && <p>{o.completionNotes}</p>}
      {o.signOffDueAt && !o.signedAt && <span>Review due {when(o.signOffDueAt)}</span>}
      {o.rating && <p>Resident rating {o.rating}/5</p>}
      <Documents
        files={[
          ...(o.completionFile ? [o.completionFile] : []),
          ...(o.invoice ? [o.invoice.document] : []),
        ]}
        download={download}
      />
      {!i.closedReason &&
        desk.role !== "accounts" &&
        !["handed_back", "superseded_by_quote"].includes(o.status) && (
          <>
            <Invite
              {...office}
              target={i.target}
              kind="jobs"
              partyId={o.contractorId}
              subjectId={o.id}
            />
            <WorkActions
              order={o}
              change={change}
              keys={keys}
              occupied={!!i.target.terms.tenancyId}
            />
          </>
        )}
      {o.reversed?.map((r) => (
        <Expand key={r.receiptId} title={"Reversed invoice " + r.invoice.number}>
          <p>{when(r.at)}</p>
          <p>{r.reason}</p>
          <Documents files={[r.invoice.document]} download={download} />
        </Expand>
      ))}
      <StaffInvoice closed={!!i.closedReason} order={o} role={desk.role} change={change} />
    </Section>
  )
}
function Authority({ issue: i, office, change }: Context) {
  const { desk } = office
  const owner = i.target.terms.landlordId
  const warranty = i.target.terms.warranty
  const canAct = desk.role !== "accounts" && !i.closedReason
  return (
    <Section title="Authority and access" hint={human(i.authority)}>
      <dl className="grid grid-cols-2 gap-2 tabular-nums">
        <dt>Repair limit</dt>
        <dd className="text-right">{gbp(desk.wal ?? 0)}</dd>
        <dt>Your limit</dt>
        <dd className="text-right">{gbp(desk.limit)}</dd>
        <dt>Keys permitted</dt>
        <dd className="text-right">{i.allowKeys ? "Yes" : "No"}</dd>
      </dl>
      {i.accessNotes && <p>{i.accessNotes}</p>}
      <p>{i.target.terms.evidence}</p>
      {["admin", "manager"].includes(desk.role) && (
        <>
          <Expand title="Document vault references">
            <div className="grid gap-2 break-all">
              <span>Repair ID {i.id}</span>
              {i.quotes
                .filter((q) => q.status === "submitted" || q.status === "awaiting_approval")
                .map((q) => (
                  <span key={q.id}>
                    {display(desk.suppliers, q.contractorId)} quote ID {q.id}
                  </span>
                ))}
              {i.signedAuthorities?.map((s) => (
                <div key={s.requestId} className="grid gap-1">
                  <p>
                    {s.quoteId ? "Quote" : "Repair"} authority of {gbp(s.wal)} recorded {when(s.at)}
                  </p>
                  <ActionForm
                    label="Download signed authority"
                    secondary
                    success="Downloaded"
                    submit={() => office.signedFile(s.envelopeId)}
                  />
                </div>
              ))}
            </div>
          </Expand>
          {canAct &&
            desk.requests
              .filter((r) => r.issueId === i.id)
              .map((r) => {
                const quote = i.quotes.find((q) => q.id === r.quoteId)
                return (
                  <Expand key={r.id} title="Review signed landlord authority" open>
                    {quote && (
                      <p>
                        {display(desk.suppliers, quote.contractorId)} quote for{" "}
                        {gbp(quote.amounts?.landlordPence ?? 0)}
                      </p>
                    )}
                    <ActionForm
                      label="Download signed PDF"
                      success="Downloaded"
                      secondary
                      submit={() => office.signedFile(r.sourceId)}
                    />
                    <ActionForm
                      label={quote ? "Record approval for this quote" : "Apply signed repair limit"}
                      submit={(f, key) =>
                        office.command(
                          {
                            _tag: "signedAuthority",
                            requestId: r.id,
                            issueId: i.id,
                            version: i.version,
                            wal: amount(f, "limit"),
                          },
                          key,
                        )
                      }
                    >
                      <Field name="limit" label="Signed spending limit (£)" type="decimal" />
                      <Check
                        required
                        name="checked"
                        label="I checked the scope and limit against the signed PDF."
                      />
                      <p>Instruction and supplier checks follow separately.</p>
                    </ActionForm>
                  </Expand>
                )
              })}
        </>
      )}
      {canAct &&
        ["admin", "manager"].includes(desk.role) &&
        desk.targets.some((t) => t.id === i.target.id && t.version !== i.target.version) && (
          <ActionForm
            label="Apply latest instruction"
            submit={(_, key) => change({ _tag: "refreshAuthority" }, key)}
          />
        )}
      {canAct && i.authority === "landlord_self_managed" && (
        <>
          {owner && (
            <Invite
              {...office}
              partyId={owner}
              target={i.target}
              kind="confirm-limits"
              subjectId={null}
            />
          )}
          <Expand title="Record written authority">
            <ActionForm
              label="Apply one-off authority"
              submit={async (f, key) =>
                change(
                  { _tag: "authority", wal: amount(f, "wal"), evidence: await attachment(f) },
                  key,
                )
              }
            >
              <Field name="wal" label="Approved spend (£)" type="decimal" />
              <Attachment label="Written approval" />
            </ActionForm>
          </Expand>
        </>
      )}
      {warranty && !i.warrantyDeclined && (
        <>
          <p>
            Warranty with {display(desk.suppliers, warranty.contractorId)} until {warranty.expires}
          </p>
          {canAct && (
            <Expand title="Warranty declined">
              <ActionForm
                label="Record refusal"
                submit={(f, key) =>
                  change({ _tag: "warrantyDeclined", reason: value(f, "reason") }, key)
                }
              >
                <Field label="Reason" name="reason" />
              </ActionForm>
            </Expand>
          )}
        </>
      )}
      {desk.role !== "accounts" && (
        <>
          {i.target.terms.occupiers.map((id) => (
            <Invite
              key={id}
              {...office}
              target={i.target}
              partyId={id}
              kind="track"
              subjectId={null}
            />
          ))}
          <ActiveLinks {...office} />
        </>
      )}
    </Section>
  )
}
function Close({ office, issue: i, change }: Context) {
  const duplicates = office.desk.issues.filter(
    (row) => row.id !== i.id && row.location === i.target.label && row.status !== "closed",
  )
  return (
    <Section title="Finish repair">
      {!!duplicates.length && (
        <Expand title="Merge a duplicate">
          <ActionForm
            label="Merge into this repair"
            submit={(f, key) => {
              const duplicate = duplicates.find((d) => d.id === value(f, "duplicate"))
              if (!duplicate) throw new Error("Select the duplicate.")
              return change(
                {
                  _tag: "merge",
                  duplicateId: duplicate.id,
                  duplicateVersion: duplicate.version,
                  title: value(f, "title"),
                },
                key,
              )
            }}
          >
            <Pick
              label="Duplicate"
              name="duplicate"
              items={duplicates.map((d) => ({ id: d.id, name: d.reference + " " + d.title }))}
            />
            <Field name="title" initial={i.title} label="Combined title" />
          </ActionForm>
        </Expand>
      )}
      <Expand title="Close repair">
        <ActionForm
          label="Close repair"
          submit={async (f, key) =>
            change(
              {
                _tag: "close",
                reason: value(f, "reason"),
                disengagement: await maybeAttachment(f),
              },
              key,
            )
          }
        >
          <Field name="reason" label="Reason for closure" type="textarea" />
          {i.escalated && ["admin", "manager"].includes(office.desk.role) && (
            <Attachment label="Formal statutory disengagement evidence" optional />
          )}
        </ActionForm>
      </Expand>
    </Section>
  )
}
export function RepairDetail({
  office,
  issue: i,
  download,
  back,
}: {
  office: Office
  issue: Issue
  download: Download
  back: () => void
}) {
  const { desk, command } = office
  const change: Change = (action, key) =>
    command({ _tag: "change", issueId: i.id, version: i.version, action }, key)
  const context = { office, change, issue: i, download }
  const officeUser = desk.role !== "accounts" && !i.closedReason
  const suppliers = desk.suppliers.filter((s) =>
    [...i.orders, ...i.quotes].some((o) => o.contractorId === s.id),
  )
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-[1400px] gap-5 p-4 sm:p-6">
      <Button className="justify-self-start" variant="outline" onClick={back}>
        All repairs
      </Button>
      <PageHeader
        title={i.title}
        description={i.reference + " / " + i.target.label}
        badge={<Badge variant={i.escalated ? "error" : "info"}>{human(desk.status ?? "")}</Badge>}
      />
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(20rem,1fr)]">
        <div className="grid min-w-0 gap-5">
          <Section title={human(i.priority)} hint={"Reported " + when(i.createdAt) + " (London)"}>
            <p className="whitespace-pre-wrap">{i.description}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <p>Investigate by {when(i.investigationDueAt)}</p>
              <p>Resolve by {when(i.remediationDueAt)}</p>
            </div>
            {i.hazard !== "none" && (
              <>
                <Badge variant={i.remediation ? "success" : "error"}>{human(i.hazard)}</Badge>
                {i.findingsDueAt && <span>Findings due {when(i.findingsDueAt)}</span>}
                {officeUser &&
                  i.escalated &&
                  i.target.terms.landlordId &&
                  ["admin", "manager"].includes(desk.role) && (
                    <Expand title="Prepare a formal landlord notice">
                      <ActionForm
                        label="Create PDF and request delivery"
                        submit={(f, key) =>
                          change({ _tag: "landlordNotice", body: value(f, "body") }, key)
                        }
                      >
                        <Field name="body" type="textarea" label="Agency-approved notice text" />
                        <Check
                          name="reviewed"
                          required
                          label="I have checked the wording and recipient."
                        />
                        <span>
                          Check delivery separately. Download and serve the PDF if email is
                          unavailable.
                        </span>
                      </ActionForm>
                    </Expand>
                  )}
                {officeUser &&
                  i.landlordNotices?.map(
                    (doc) =>
                      i.target.terms.landlordId && (
                        <Invite
                          key={doc.id}
                          {...office}
                          target={i.target}
                          partyId={i.target.terms.landlordId}
                          subjectId={doc.id}
                          kind="notice"
                        />
                      ),
                  )}
                {officeUser && !i.remediation && (
                  <Expand title="Record hazard evidence">
                    <ActionForm
                      label="Record evidence"
                      submit={async (f, key) =>
                        change(
                          {
                            _tag: "hazardEvidence",
                            step: choice(f, "step", ["inspection", "findings", "remediation"]),
                            file: await attachment(f),
                          },
                          key,
                        )
                      }
                    >
                      <Pick
                        name="step"
                        label="Stage"
                        items={["inspection", "findings", "remediation"]}
                      />
                      <Attachment />
                    </ActionForm>
                  </Expand>
                )}
              </>
            )}
            <Documents files={i.files} download={download} />
            {i.closedReason && <strong>Closed for {i.closedReason}</strong>}
          </Section>
          {officeUser && ["agency_managed", "one_off_authorised"].includes(i.authority) && (
            <Dispatch {...context} />
          )}
          {!!i.quotes.length && (
            <Section title="Quotes">
              {i.quotes.map((q) => (
                <Tender {...context} key={q.id} quote={q} />
              ))}
            </Section>
          )}
          {i.orders.map((o) => (
            <Order {...context} order={o} key={o.id} />
          ))}
        </div>
        <div className="grid min-w-0 gap-5">
          <Authority {...context} />
          <Section title="Updates">
            <Messages items={i.messages} />
            {!i.closedReason && (
              <ActionForm
                label="Add update"
                reset
                submit={(f, key) =>
                  change(
                    {
                      _tag: "message",
                      audience: choice(f, "audience", Audience.literals),
                      body: value(f, "message"),
                      contractorId: optionalValue(f, "supplier"),
                    },
                    key,
                  )
                }
              >
                <Pick
                  name="audience"
                  label="Visible to"
                  items={Audience.literals}
                  initial="internal"
                />
                {suppliers.length > 0 && (
                  <Pick
                    name="supplier"
                    label="Recipient for contractor updates"
                    items={suppliers}
                    optional
                  />
                )}
                <Field name="message" label="Message" type="textarea" />
              </ActionForm>
            )}
          </Section>
          {officeUser && <Close {...context} />}
        </div>
      </div>
    </div>
  )
}
