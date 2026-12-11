import { useState } from "react"
import { useMutation, useQuery } from "@tanstack/react-query"
import { Schema } from "effect"
import {
  type ApplicantFeedback,
  type PublicAction,
  feedbackOptions,
  ViewingError,
  VIEWING_LIMITS,
} from "@proply/contracts/viewing"
import { Button } from "@proply/ui/components/button"
import { Checkbox } from "@proply/ui/components/checkbox"
import { Field, FieldLabel } from "@proply/ui/components/field"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"
import { PageHeader } from "@proply/ui/components/page-header"
import { SettingsSection, SettingsFact } from "@proply/ui/components/settings-section"
import { Textarea } from "@proply/ui/components/textarea"
import { ViewingFeedbackFields } from "@proply/ui/components/viewing-feedback-fields"
import { calendarDataUrl } from "../lib/owner-ics"
import { rpc } from "../lib/rpc"
import { OwnerLoading, useDocumentTitle } from "./owner-common"

const when = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "full",
  timeStyle: "short",
  timeZone: "Europe/London",
})
const text = (s: string) => s.replaceAll("_", " ")
const errorText = (error: unknown) =>
  Schema.is(ViewingError)(error) ? error.message : "Please try again or contact the branch."
const headings = {
  feedback: "How was your viewing?",
  report: "Viewing feedback",
  owner: "Access for a viewing",
  tenant: "A request to visit your home",
  applicant: "Your viewing",
} as const

export function ViewingResponseScreen({ token }: { token: string }) {
  useDocumentTitle("Viewing | Proply")
  const [feedback, setFeedback] = useState<ApplicantFeedback>({})
  const [reason, setReason] = useState("")
  const [waive, setWaive] = useState(false)
  const [choice, setChoice] = useState<"cancel" | "request_reschedule" | "refuse_access" | null>(
    null,
  )
  const info = useQuery({
    queryKey: ["public-viewing", token],
    queryFn: () => rpc.publicApi((c) => c.PublicViewingGet({ token })),
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  })
  const send = useMutation({
    mutationFn: (response: PublicAction) =>
      rpc.publicApi((c) => c.PublicViewingRespond({ token, response })),
    onSuccess: (_, response) => {
      if (response.action === "confirm") void info.refetch()
    },
    retry: false,
    gcTime: 0,
  })
  if (info.isPending) return <OwnerLoading />
  const view = info.data
  if (!view)
    return (
      <main className="mx-auto max-w-xl p-6">
        <ErrorAlert
          title="Unable to open this viewing"
          message={errorText(info.error)}
          onRetry={() => void info.refetch()}
        />
      </main>
    )
  const { role, report, shortNotice, requiresKeyPermission } = view
  const tenant = role === "tenant"
  const action = send.variables?.action
  const permission = requiresKeyPermission
    ? "Allow the agent to use keys"
    : tenant
      ? "I’ll let the agent in"
      : role === "owner"
        ? "Confirm access"
        : "Confirm my attendance"
  const saved =
    action === "confirm"
      ? "Your confirmation is recorded."
      : action === "cancel"
        ? "The viewing is cancelled."
        : action === "request_reschedule"
          ? "The branch has your request for another time."
          : action === "refuse_access"
            ? "Access declined. The cancellation is recorded."
            : "Thank you for your feedback."
  return (
    <main className="mx-auto flex min-h-svh max-w-2xl flex-col gap-5 px-4 py-8 sm:py-16">
      <PageHeader title={headings[role]} description={view.address} />
      <SettingsSection
        title={when.formatRange(new Date(view.startAt), new Date(view.endAt))}
        description="UK time"
      >
        {view.calendar && (!send.isSuccess || action === "confirm") && (
          <Button
            variant="outline"
            render={
              <a
                download="viewing.ics"
                href={calendarDataUrl({
                  ...view.calendar,
                  startAt: view.startAt,
                  endAt: view.endAt,
                  summary: "Property viewing",
                  location: view.address,
                  description: "Confirmed viewing",
                })}
              />
            }
          >
            Add to calendar
          </Button>
        )}
        {report ? (
          <>
            <p className="whitespace-pre-wrap text-sm">{report.vendorSafeSummary}</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <SettingsFact label="Overall" value={report.overallRating ?? "Unrated"} />
              <SettingsFact label="Price" value={report.pricePerception ?? "Unrated"} />
              <SettingsFact label="Condition" value={report.conditionRating ?? "Unrated"} />
            </div>
            {report.marketing && (
              <SettingsSection
                title="Marketing results"
                description="Figures at the time the agent shared the report."
              >
                <div className="grid grid-cols-2 gap-3">
                  <SettingsFact label="Portal enquiries" value={report.marketing.portalEnquiries} />
                  <SettingsFact label="Matches sent" value={report.marketing.matchesSent} />
                  <SettingsFact
                    label="Unique viewers"
                    value={report.marketing.uniqueAttendedApplicants}
                  />
                  <SettingsFact label="Offers" value={report.marketing.offersCount} />
                </div>
                <SettingsFact
                  label="Price feedback"
                  value={Object.entries(report.marketing.pricePerceptionBreakdown)
                    .map(([name, n]) => name + " (" + n + ")")
                    .join(", ")}
                />
                {report.marketing.topObjections.length > 0 && (
                  <SettingsFact
                    label="Common concerns"
                    value={report.marketing.topObjections
                      .map((o) => text(o.tag) + " (" + o.count + ")")
                      .join(", ")}
                  />
                )}
                {report.marketing.sharedSummaries.map((quote, i) => (
                  <blockquote className="border-l-2 pl-3 text-sm" key={quote + i}>
                    {quote}
                  </blockquote>
                ))}
              </SettingsSection>
            )}
            {report.positives?.length ? (
              <SettingsFact label="Highlights" value={report.positives.map(text).join(", ")} />
            ) : null}
            {report.objections?.length ? (
              <SettingsFact label="Concerns" value={report.objections.map(text).join(", ")} />
            ) : null}
          </>
        ) : send.isSuccess ? (
          <p role="status" className="text-sm">
            {saved}
          </p>
        ) : role === "feedback" ? (
          <>
            <p className="text-sm text-muted-foreground">
              The agent can share your ratings and selected topics with the owner. Comments go to
              the agent for review.
            </p>
            <ViewingFeedbackFields
              options={feedbackOptions}
              value={feedback}
              onChange={setFeedback}
            />
            <Button
              loading={send.isPending}
              disabled={
                !feedback.overallRating &&
                !feedback.pricePerception &&
                !feedback.conditionRating &&
                !feedback.applicantComments?.trim() &&
                !feedback.positives?.length &&
                !feedback.objections?.length
              }
              onClick={() => send.mutate({ action: "submit_feedback", feedback })}
            >
              Send feedback
            </Button>
          </>
        ) : choice ? (
          <>
            {choice === "refuse_access" ? (
              <p className="text-sm">Declining access stops the visit to your home.</p>
            ) : (
              <Field>
                <FieldLabel>
                  {choice === "cancel" ? "Reason for cancelling" : "Which time would work for you?"}
                </FieldLabel>
                <Textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={VIEWING_LIMITS.feedbackChars}
                />
              </Field>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={send.isPending} onClick={() => setChoice(null)}>
                Go back
              </Button>
              <Button
                variant={choice === "request_reschedule" ? "default" : "destructive"}
                loading={send.isPending}
                disabled={choice !== "refuse_access" && !reason.trim()}
                onClick={() =>
                  send.mutate(
                    choice === "refuse_access"
                      ? { action: choice }
                      : { action: choice, reason: reason.trim() },
                  )
                }
              >
                {choice === "refuse_access"
                  ? "Decline access"
                  : choice === "cancel"
                    ? "Cancel viewing"
                    : "Request another time"}
              </Button>
            </div>
          </>
        ) : (
          <>
            {tenant && (
              <p className="text-sm">
                {requiresKeyPermission
                  ? "The agent is asking to use office keys for this visit."
                  : "The agent is asking you to be present to let them in."}{" "}
                You can decline or suggest a different time.
              </p>
            )}
            {shortNotice && (
              <FieldLabel>
                <Checkbox checked={waive} onCheckedChange={setWaive} />I agree to less than{" "}
                {view.noticeHours} hours’ notice for this visit only.
              </FieldLabel>
            )}
            <Button
              loading={send.isPending}
              disabled={shortNotice && !waive}
              onClick={() =>
                send.mutate(
                  tenant
                    ? {
                        action: "confirm",
                        occupantAccessMode: requiresKeyPermission
                          ? "permission_to_use_keys"
                          : "tenant_present",
                        waiveNotice: waive,
                      }
                    : { action: "confirm" },
                )
              }
            >
              {permission}
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={send.isPending}
                onClick={() => setChoice("request_reschedule")}
              >
                Suggest another time
              </Button>
              <Button
                variant="ghost"
                disabled={send.isPending}
                onClick={() => setChoice(tenant ? "refuse_access" : "cancel")}
              >
                {tenant ? "Decline access" : "Cancel viewing"}
              </Button>
            </div>
          </>
        )}
        {send.isError && (
          <ErrorAlert title="Response not recorded" message={errorText(send.error)} />
        )}
      </SettingsSection>
    </main>
  )
}
