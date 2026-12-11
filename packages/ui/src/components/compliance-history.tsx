"use client"

import type { ProgrammeDetail, ProgrammeAction } from "@proply/contracts/compliance"
import { Button } from "./button"
import { Card, CardPanel } from "./card"
import { Badge } from "./badge"
import { humanise } from "./compliance-form"
import { RecordMetaGrid } from "./record-drawer"

export type CompliancePanel = ProgrammeAction["kind"] | "link"
interface Props {
  detail: ProgrammeDetail
  open: (kind: CompliancePanel, eventId: string, documentId?: string) => void
  download: (eventId: string, documentId?: string) => void
  onOpenMaintenance: (issueId: string) => void
}
const dateTime = (input: string) =>
  new Date(input).toLocaleString("en-GB", { timeZone: "Europe/London" })
export function ComplianceHistory({ detail, open, download, onOpenMaintenance }: Props) {
  const { events, deliveries, work, attempts, canEdit, canManage, summary } = detail
  const p = summary.programme
  return (
    <div className="grid min-w-0 gap-4">
      {events.map((e) => {
        const {
          certificate: cert,
          review,
          approval,
          licenceApplication,
          remedialProofId,
          authorityProof,
        } = e.data
        const orders = work.filter((w) => w.eventId === e.id)
        const logs = attempts.filter((a) => a.eventId === e.id)
        const accepted = ["complete", "remedials_raised", "completed_remedials_raised"].includes(
          e.status,
        )
        const current = e.id === p.mostRecentEventId
        return (
          <Card key={e.id}>
            <CardPanel className="grid gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="font-semibold">Cycle {e.cycleNumber}</h3>
                <Badge
                  variant={
                    e.status === "complete" ? "success" : e.data.deadline ? "error" : "outline"
                  }
                >
                  {humanise(e.status)}
                </Badge>
                <span className="ml-auto text-muted-foreground">Due {e.dueDate}</span>
              </div>
              {e.data.cancellationReason && <p>{e.data.cancellationReason}</p>}
              {licenceApplication && (
                <p>
                  Application {licenceApplication.reference} submitted{" "}
                  {licenceApplication.submittedOn}
                </p>
              )}
              {e.data.appointmentDate && <p>Visit on {e.data.appointmentDate}</p>}
              {approval && (
                <p>
                  Estimate £{(approval.estimatePence / 100).toFixed(2)} —{" "}
                  {approval.evidence ?? "Awaiting approval"}
                </p>
              )}
              {e.data.supplierWarning && (
                <p role="alert" className="text-destructive-foreground">
                  Contractor registration needs attention.
                </p>
              )}
              {orders.map((w) => (
                <div className="flex flex-wrap items-center gap-2" key={w.sourceId}>
                  <Badge variant={w.lastError ? "warning" : "outline"}>
                    {humanise(w.kind)} work
                  </Badge>
                  {humanise(w.status)}
                  {w.issueId && (
                    <Button
                      size="sm"
                      variant="link"
                      onClick={() => {
                        if (w.issueId) onOpenMaintenance(w.issueId)
                      }}
                    >
                      Maintenance {w.issueId}
                    </Button>
                  )}
                  {current && w.kind === "planned" && w.completionDocumentId && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => download(e.id, w.completionDocumentId ?? undefined)}
                      >
                        Download completion
                      </Button>
                      {canEdit && e.status === "in_progress" && (
                        <Button
                          size="sm"
                          onClick={() =>
                            open("use_completion", e.id, w.completionDocumentId ?? undefined)
                          }
                        >
                          Use report
                        </Button>
                      )}
                    </>
                  )}
                  {w.lastError && (
                    <p className="w-full text-destructive-foreground">{w.lastError}</p>
                  )}
                </div>
              ))}
              {cert && (
                <>
                  <RecordMetaGrid
                    items={[
                      { label: "Inspected", value: cert.inspectionDate },
                      {
                        label: "Report expiry",
                        value:
                          cert.expiry + (cert.anniversaryPreserved ? " (anniversary kept)" : ""),
                      },
                      {
                        label: "Reported defects",
                        value: cert.defects.join(", ") || "None recorded",
                      },
                      { label: "Submitted", value: dateTime(cert.uploadedAt) },
                      ...(cert.contractorId
                        ? [
                            {
                              label: "Contractor",
                              value:
                                detail.suppliers.find((s) => s.id === cert.contractorId)?.name ??
                                cert.contractorId,
                            },
                          ]
                        : []),
                      ...(cert.registration
                        ? [{ label: humanise(cert.registration), value: cert.registrationNumber }]
                        : []),
                      ...(cert.engineerId ? [{ label: "Engineer", value: cert.engineerId }] : []),
                      ...(cert.energy
                        ? [
                            {
                              label: "EPC",
                              value: cert.energy.band + " (" + cert.energy.currentRating + ")",
                            },
                            { label: "Certificate number", value: cert.energy.certificateNumber },
                          ]
                        : []),
                      ...(cert.energy?.exemption
                        ? [
                            { label: "Exemption", value: cert.energy.exemption.registerRef },
                            {
                              label: "Exemption ends",
                              value: e.data.exemptionInvalidatedAt
                                ? "Withdrawn"
                                : cert.energy.exemption.expiresOn,
                            },
                          ]
                        : []),
                      ...(cert.licence
                        ? [
                            { label: cert.licence.authority, value: cert.licence.licenceNumber },
                            {
                              label: "Maximum occupiers",
                              value: cert.licence.maxOccupiers ?? "Unspecified",
                            },
                            {
                              label: "Maximum households",
                              value: cert.licence.maxHouseholds ?? "Unspecified",
                            },
                            {
                              label: "Conditions",
                              value: cert.licence.conditions || "None recorded",
                            },
                          ]
                        : []),
                    ]}
                  />
                  {cert.notes && <p className="whitespace-pre-wrap break-words">{cert.notes}</p>}
                  {review && (
                    <p>
                      {humanise(review.decision)} on {dateTime(review.at)} — {review.note}
                    </p>
                  )}
                  {e.data.deadline && !remedialProofId && (
                    <p role="alert">Remedial evidence due by {e.data.deadline}</p>
                  )}
                  {[cert.documentId, remedialProofId].map(
                    (doc) =>
                      doc && (
                        <div className="grid gap-2 border-t pt-3" key={doc}>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button size="sm" variant="outline" onClick={() => download(e.id, doc)}>
                              Download {doc === remedialProofId ? "remedial proof" : "report"}
                            </Button>
                            {canEdit && accepted && !p.paused && detail.recipients.length > 0 && (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => open("link", e.id, doc)}
                                >
                                  Tenant link
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => open("serve", e.id, doc)}
                                >
                                  Record delivery
                                </Button>
                              </>
                            )}
                          </div>
                          {deliveries
                            .filter((d) => d.documentId === doc)
                            .map((d) => (
                              <p
                                className="text-xs text-muted-foreground"
                                key={d.tenancyId + d.partyId}
                              >
                                {detail.recipients.find((r) => r.partyId === d.partyId)?.name ??
                                  d.partyId}{" "}
                                — {dateTime(d.servedAt)} via {humanise(d.channel)} — {d.proof}
                              </p>
                            ))}
                        </div>
                      ),
                  )}
                  {summary.definition.trade === "electrical" &&
                    remedialProofId &&
                    (authorityProof ? (
                      <p>
                        Authority served {dateTime(authorityProof.at)} — {authorityProof.proof}
                      </p>
                    ) : (
                      canEdit && (
                        <Button variant="outline" onClick={() => open("authority", e.id)}>
                          Record local authority delivery
                        </Button>
                      )
                    ))}
                </>
              )}
              {logs.length > 0 && (
                <div className="grid gap-2">
                  {logs.map((a) => (
                    <div key={a.evidenceId} className="flex flex-wrap items-center gap-2">
                      <span>{dateTime(a.attemptedAt)}</span>
                      <span>{humanise(a.channel)}</span>
                      <span>{humanise(a.outcome)}</span>
                      <Button variant="link" size="sm" onClick={() => download(e.id, a.evidenceId)}>
                        Evidence
                      </Button>
                    </div>
                  ))}
                  <Button variant="outline" onClick={() => download(e.id)}>
                    Download evidence pack
                  </Button>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {canManage &&
                  e.id === p.mostRecentCompliantEventId &&
                  summary.stage === "pending" && (
                    <Button variant="destructive-outline" onClick={() => open("reopen", e.id)}>
                      Reopen approval
                    </Button>
                  )}
                {canEdit && (accepted || current) && (
                  <Button variant="ghost" onClick={() => open("revoke_links", e.id)}>
                    Revoke cycle links
                  </Button>
                )}
              </div>
            </CardPanel>
          </Card>
        )
      })}
    </div>
  )
}
