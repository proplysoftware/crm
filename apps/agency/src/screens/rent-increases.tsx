import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouterState } from "@tanstack/react-router"
import { Schema } from "effect"
import { useState } from "react"

import { readable, reviewError, sterling } from "@proply/client/rent-increases"
import {
  Method,
  RentReviewSource,
  TenancyId,
  type RentCandidate,
} from "@proply/contracts/rent-increases"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@proply/ui/components/card"
import { Form } from "@proply/ui/components/form"
import { PageHeader } from "@proply/ui/components/page-header"
import { ReviewCheck, ReviewField } from "@proply/ui/components/rent-review-fields"
import { rpc } from "../lib/rpc"
import { chargeFields, methodLabels, settingsInput } from "./rent-increase-form"
import { RentReviewCaseScreen } from "./rent-review-case"
import { useWorkspace } from "./valuations/queries"

const queueKey = ["tenancy", "rent-increases"] as const

function RentReviewSetupScreen({
  tenancy,
  onSaved,
  onClose,
}: {
  tenancy: RentCandidate
  onSaved: () => void
  onClose: () => void
}) {
  const [payment, setPayment] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: async (data: FormData) => {
      const input = settingsInput(data, tenancy, payment)
      return rpc.rentReviews((c) => c.RentIncreaseConfigure(input))
    },
    onSuccess: onSaved,
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle>Notice settings</CardTitle>
        <CardDescription>
          {tenancy.reference} at {tenancy.address}
        </CardDescription>
        {tenancy.configured && (
          <CardDescription>
            This replaces the saved instructions. Confirm each item against the signed agreement.
          </CardDescription>
        )}
      </CardHeader>
      <CardPanel>
        <Form
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            save.mutate(new FormData(event.currentTarget))
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <ReviewField label="Signed authority reference" name="authority" />
            <ReviewField label="Agent name" name="agentName" />
            <ReviewField label="Agent email" name="agentEmail" type="email" />
            <ReviewField label="Agent phone" name="agentPhone" type="tel" />
            {tenancy.room && (
              <ReviewField name="roomLabel" label="Room as stated in the agreement" />
            )}
            <ReviewField
              label="First day of a rent period"
              name="periodAnchor"
              type="date"
              defaultValue={tenancy.anchor}
            />
            {tenancy.lastIncrease && (
              <ReviewField
                label="First increase after 11 February 2003"
                name="firstIncrease"
                type="date"
                max={tenancy.lastIncrease}
                required={false}
              />
            )}
          </div>
          {["agent", "landlord"].map((key) => (
            <div key={key} className="grid gap-3 sm:grid-cols-2">
              <h3 className="font-semibold sm:col-span-2">{readable(key)} service address</h3>
              <ReviewField name={key + "Address"} label="Address" />
              <ReviewField
                name={key + "Address2"}
                label="Second line (optional)"
                required={false}
              />
              <ReviewField name={key + "Town"} label="Town" />
              <ReviewField name={key + "Postcode"} label="Postcode" />
            </div>
          ))}
          <div className="grid gap-3 sm:grid-cols-2">
            <h3 className="font-semibold sm:col-span-2">Permitted delivery methods</h3>
            {Method.literals.map((m) => (
              <ReviewCheck name="methods" key={m} label={methodLabels[m]} value={m} />
            ))}
            {tenancy.tenants.map((t) => (
              <div className="grid gap-2" key={t.id}>
                <p>{t.name}</p>
                <ReviewCheck name="consents" value={t.id} label="Express email service consent" />
                <ReviewCheck name="noEmail" value={t.id} label="Do not email" />
              </div>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <h3 className="font-semibold sm:col-span-2">
              Collection and included charges per period
            </h3>
            <AppraisalOptionSelect<string>
              aria-label="Payment method"
              options={RentReviewSource.fields.paymentMethod.literals.map((value) => ({
                label: readable(value),
                value,
              }))}
              value={payment}
              onValueChange={setPayment}
              placeholder="Payment method"
            />
            <ReviewField
              label="Agreed landlord review fee including VAT (£)"
              inputMode="decimal"
              name="fee"
              defaultValue="0.00"
            />
            <ReviewCheck name="vat" label="Standard VAT on fees (20%)" />
            <ReviewCheck name="nrl" label="Non-resident landlord withholding" />
            {chargeFields.map((key) => (
              <ReviewField
                key={key}
                label={readable(key) + " (£)"}
                name={key}
                inputMode="decimal"
                defaultValue="0.00"
              />
            ))}
          </div>
          <ReviewCheck
            name="checked"
            label="I verified these details, the landlord’s authority and the English assured periodic tenancy."
            required
          />
          {save.error && <p role="alert">{reviewError(save.error)}</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={save.isPending || !payment} type="submit">
              Save settings
            </Button>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>
              Cancel
            </Button>
          </div>
        </Form>
      </CardPanel>
    </Card>
  )
}

export function RentIncreasesScreen({ branchId }: { branchId?: string }) {
  const workspace = useWorkspace()
  const client = useQueryClient()
  const search = useRouterState({ select: (state) => state.location.searchStr })
  const requested = new URLSearchParams(search).get("tenancyId")
  const tenancyId = Schema.is(TenancyId)(requested) ? requested : null
  const [branch, setBranch] = useState<string | null | undefined>()
  const [cursor, setCursor] = useState<string | null>(null)
  const [candidateCursor, setCandidateCursor] = useState<string | null>(null)
  const [candidateId, setCandidateId] = useState<string | null>(null)
  const [caseId, setCaseId] = useState<string | null>(null)
  const [setup, setSetup] = useState(false)
  const branches = workspace.data?.branches ?? []
  const scoped = branch === undefined ? branches.find((b) => b.id === branchId)?.id : branch
  const filter = {
    ...(scoped ? { branchId: scoped } : {}),
    ...(tenancyId ? { tenancyId } : {}),
    ...(cursor ? { cursor } : {}),
    ...(candidateCursor ? { candidateCursor } : {}),
  }
  const list = useQuery({
    queryKey: [...queueKey, filter],
    queryFn: () => rpc.rentReviews((c) => c.RentIncreaseList(filter)),
    enabled: workspace.isSuccess && (!requested || !!tenancyId),
  })
  const page = list.data
  const tenancy = page?.candidates.find((c) => c.tenancyId === (candidateId ?? tenancyId))
  const refresh = () => client.invalidateQueries({ queryKey: queueKey })
  const open = (id: string) => {
    setCaseId(id)
    setSetup(false)
  }
  const create = useMutation({
    mutationFn: (id: TenancyId) =>
      rpc.rentReviews((c) =>
        c.RentIncreaseCreate({ tenancyId: id, idempotencyKey: crypto.randomUUID() }),
      ),
    onSuccess: async (result) => {
      open(result.caseId)
      await refresh()
    },
  })
  const detail = useQuery({
    queryKey: [...queueKey, "case", caseId],
    queryFn: () => rpc.rentReviews((c) => c.RentIncreaseGet({ caseId: caseId ?? "" })),
    enabled: !!caseId && !setup,
    retry: false,
  })
  if (requested && !tenancyId) return <p role="alert">Invalid tenancy link.</p>
  return (
    <div className="grid min-w-0 gap-5 text-sm">
      <PageHeader
        title="Rent increases"
        description="Section 13 reviews for English assured periodic tenancies"
        actions={
          <Button variant="outline" onClick={() => void refresh()}>
            Refresh
          </Button>
        }
      />
      {(list.error || workspace.error) && (
        <p role="alert">{reviewError(list.error ?? workspace.error)}</p>
      )}
      {(workspace.isPending || list.isLoading) && <p role="status">Loading rent reviews…</p>}
      {page && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(300px,2fr)_minmax(0,3fr)]">
          <div className="grid min-w-0 gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Review queue</CardTitle>
              </CardHeader>
              <CardPanel className="grid gap-4">
                <AppraisalOptionSelect<string>
                  value={scoped ?? null}
                  aria-label="Branch"
                  placeholder="All branches"
                  clearLabel="All branches"
                  options={branches.map((b) => ({ value: b.id, label: b.name }))}
                  onValueChange={(value) => {
                    setBranch(value)
                    setCursor(null)
                    setCandidateCursor(null)
                    setCaseId(null)
                    setCandidateId(null)
                    setSetup(false)
                    create.reset()
                  }}
                />
                {page.items.length === 0 && (
                  <p className="text-muted-foreground">No reviews in this selection.</p>
                )}
                {page.items.map((item) => (
                  <div key={item.caseId} className="grid gap-2 border-b pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button
                        variant={caseId === item.caseId ? "secondary" : "outline"}
                        size="sm"
                        onClick={() => open(item.caseId)}
                      >
                        {item.reference}
                      </Button>
                      <Badge variant="outline">{readable(item.status)}</Badge>
                    </div>
                    <p>{item.address}</p>
                    <div className="flex flex-wrap gap-x-4 text-muted-foreground tabular-nums">
                      <span>
                        {sterling(item.currentRentPence)} {readable(item.frequency).toLowerCase()}
                      </span>
                      {item.proposedRentPence !== null && (
                        <span>Proposed {sterling(item.proposedRentPence)}</span>
                      )}
                      {item.effectiveDate && <span>{item.effectiveDate}</span>}
                    </div>
                  </div>
                ))}
                <div className="flex gap-2">
                  {cursor && (
                    <Button variant="outline" onClick={() => setCursor(null)}>
                      First page
                    </Button>
                  )}
                  {page.nextCursor && (
                    <Button variant="outline" onClick={() => setCursor(page.nextCursor)}>
                      Next page
                    </Button>
                  )}
                </div>
              </CardPanel>
            </Card>
            {page.canCreate && (
              <Card>
                <CardHeader>
                  <CardTitle>Start a review</CardTitle>
                  <CardDescription>
                    Choose a tenancy and confirm the notice settings.
                  </CardDescription>
                </CardHeader>
                <CardPanel className="grid gap-3">
                  <AppraisalOptionSelect<string>
                    value={tenancy?.tenancyId ?? null}
                    aria-label="Active tenancy"
                    options={page.candidates.map((t) => ({
                      label: t.reference + " at " + t.address,
                      value: t.tenancyId,
                    }))}
                    onValueChange={(value) => {
                      setCandidateId(value)
                      setSetup(false)
                      create.reset()
                    }}
                    placeholder="Choose a tenancy"
                  />
                  <div className="flex flex-wrap gap-2">
                    {candidateCursor && (
                      <Button variant="outline" onClick={() => setCandidateCursor(null)}>
                        First tenancies
                      </Button>
                    )}
                    {page.nextCandidateCursor && (
                      <Button
                        variant="outline"
                        onClick={() => setCandidateCursor(page.nextCandidateCursor)}
                      >
                        More tenancies
                      </Button>
                    )}
                  </div>
                  {tenancy && (
                    <>
                      {tenancy.nextReview && <p>Next review {tenancy.nextReview}</p>}
                      {!tenancy.configured && !page.manager && (
                        <p>Ask a manager to confirm notice settings.</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {tenancy.configured && (
                          <Button
                            disabled={create.isPending}
                            onClick={() => create.mutate(tenancy.tenancyId)}
                          >
                            Open review
                          </Button>
                        )}
                        {page.manager && (
                          <Button variant="outline" onClick={() => setSetup(true)}>
                            Notice settings
                          </Button>
                        )}
                      </div>
                    </>
                  )}
                  {create.error && <p role="alert">{reviewError(create.error)}</p>}
                </CardPanel>
              </Card>
            )}
          </div>
          {setup && tenancy ? (
            <RentReviewSetupScreen
              key={tenancy.tenancyId}
              tenancy={tenancy}
              onClose={() => setSetup(false)}
              onSaved={() => {
                setSetup(false)
                void refresh()
              }}
            />
          ) : detail.error ? (
            <p role="alert">{reviewError(detail.error)}</p>
          ) : detail.data ? (
            <RentReviewCaseScreen
              key={detail.data.caseId + "-" + detail.data.version}
              review={detail.data}
              manager={page.manager}
              onChanged={async (id) => {
                open(id)
                await refresh()
              }}
            />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>{caseId ? "Loading review…" : "Select a review"}</CardTitle>
                <CardDescription>View the proposal, documents and decisions here.</CardDescription>
              </CardHeader>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
