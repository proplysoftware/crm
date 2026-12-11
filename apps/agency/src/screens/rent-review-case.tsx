import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import {
  decimal,
  downloadReviewFile,
  readable,
  reviewError,
  ReviewInputError,
  sterling,
} from "@proply/client/rent-increases"
import {
  Defect,
  RENT_LIMITS,
  type Decision,
  type Method,
  type ReviewAction,
  type ReviewWorkspace,
} from "@proply/contracts/rent-increases"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@proply/ui/components/card"
import { Form } from "@proply/ui/components/form"
import { CopyField } from "@proply/ui/components/instruction-copy-field"
import {
  ReviewCheck,
  ReviewDecisionFields,
  ReviewField,
} from "@proply/ui/components/rent-review-fields"
import { rpc } from "../lib/rpc"
import {
  actionLabels,
  chargeFields,
  commandInput,
  methodLabels,
  needsEvidence,
  when,
} from "./rent-increase-form"
import { VALUATION_LINKS } from "./valuations/config"

type Action = ReviewAction["type"]
interface CaseProps {
  review: typeof ReviewWorkspace.Type
  manager: boolean
  onChanged: (id: string) => Promise<void>
}

export function RentReviewCaseScreen({ review: r, manager, onChanged }: CaseProps) {
  const { state: s, source: t, caseId } = r
  const p = s.proposal
  const [type, setType] = useState<Action | null>(null)
  const [decision, setDecision] = useState<Decision["decision"] | null>(null)
  const [method, setMethod] = useState<Method | null>(p?.method ?? null)
  const [planned, setPlanned] = useState("")
  const [effective, setEffective] = useState(p?.effectiveDate ?? "")
  const [party, setParty] = useState<string | null>(null)
  const [defect, setDefect] = useState<string | null>(null)
  const [count, setCount] = useState(
    p?.comparables.length ?? (t.serviceLevel === "fully_managed" ? 1 : 0),
  )
  const [signed, setSigned] = useState(false)
  const change = useMutation({
    gcTime: 0,
    mutationFn: async (data: FormData) => {
      if (!type) throw new ReviewInputError("Choose an action.")
      const action = await commandInput(data, r, { type, decision, method, party, defect })
      const input = { caseId, version: r.version, idempotencyKey: crypto.randomUUID(), action }
      return rpc.rentReviews((c) => c.RentIncreaseChange(input))
    },
    onSuccess: (result) => onChanged(result.caseId),
  })
  const preview = useMutation({
    mutationFn: async () => {
      if (!method) throw new ReviewInputError("Choose a delivery method.")
      const input = { tenancyId: r.tenancyId, method, dispatchedAt: when(planned) }
      return rpc.rentReviews((c) => c.RentIncreasePreviewDates(input))
    },
    onSuccess: (value) => setEffective(value.earliestValidEffectiveDate),
  })
  const links = useMutation({
    gcTime: 0,
    mutationFn: async ({ partyId, revoke }: { partyId: string; revoke: boolean }) => {
      const input = { caseId, partyId, revoke }
      const value = await rpc.rentReviews((c) => c.RentIncreaseLink(input))
      return value
        ? {
            url: VALUATION_LINKS.residentOrigin + "/rent-increases/" + value.token,
            expires: value.expiresAt,
          }
        : null
    },
  })
  const file = useMutation({
    gcTime: 0,
    mutationFn: async (documentId: string) => {
      const document = await rpc.rentReviews((c) => c.RentIncreaseDocument({ caseId, documentId }))
      downloadReviewFile(document)
      if (document.hash === s.formHash) setSigned(true)
    },
  })
  const recipients = [
    ...(p && s.status !== "DraftProposed" ? t.owners : []),
    ...(s.service ? t.tenants : []),
  ]
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone
  const destructive =
    type === "invalidate" || type === "withdraw" || type === "remediate-invalid-applied"
  return (
    <div className="grid min-w-0 gap-4">
      <Card>
        <CardHeader>
          <CardDescription>{r.reference}</CardDescription>
          <CardTitle>{r.address}</CardTitle>
        </CardHeader>
        <CardPanel className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            <Badge>{readable(s.status)}</Badge>
            <Badge variant="outline">{readable(t.serviceLevel)}</Badge>
          </div>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt>Rent before review</dt>
              <dd className="text-lg font-semibold">
                {sterling(t.rentPence)} {readable(t.frequency).toLowerCase()}
              </dd>
            </div>
            {p && (
              <div>
                <dt>Proposed from {p.effectiveDate}</dt>
                <dd className="text-lg font-semibold">{sterling(p.proposedRentPence)}</dd>
              </div>
            )}
            <div>
              <dt>Landlords</dt>
              <dd>{t.owners.map((o) => o.name).join(", ")}</dd>
            </div>
            <div>
              <dt>Tenants</dt>
              <dd>{t.tenants.map((o) => o.name).join(", ")}</dd>
            </div>
            {p && (
              <div>
                <dt>Delivery method</dt>
                <dd>{methodLabels[p.method]}</dd>
              </div>
            )}
            {s.signedBy && (
              <div>
                <dt>Signed by</dt>
                <dd>{s.signedBy}</dd>
              </div>
            )}
            {s.service && (
              <>
                <div>
                  <dt>Deemed service</dt>
                  <dd>{s.service.deemedServiceDate}</dd>
                </div>
                <div>
                  <dt>Challenge deadline</dt>
                  <dd>{s.service.challengeDeadline}</dd>
                </div>
              </>
            )}
            {s.referral && (
              <div>
                <dt>Tribunal reference</dt>
                <dd>{s.referral.reference}</dd>
              </div>
            )}
            {s.outcome && (
              <div>
                <dt>{readable(s.outcome.basis)}</dt>
                <dd>
                  {sterling(s.outcome.rentPence)} from {s.outcome.effectiveDate}
                </dd>
              </div>
            )}
            {r.projection && (
              <div>
                <dt>Projected net to landlord</dt>
                <dd>{sterling(r.projection.netPence)} per period</dd>
              </div>
            )}
            {s.deferredUntil && (
              <div>
                <dt>Deferred until</dt>
                <dd>{s.deferredUntil}</dd>
              </div>
            )}
          </dl>
          {s.reason && <p>{s.reason}</p>}
          {s.defect && <p>{readable(s.defect)}</p>}
          {r.actions.length > 0 && (
            <AppraisalOptionSelect<Action>
              aria-label="Review action"
              value={type}
              onValueChange={(value) => {
                change.reset()
                preview.reset()
                setType(value)
              }}
              disabled={change.isPending}
              options={r.actions.map((value) => ({ value, label: actionLabels[value] }))}
              placeholder="Choose an action"
              clearLabel="Cancel"
            />
          )}
          {type && (
            <Form
              key={type}
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault()
                change.mutate(new FormData(event.currentTarget))
              }}
            >
              {(type === "proposal" || type === "clone-reserve") && (
                <>
                  <AppraisalOptionSelect<Method>
                    value={method}
                    onValueChange={(m) => {
                      setMethod(m)
                      preview.reset()
                    }}
                    aria-label="Service method"
                    placeholder="Service method"
                    options={t.allowedServiceMethods.map((value) => ({
                      value,
                      label: methodLabels[value],
                    }))}
                  />
                  <ReviewField
                    label={"Planned dispatch (" + zone + ")"}
                    name="planned"
                    type="datetime-local"
                    value={planned}
                    onChange={(event) => {
                      setPlanned(event.currentTarget.value)
                      preview.reset()
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!method || !planned || preview.isPending}
                    onClick={() => preview.mutate()}
                  >
                    Use earliest valid start
                  </Button>
                  {preview.error && <p role="alert">{reviewError(preview.error)}</p>}
                  {preview.data && (
                    <p role="status">
                      Deemed service {preview.data.deemedServiceDate}. Earliest start{" "}
                      {preview.data.earliestValidEffectiveDate}.
                    </p>
                  )}
                </>
              )}
              {type === "proposal" && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <ReviewField
                      name="rent"
                      label="Proposed rent per period (£)"
                      inputMode="decimal"
                      defaultValue={p ? decimal(p.proposedRentPence) : ""}
                    />
                    <ReviewField
                      name="effectiveDate"
                      label="Proposed start"
                      type="date"
                      value={effective}
                      onChange={(e) => setEffective(e.currentTarget.value)}
                    />
                    {chargeFields.map((key) => (
                      <ReviewField
                        key={key}
                        label={readable(key) + " included (£)"}
                        name={key}
                        inputMode="decimal"
                        defaultValue={decimal((p?.charges ?? t.charges)[key])}
                      />
                    ))}
                  </div>
                  {t.serviceLevel !== "fully_managed" && (
                    <ReviewField
                      name="instruction"
                      label="Written instruction and agreed fee reference"
                      defaultValue={p?.instructionReference ?? ""}
                    />
                  )}
                  <ReviewField
                    label="Review notes"
                    name="notes"
                    defaultValue={p?.notes ?? ""}
                    required={false}
                  />
                  {Array.from({ length: count }, (_, i) => {
                    const c = p?.comparables[i]
                    return (
                      <div className="grid gap-3 sm:grid-cols-2" key={"comparable-" + i}>
                        <h3 className="font-semibold sm:col-span-2">Comparable {i + 1}</h3>
                        <ReviewField
                          name={"address" + i}
                          label="Address"
                          defaultValue={c?.address}
                        />
                        <ReviewField name={"source" + i} label="Source" defaultValue={c?.source} />
                        <ReviewField
                          name={"rent" + i}
                          label="Rent per period (£)"
                          inputMode="decimal"
                          defaultValue={c ? decimal(c.rentPence) : ""}
                        />
                        <ReviewField
                          name={"observedOn" + i}
                          type="date"
                          label="Observed on"
                          max={r.today}
                          defaultValue={c?.observedOn}
                        />
                      </div>
                    )
                  })}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={count >= RENT_LIMITS.comparables}
                      onClick={() => setCount(count + 1)}
                    >
                      Add comparable
                    </Button>
                    {count > 0 && (
                      <Button type="button" variant="ghost" onClick={() => setCount(count - 1)}>
                        Remove last
                      </Button>
                    )}
                  </div>
                </>
              )}
              {type === "landlord-decision" && p && (
                <ReviewDecisionFields
                  value={decision}
                  onChange={setDecision}
                  amount={decimal(p.proposedRentPence)}
                  date={p.effectiveDate}
                />
              )}
              {type === "sign" && (
                <>
                  <ReviewField label="Your full name as authorised agent" name="signature" />
                  <ReviewCheck
                    name="checked"
                    label="I have checked the complete notice and intend to sign it electronically."
                    required
                  />
                </>
              )}
              {type === "serve" && p && (
                <>
                  <p>
                    Download the signed notice below. Record service only after delivering it to
                    each named tenant by {methodLabels[p.method].toLowerCase()}.
                  </p>
                  <ReviewField
                    label={"Actual dispatch (" + zone + ")"}
                    name="dispatchedAt"
                    type="datetime-local"
                    step={1}
                  />
                  <ReviewField label="Witness or person serving" name="witness" />
                  {t.tenants.map((tenant) => (
                    <div key={tenant.id} className="grid gap-3">
                      <ReviewField
                        name={"receipt" + tenant.id}
                        label={"Delivery receipt for " + tenant.name}
                      />
                      {p.method === "recorded_plus_first_class" && (
                        <ReviewField
                          name={"tracking" + tenant.id}
                          label={"Tracking reference for " + tenant.name}
                        />
                      )}
                    </div>
                  ))}
                  <ReviewCheck
                    name="checked"
                    required
                    label="I served this exact signed copy on all named tenants."
                  />
                </>
              )}
              {type === "tenant-accept" && (
                <ReviewCheck
                  name="checked"
                  required
                  label="The evidence confirms acceptance by all named tenants."
                />
              )}
              {type === "negotiate-lower" && (
                <>
                  <ReviewField label="Agreed rent per period (£)" name="rent" inputMode="decimal" />
                  <ReviewField
                    name="effectiveDate"
                    label="Agreed start"
                    type="date"
                    defaultValue={p?.effectiveDate}
                  />
                  {s.referral && (
                    <ReviewField label="Tribunal withdrawal reference" name="withdrawal" />
                  )}
                </>
              )}
              {type === "tribunal-referral" && (
                <>
                  <AppraisalOptionSelect<string>
                    aria-label="Referring tenant"
                    placeholder="Referring tenant"
                    options={t.tenants.map((person) => ({ value: person.id, label: person.name }))}
                    value={party}
                    onValueChange={setParty}
                  />
                  <ReviewField name="submitted" label="Submitted on" type="date" max={r.today} />
                  <ReviewField name="reference" label="Reference" />
                  <ReviewField
                    name="late"
                    label="Tribunal acceptance reference for a late submission"
                    required={false}
                  />
                </>
              )}
              {type === "tribunal-determination" && (
                <>
                  <ReviewField
                    name="determination"
                    label="Decision date"
                    type="date"
                    max={r.today}
                  />
                  <ReviewField name="market" inputMode="decimal" label="Market rent (£)" />
                  <ReviewField name="ordered" inputMode="decimal" label="Ordered rent (£)" />
                  <ReviewField name="effectiveDate" type="date" label="Ordered start" />
                  <ReviewCheck name="hardship" label="The order defers rent for hardship" />
                </>
              )}
              {type === "tribunal-withdraw" && (
                <ReviewField
                  label="Withdrawal date"
                  type="date"
                  name="withdrawalDate"
                  max={r.today}
                />
              )}
              {(type === "invalidate" || type === "remediate-invalid-applied") && (
                <AppraisalOptionSelect<string>
                  aria-label="Defect"
                  placeholder="Select defect"
                  value={defect}
                  onValueChange={setDefect}
                  options={Defect.literals.map((value) => ({ value, label: readable(value) }))}
                />
              )}
              {destructive && <ReviewField name="reason" label="Reason" />}
              {needsEvidence(type) && (
                <ReviewField
                  type="file"
                  label="Evidence (PDF, up to 4 MiB)"
                  accept="application/pdf"
                  name="evidence"
                />
              )}
              {(destructive ||
                type === "apply" ||
                type === "reopen" ||
                type === "landlord-decision") && (
                <ReviewCheck
                  name="checked"
                  label={
                    type === "landlord-decision"
                      ? "This records the written decision of all landlords."
                      : "I confirm this action."
                  }
                  required
                />
              )}
              {change.error && <p role="alert">{reviewError(change.error)}</p>}
              <Button
                type="submit"
                variant={destructive ? "destructive" : "default"}
                disabled={change.isPending || (type === "serve" && !signed)}
              >
                {actionLabels[type]}
              </Button>
            </Form>
          )}
        </CardPanel>
      </Card>
      {r.documents.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Documents</CardTitle>
          </CardHeader>
          <CardPanel className="grid gap-2">
            {r.documents.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{d.createdAt.slice(0, 10)}</span>
                <Button
                  variant="outline"
                  disabled={file.isPending}
                  onClick={() => file.mutate(d.id)}
                >
                  {d.voided ? "Void copy of " : ""}
                  {readable(d.kind)} (PDF)
                </Button>
              </div>
            ))}
            {file.error && <p role="alert">{reviewError(file.error)}</p>}
          </CardPanel>
        </Card>
      )}
      {manager && recipients.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Private links</CardTitle>
            <CardDescription>
              A new link replaces the recipient’s previous link. Share it only with the named
              person.
            </CardDescription>
          </CardHeader>
          <CardPanel className="grid gap-4">
            {recipients.map((person) => (
              <div className="grid gap-2" key={person.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-auto">{person.name}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={links.isPending}
                    onClick={() => links.mutate({ partyId: person.id, revoke: false })}
                  >
                    New link
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={links.isPending}
                    onClick={() => links.mutate({ partyId: person.id, revoke: true })}
                  >
                    Revoke
                  </Button>
                </div>
                {links.variables?.partyId === person.id &&
                  links.isSuccess &&
                  (links.data ? (
                    <>
                      <CopyField label={"Link for " + person.name} value={links.data.url} />
                      <p>Expires {links.data.expires.slice(0, 10)}</p>
                    </>
                  ) : (
                    <p role="status">Link revoked</p>
                  ))}
              </div>
            ))}
            {links.error && <p role="alert">{reviewError(links.error)}</p>}
          </CardPanel>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Review history</CardTitle>
        </CardHeader>
        <CardPanel className="grid gap-3">
          {r.revisions.map((rev) => (
            <div key={rev.revisionId} className="grid gap-1 border-b pb-2">
              <p>
                {readable(rev.mechanism)} from {rev.effectiveDate}
              </p>
              <p>
                {sterling(rev.previousRentPence)} to {sterling(rev.newRentPence)}
              </p>
              {rev.depositOverNewCapAdvisory && (
                <p>Check deposit protection after the reduction.</p>
              )}
            </div>
          ))}
          {r.history.map((h) => (
            <div key={h.at + h.event + h.actor} className="flex flex-wrap justify-between gap-2">
              <span>{readable(h.event)}</span>
              <span className="text-muted-foreground">{h.actor ?? "System"}</span>
              <time dateTime={h.at}>{new Date(h.at).toLocaleString("en-GB")}</time>
            </div>
          ))}
        </CardPanel>
      </Card>
    </div>
  )
}
