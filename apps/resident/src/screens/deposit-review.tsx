import { useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { sterling, words } from "@proply/client/tenancy"
import type { Response } from "@proply/contracts/tenancy"
import { OwnerPage, OwnerSection } from "@proply/ui/components/owner-page"
import { Alert, AlertTitle, AlertDescription } from "@proply/ui/components/alert"
import { Button } from "@proply/ui/components/button"
import { Field, FieldLabel, FieldDescription } from "@proply/ui/components/field"
import { Checkbox } from "@proply/ui/components/checkbox"
import { Textarea } from "@proply/ui/components/textarea"
import { rpc } from "../lib/rpc"
import { useDocumentTitle } from "./owner-common"

export function DepositReviewScreen({ token }: { token: string }) {
  useDocumentTitle("Review deposit deductions")
  const [disputed, setDisputed] = useState<string[]>([])
  const [confirmed, setConfirmed] = useState(false)
  const [reason, setReason] = useState("")
  const [requestKey] = useState(() => crypto.randomUUID())
  const submit = useMutation({
    mutationFn: (response: Response) =>
      rpc.tenancy((c) => c.DepositRespond({ token, idempotencyKey: requestKey, response })),
    retry: false,
    gcTime: 0,
  })
  const review = useQuery({
    queryKey: ["deposit-review", requestKey],
    queryFn: () => rpc.tenancy((c) => c.DepositReview({ token })),
    retry: false,
    gcTime: 0,
    enabled: !submit.isSuccess,
  })
  const data = review.data
  const hasDispute = disputed.length > 0
  const disabled = submit.isPending || !confirmed || (hasDispute && !reason.trim())
  return (
    <OwnerPage
      brandName="Proply"
      footer="Keep your link private. Contact your letting agent if you need supporting documents or help with your deposit."
    >
      {submit.isSuccess ? (
        <OwnerSection
          headingLevel={1}
          title="Response received"
          description={
            hasDispute
              ? "Your agent will review the disputed items. The remaining deductions are agreed."
              : "You agreed to the listed deductions. Your agent will arrange the release of your deposit."
          }
        />
      ) : review.isPending ? (
        <OwnerSection headingLevel={1} title="Loading your deposit…" />
      ) : review.isError || !data ? (
        <OwnerSection
          headingLevel={1}
          title="We couldn’t open this review"
          description="The link could have expired or already been used. Try again or ask your letting agent for a new link."
        >
          <Button className="self-start" variant="outline" onClick={() => void review.refetch()}>
            Try again
          </Button>
        </OwnerSection>
      ) : (
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            if (!disabled) submit.mutate({ disputed, reason: hasDispute ? reason.trim() : null })
          }}
        >
          <OwnerSection
            headingLevel={1}
            title="Review your deposit"
            eyebrow={data.reference}
            description="Check each proposed deduction. Select any items you disagree with before confirming."
          >
            <div className="flex flex-wrap justify-between gap-4 border-b pb-4">
              <div>
                <p className="text-muted-foreground text-sm">Deposit</p>
                <p className="text-xl font-semibold tabular-nums">{sterling(data.depositPence)}</p>
              </div>
              <div>
                <p className="text-muted-foreground text-sm">Proposed refund</p>
                <p className="text-xl font-semibold tabular-nums">{sterling(data.refundPence)}</p>
              </div>
            </div>
            {data.lines.map((line) => (
              <div key={line.id} className="flex flex-col gap-3 border-b pb-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-muted-foreground text-xs">{words(line.kind)}</p>
                    <p className="wrap-anywhere">{line.description}</p>
                  </div>
                  <strong className="tabular-nums">{sterling(line.amountPence)}</strong>
                </div>
                <Field>
                  <FieldLabel>
                    <Checkbox
                      checked={disputed.includes(line.id)}
                      disabled={submit.isPending}
                      onCheckedChange={(checked) => {
                        setConfirmed(false)
                        setDisputed((current) =>
                          checked ? [...current, line.id] : current.filter((id) => id !== line.id),
                        )
                      }}
                    />
                    Dispute this deduction
                  </FieldLabel>
                </Field>
              </div>
            ))}
            {hasDispute ? (
              <Field>
                <FieldLabel>Why do you disagree?</FieldLabel>
                <Textarea
                  required
                  value={reason}
                  maxLength={500}
                  disabled={submit.isPending}
                  onChange={(event) => {
                    setReason(event.target.value)
                    setConfirmed(false)
                  }}
                />
                <FieldDescription>
                  Identify the items in question. Leave out bank details.
                </FieldDescription>
              </Field>
            ) : null}
            <Field>
              <FieldLabel>
                <Checkbox
                  checked={confirmed}
                  disabled={submit.isPending}
                  onCheckedChange={setConfirmed}
                />
                {hasDispute
                  ? "I dispute the selected items and agree to all other deductions."
                  : "I agree to the deductions and the proposed refund."}
              </FieldLabel>
            </Field>
            {submit.isError ? (
              <Alert variant="error">
                <AlertTitle>We couldn’t confirm your response</AlertTitle>
                <AlertDescription>
                  Retry the same response or contact your agent to check it was received.
                </AlertDescription>
              </Alert>
            ) : null}
            <Button type="submit" disabled={disabled}>
              {submit.isPending
                ? "Submitting…"
                : hasDispute
                  ? "Send dispute"
                  : "Agree to deductions"}
            </Button>
          </OwnerSection>
        </form>
      )}
    </OwnerPage>
  )
}
