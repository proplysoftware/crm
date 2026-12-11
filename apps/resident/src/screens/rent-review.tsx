import { useMutation, useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Schema } from "effect"
import {
  decimal,
  downloadReviewFile,
  readable,
  readDecision,
  reviewError,
  sterling,
} from "@proply/client/rent-increases"
import { ReviewToken, type Decision, type PortalAction } from "@proply/contracts/rent-increases"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@proply/ui/components/card"
import { Form } from "@proply/ui/components/form"
import { ReviewCheck, ReviewDecisionFields } from "@proply/ui/components/rent-review-fields"
import { rpc } from "../lib/rpc"
import { OwnerLoading, useDocumentTitle } from "./owner-common"

export function RentReviewScreen({ token }: { token: string }) {
  useDocumentTitle("Rent review")
  const [session] = useState(() => crypto.randomUUID())
  const [decision, setDecision] = useState<Decision["decision"] | null>(null)
  const valid = Schema.is(ReviewToken)(token)
  const review = useQuery({
    queryKey: ["rent-review", session],
    queryFn: () => rpc.rentPortal((c) => c.PublicRentIncreaseGet({ token })),
    enabled: valid,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const response = useMutation({
    gcTime: 0,
    mutationFn: async (data: FormData) => {
      const action: PortalAction = decision
        ? { type: "landlord-decision", decision: readDecision(data, decision) }
        : { type: "tenant-accept" }
      return rpc.rentPortal((c) =>
        c.PublicRentIncreaseRespond({ token, idempotencyKey: session, action }),
      )
    },
  })
  const download = useMutation({
    gcTime: 0,
    mutationFn: async (documentId: string) =>
      downloadReviewFile(
        await rpc.rentPortal((c) => c.PublicRentIncreaseDocument({ token, documentId })),
      ),
  })
  if (valid && review.isPending) return <OwnerLoading />
  const r = review.data
  const landlord = r?.audience === "landlord"
  const outcome = r?.outcome
  const stopped =
    r &&
    ["WithdrawnByLandlord", "Invalidated", "LandlordDeclined", "ChallengedAtTribunal"].includes(
      r.status,
    )
  return (
    <main className="min-h-svh bg-muted/40 px-4 py-8 sm:py-16">
      <div className="mx-auto grid max-w-2xl gap-5 text-sm">
        <h1 className="font-heading text-2xl font-semibold">Rent review</h1>
        {!r ? (
          <Card>
            <CardHeader>
              <CardTitle>Unable to open this review</CardTitle>
              <CardDescription>Check the link or ask the agency for a new one.</CardDescription>
            </CardHeader>
            {valid && (
              <CardPanel>
                <Button variant="outline" onClick={() => void review.refetch()}>
                  Try again
                </Button>
              </CardPanel>
            )}
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader>
                <CardDescription>For {r.recipient}</CardDescription>
                <CardTitle>{r.address}</CardTitle>
              </CardHeader>
              <CardPanel className="grid gap-4">
                <Badge variant="outline">{readable(r.status)}</Badge>
                <dl className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <dt>Rent before review</dt>
                    <dd className="text-xl font-semibold tabular-nums">
                      {sterling(r.currentRentPence)}
                    </dd>
                  </div>
                  <div>
                    <dt>Proposed rent</dt>
                    <dd className="text-xl font-semibold tabular-nums">
                      {sterling(r.proposedRentPence)}
                    </dd>
                  </div>
                  <div>
                    <dt>Rent period</dt>
                    <dd>{readable(r.frequency)}</dd>
                  </div>
                  <div>
                    <dt>Proposed start</dt>
                    <dd>{r.effectiveDate}</dd>
                  </div>
                </dl>
                {stopped ? (
                  <p>No change is due under this proposal while the review is in this state.</p>
                ) : (
                  outcome && (
                    <p className="font-medium">
                      Rent from {outcome.effectiveDate} is {sterling(outcome.rentPence)} per period.
                    </p>
                  )
                )}
                {!landlord &&
                  r.challengeDeadline &&
                  !stopped &&
                  !outcome?.basis.startsWith("tribunal") &&
                  outcome?.basis !== "negotiated_lower" && (
                    <div className="grid gap-1">
                      <p>
                        The ordinary deadline to challenge the proposed rent is{" "}
                        {r.challengeDeadline}. Contact the agency if you have already applied.
                      </p>
                      <a
                        className="underline"
                        rel="noreferrer"
                        href="https://www.gov.uk/guidance/apply-for-an-open-market-rent-determination"
                      >
                        How to apply to the First-tier Tribunal
                      </a>
                    </div>
                  )}
                {r.projection && (
                  <div className="grid gap-1">
                    <h2 className="font-semibold">Estimated income per period</h2>
                    <p>
                      Management fee {sterling(r.projection.feePence)}, VAT{" "}
                      {sterling(r.projection.vatPence)}, withholding{" "}
                      {sterling(r.projection.withholdingPence)}
                    </p>
                    <p className="font-medium">Net income {sterling(r.projection.netPence)}</p>
                  </div>
                )}
                {r.comparables.length > 0 && (
                  <div className="grid gap-2">
                    <h2 className="font-semibold">Comparable rents</h2>
                    {r.comparables.map((c) => (
                      <div
                        key={c.address + c.source + c.observedOn}
                        className="flex flex-wrap justify-between gap-2"
                      >
                        <span>{c.address}</span>
                        <span>{c.source}</span>
                        <span>{c.observedOn}</span>
                        <span>{sterling(c.rentPence)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {r.documents.map((f) => (
                  <Button
                    key={f.id}
                    disabled={download.isPending}
                    variant="outline"
                    onClick={() => download.mutate(f.id)}
                  >
                    Download {readable(f.kind)} (PDF)
                  </Button>
                ))}
                {download.error && <p role="alert">{reviewError(download.error)}</p>}
              </CardPanel>
            </Card>
            {response.isSuccess ? (
              <Card>
                <CardHeader>
                  <CardTitle role="status">Response recorded</CardTitle>
                  <CardDescription>
                    The agency has your response. You can close this page.
                  </CardDescription>
                </CardHeader>
              </Card>
            ) : (
              r.canRespond && (
                <Card>
                  <CardHeader>
                    <CardTitle>{landlord ? "Your decision" : "Accept proposed rent"}</CardTitle>
                  </CardHeader>
                  <CardPanel>
                    <Form
                      className="grid gap-4"
                      onSubmit={(e) => {
                        e.preventDefault()
                        response.mutate(new FormData(e.currentTarget))
                      }}
                    >
                      {landlord && (
                        <ReviewDecisionFields
                          amount={decimal(r.proposedRentPence)}
                          date={r.effectiveDate}
                          value={decision}
                          onChange={setDecision}
                        />
                      )}
                      <ReviewCheck
                        name="confirm"
                        key={decision}
                        required
                        label={
                          landlord
                            ? "I confirm this decision as the named landlord."
                            : "I accept the proposed rent and start date."
                        }
                      />
                      {response.error && <p role="alert">{reviewError(response.error)}</p>}
                      <Button
                        type="submit"
                        disabled={(landlord && !decision) || response.isPending}
                      >
                        {landlord ? "Send decision" : "Confirm acceptance"}
                      </Button>
                    </Form>
                  </CardPanel>
                </Card>
              )
            )}
            <p>
              Questions about this review?{" "}
              <a className="underline" href={"mailto:" + r.contact}>
                {r.contact}
              </a>
            </p>
          </>
        )}
      </div>
    </main>
  )
}
