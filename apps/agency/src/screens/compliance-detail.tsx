import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Schema } from "effect"
import { useState } from "react"
import {
  complianceError,
  downloadEvidence,
  formText,
  formNumber,
  readInspection,
  readReport,
  readUpload,
} from "@proply/client/compliance"
import { ProgrammeAction, type ProgrammeDetail, type IssueLink } from "@proply/contracts/compliance"
import { AppraisalOptionSelect } from "@proply/ui/components/appraisal-option-select"
import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Card, CardPanel } from "@proply/ui/components/card"
import {
  ComplianceActions,
  actionLabels,
  type ComplianceSelection,
} from "@proply/ui/components/compliance-actions"
import { ComplianceHistory, type CompliancePanel } from "@proply/ui/components/compliance-history"
import { humanise } from "@proply/ui/components/compliance-form"
import { CopyField } from "@proply/ui/components/instruction-copy-field"
import { PageHeader } from "@proply/ui/components/page-header"
import { RecordDrawer, RecordMetaGrid } from "@proply/ui/components/record-drawer"
import { rpc } from "../lib/rpc"

interface Props {
  complianceId: string
  onBack: () => void
  onOpenMaintenance: (issueId: string) => void
  onOpenProperty: (propertyId: string) => void
}
const recipientFor = (detail: ProgrammeDetail, form: FormData) => {
  const index = formNumber(form, "recipient")
  const person = index === null ? null : detail.recipients[index]
  if (!person) throw new Error("Choose a recipient.")
  return { partyId: person.partyId, tenancyId: person.tenancyId }
}
async function makeLink(detail: ProgrammeDetail, panel: ComplianceSelection, form: FormData) {
  const { eventId, documentId } = panel
  const { programme: p, stage } = detail.summary
  const event = detail.events.find((e) => e.id === eventId)
  const person = documentId
    ? recipientFor(detail, form)
    : { partyId: formText(form, "partyId"), tenancyId: null }
  if (!person.partyId) throw new Error("Select a recipient.")
  const purpose = documentId
    ? "tenant"
    : person.partyId === event?.data.contractorId
      ? "contractor"
      : stage === "awaiting_approval"
        ? "approval"
        : "landlord"
  const input: IssueLink = {
    programmeId: p.id,
    eventId,
    documentId: documentId ?? null,
    purpose,
    ...person,
  }
  const origin =
    purpose === "contractor"
      ? (import.meta.env.VITE_CONTRACTOR_URL ?? "http://localhost:3001")
      : (import.meta.env.VITE_RESIDENT_URL ?? "http://localhost:3002")
  const token = await rpc.compliance((c) => c.ComplianceLink(input))
  return new URL("/compliance#" + token, origin).toString()
}
async function readAction(detail: ProgrammeDetail, panel: ComplianceSelection, form: FormData) {
  const { kind, documentId } = panel
  const value = (key: string) => formText(form, key)
  const instant = (name: string) => new Date(value(name)).toISOString()
  const note = value("note")
  const approve = value("decision") === "approve"
  const contractorId = value("contractorId")
  const limit = formNumber(form, "limit")
  const action = async () => {
    switch (kind) {
      case "use_completion":
        return { kind, inspection: readInspection(form), documentId }
      case "upload":
        return readReport(form)
      case "resolve":
        return {
          kind,
          note,
          file: await readUpload(form),
          ...(contractorId ? { contractorId } : {}),
        }
      case "review":
        return {
          kind,
          note,
          decision: approve ? "approve" : "reject",
          ...(contractorId ? { contractorId } : {}),
        }
      case "configure":
        return {
          kind,
          serviceLevel: value("serviceLevel") || "fully_managed",
          walOverridePence: limit === null ? null : Math.round(limit * 100),
          preferredContractorId: contractorId || null,
        }
      case "not_applicable":
        return { kind, note, reason: value("reason") }
      case "instruct":
        return {
          kind,
          contractorId,
          appointmentDate: value("appointmentDate"),
          estimatePence: Math.round(Number(value("estimate")) * 100),
        }
      case "schedule":
        return { kind, dueDate: value("dueDate") }
      case "application":
        return { kind, submittedOn: value("submittedOn"), reference: value("reference") }
      case "access":
        return {
          kind,
          file: await readUpload(form),
          attempt: {
            channel: value("channel"),
            outcome: value("outcome"),
            noticeHoursGiven: formNumber(form, "noticeHoursGiven"),
            formalNotice: form.has("formalNotice"),
            attemptedAt: instant("attemptedAt"),
          },
        }
      case "serve":
        return {
          kind,
          delivery: {
            documentId,
            ...recipientFor(detail, form),
            proof: note,
            channel: value("channel"),
            servedAt: instant("servedAt"),
          },
        }
      case "authority":
        return { kind, proof: note }
      case "approval":
        return { kind, approve, evidence: note }
      case "request":
      case "remind":
      case "revoke_links":
        return { kind }
      default:
        return { kind, reason: note }
    }
  }
  const result = await action()
  if (!Schema.is(ProgrammeAction)(result))
    throw new Error("Check the required dates, references and selections.")
  return result
}

export function ComplianceDetailScreen({
  complianceId: programmeId,
  onBack,
  onOpenMaintenance,
  onOpenProperty,
}: Props) {
  const cache = useQueryClient()
  const [panel, setPanel] = useState<ComplianceSelection | null>(null)
  const [tenancy, setTenancy] = useState<string | null>(null)
  const {
    data: detail,
    error,
    isPending,
    refetch,
  } = useQuery({
    queryKey: ["compliance", "programme", programmeId],
    queryFn: () => rpc.compliance((c) => c.ComplianceGet({ programmeId })),
  })
  const propertyId = detail?.summary.programme.propertyId
  const checks = useQuery({
    queryKey: ["compliance", "readiness", propertyId, tenancy],
    enabled: Boolean(tenancy && propertyId),
    queryFn: () =>
      rpc.compliance((c) =>
        c.ComplianceReadiness({ propertyId: propertyId ?? "", tenancyId: tenancy ?? "" }),
      ),
  })
  const action = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (form: FormData) => {
      if (!panel || !detail) throw new Error("Open the programme again.")
      if (panel.kind === "link") return makeLink(detail, panel, form)
      const change = await readAction(detail, panel, form)
      const input = {
        programmeId,
        eventId: panel.eventId,
        version: panel.version,
        requestId: crypto.randomUUID(),
        action: change,
      }
      await rpc.compliance((c) => c.ComplianceChange(input))
      return null
    },
    onSuccess: async (url) => {
      if (!url) setPanel(null)
      await cache.invalidateQueries({ queryKey: ["compliance"] })
    },
  })
  const files = useMutation({
    gcTime: 0,
    mutationFn: async ({ eventId, documentId }: { eventId: string; documentId?: string }) => {
      const file = await rpc.compliance((c) =>
        documentId
          ? c.ComplianceFile({ programmeId, documentId })
          : c.ComplianceEvidencePack({ programmeId, eventId }),
      )
      downloadEvidence(file)
    },
  })
  if (!detail || error)
    return (
      <div className="grid justify-items-start gap-3 p-6">
        <Button onClick={onBack} variant="outline">
          Back to register
        </Button>
        <p role="status">
          {isPending ? "Loading programme…" : (complianceError(error) ?? "Programme unavailable.")}
        </p>
        {error && <Button onClick={() => void refetch()}>Retry</Button>}
      </div>
    )
  const { programme: p, definition: d, stage, verified } = detail.summary
  const current = detail.events.find((e) => e.id === p.mostRecentEventId)
  const open = (kind: CompliancePanel, eventId = p.mostRecentEventId, documentId?: string) => {
    action.reset()
    setPanel({ kind, eventId, version: p.version, ...(documentId ? { documentId } : {}) })
  }
  const ready = tenancy ? checks.data : detail.readiness
  const actions: CompliancePanel[] = []
  const planned = detail.work.find(
    (w) => w.eventId === p.mostRecentEventId && w.kind === "planned" && w.status !== "cancelled",
  )
  const accepting = [
    "pending",
    "instruction_requested",
    "in_progress",
    "awaiting_approval",
  ].includes(stage)
  if (detail.canEdit && !p.paused) {
    if (p.notApplicable) actions.push("reactivate")
    else {
      if (stage === "awaiting_review") actions.push("review")
      if (stage === "remedials_raised" || stage === "completed_remedials_raised")
        actions.push("resolve")
      if (stage === "remedials_raised" && planned?.status === "completed")
        actions.push("settle_visit")
      if (stage === "cancelled") actions.push("schedule")
      if (stage === "awaiting_approval" && detail.canManage) actions.push("approval")
      if (accepting && planned?.status !== "queued") actions.push("upload")
      if (stage === "pending" && p.serviceLevel === "fully_managed") actions.push("request")
      if (
        ["pending", "instruction_requested"].includes(stage) &&
        p.serviceLevel !== "let_only" &&
        !planned
      )
        actions.push("instruct")
      if (accepting && d.certificateType === "gas_safety_cp12") actions.push("access")
      if (accepting && d.licensing) actions.push("application")
      const owner =
        detail.owners.length > 0 && (!current?.data.contractorId || stage === "awaiting_approval")
      if (accepting && owner) actions.push("remind")
      if ((accepting && owner) || (stage === "in_progress" && current?.data.contractorId))
        actions.push("link")
      if (detail.canManage) actions.push("configure")
      if (
        ["pending", "instruction_requested", "awaiting_approval", "cancelled"].includes(stage) &&
        d.certificateType !== "electrical_eicr"
      )
        actions.push("not_applicable")
      if (accepting) actions.push("cancel")
    }
  }
  const tenancyOptions = [...new Set(detail.recipients.map((r) => r.tenancyId))].map((value) => ({
    value,
    label:
      detail.recipients
        .filter((r) => r.tenancyId === value)
        .map((r) => r.name)
        .join(", ") +
      " (" +
      value +
      ")",
  }))
  return (
    <div className="flex min-h-full flex-col gap-5 p-6 text-sm">
      <div className="flex gap-2">
        <Button onClick={onBack} variant="outline">
          Back to register
        </Button>
        {propertyId && (
          <Button variant="link" onClick={() => onOpenProperty(propertyId)}>
            Property
          </Button>
        )}
      </div>
      <PageHeader
        title={d.label}
        description={detail.summary.address}
        badge={
          <Badge
            variant={p.paused || p.notApplicable ? "outline" : verified ? "success" : "warning"}
          >
            {p.paused ? "Paused" : humanise(p.complianceState)}
          </Badge>
        }
      />
      <RecordMetaGrid
        className="lg:grid-cols-4"
        items={[
          { label: "Renewal", value: humanise(stage) },
          { label: "Verified expiry", value: p.currentExpiryDate ?? "None" },
          {
            label: detail.summary.deadline ? "Remedy by" : "Due date",
            value: p.notApplicable ? "—" : (detail.summary.deadline ?? detail.summary.dueDate),
          },
          { label: "Management", value: humanise(p.serviceLevel) },
        ]}
      />
      {p.notApplicable && (
        <p>
          {humanise(p.notApplicable.reason)} — {p.notApplicable.note}
        </p>
      )}
      {p.hseDefenceStatus !== "none" && (
        <p role="status">
          {p.hseDefenceStatus === "in_progress"
            ? "Access attempts in progress."
            : "Refer access evidence to the branch manager."}{" "}
          Access evidence does not extend the certificate.
        </p>
      )}
      {actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {actions.map((kind, i) => (
            <Button
              variant={kind === "cancel" ? "destructive-outline" : i === 0 ? "default" : "outline"}
              key={kind}
              onClick={() => open(kind)}
            >
              {actionLabels[kind]}
            </Button>
          ))}
        </div>
      )}
      {files.error && <p role="alert">{complianceError(files.error)}</p>}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <ComplianceHistory
          detail={detail}
          open={open}
          onOpenMaintenance={onOpenMaintenance}
          download={(eventId, documentId) =>
            files.mutate({ eventId, ...(documentId ? { documentId } : {}) })
          }
        />
        <div className="grid min-w-0 gap-4">
          {propertyId && (
            <Card>
              <CardPanel className="grid gap-3">
                <h2 className="font-semibold">Property readiness</h2>
                {tenancyOptions.length > 0 && (
                  <AppraisalOptionSelect
                    aria-label="Tenancy"
                    options={tenancyOptions}
                    value={tenancy}
                    onValueChange={setTenancy}
                    clearLabel="Property only"
                    placeholder="Choose tenancy to check delivery"
                  />
                )}
                {checks.error ? (
                  <p role="alert">{complianceError(checks.error)}</p>
                ) : ready ? (
                  <>
                    {[
                      { label: "Letting", items: ready.lettingBlockers },
                      { label: "Move-in", items: ready.moveInBlockers },
                      { label: "Warnings", items: ready.warnings },
                    ].map((group) => (
                      <div className="grid gap-1" key={group.label}>
                        <span className="font-medium">{group.label}</span>
                        {group.items.length ? (
                          group.items.map((item, index) => (
                            <span key={item + index} className="text-muted-foreground">
                              {item}
                            </span>
                          ))
                        ) : (
                          <span className="text-muted-foreground">None recorded</span>
                        )}
                      </div>
                    ))}
                  </>
                ) : (
                  <p>Checking readiness…</p>
                )}
              </CardPanel>
            </Card>
          )}
          <Card>
            <CardPanel className="grid gap-3">
              <h2 className="font-semibold">Activity</h2>
              {detail.history.map((entry, index) => (
                <div className="grid gap-1 border-t pt-3 break-words" key={entry.at + index}>
                  <span>{humanise(entry.action.split(".").at(-1) ?? entry.action)}</span>
                  {entry.detail && <p>{entry.detail}</p>}
                  <span className="text-xs text-muted-foreground">
                    {new Date(entry.at).toLocaleString("en-GB")} —{" "}
                    {entry.actor ?? "Scheduled check"}
                  </span>
                </div>
              ))}
            </CardPanel>
          </Card>
        </div>
      </div>
      {panel && (
        <RecordDrawer
          open
          title={actionLabels[panel.kind]}
          onOpenChange={(active) => {
            if (!active && !action.isPending) {
              setPanel(null)
              action.reset()
            }
          }}
        >
          {action.data ? (
            <>
              <p>Share this link privately with the selected recipient.</p>
              <CopyField value={action.data} label="Secure link" />
            </>
          ) : (
            <ComplianceActions
              detail={detail}
              panel={panel}
              pending={action.isPending}
              onSubmit={action.mutate}
            />
          )}
          {action.error && (
            <p className="text-sm text-destructive-foreground" role="alert">
              {complianceError(action.error)}
            </p>
          )}
        </RecordDrawer>
      )}
    </div>
  )
}
