"use client"

import { LettingsServiceLevel } from "@proply/contracts/appraisal"
import { AccessAttempt, TenantService, type ProgrammeDetail } from "@proply/contracts/compliance"
import type { CompliancePanel } from "./compliance-history"
import { Checkbox } from "./checkbox"
import { Label } from "./label"
import {
  ComplianceForm,
  ComplianceField,
  ComplianceFile,
  ComplianceSelect,
  ComplianceNote,
  InspectionFields,
  choices,
  peopleChoices,
} from "./compliance-form"

export interface ComplianceSelection {
  kind: CompliancePanel
  eventId: string
  documentId?: string
  version: number
}
interface Props {
  detail: ProgrammeDetail
  panel: ComplianceSelection
  pending: boolean
  onSubmit: (form: FormData) => void
}

export const actionLabels: Record<CompliancePanel, string> = {
  upload: "Submit report",
  use_completion: "Use maintenance report",
  review: "Review report",
  settle_visit: "Release inspection for billing",
  resolve: "Verify remedial closure",
  request: "Request inspection",
  instruct: "Arrange contractor",
  cancel: "Cancel inspection",
  schedule: "Schedule inspection",
  access: "Log access attempt",
  application: "Record licence application",
  remind: "Email landlord",
  link: "Create secure link",
  approval: "Record landlord decision",
  authority: "Record council delivery",
  serve: "Record tenant delivery",
  revoke_links: "Revoke links",
  reopen: "Reopen approval",
  configure: "Edit management terms",
  not_applicable: "Mark not applicable",
  reactivate: "Reactivate programme",
}
export function ComplianceActions({ panel, detail, pending, onSubmit }: Props) {
  const { kind, documentId } = panel
  const { summary, events, suppliers, owners, recipients } = detail
  const { programme: p, definition: d } = summary
  const e = events.find((v) => v.id === panel.eventId)
  if (!e || panel.version !== p.version)
    return (
      <p role="alert">The programme changed. Close this panel and review the latest details.</p>
    )
  const contactOptions = recipients.map((r, i) => ({
    value: String(i),
    label: r.name + " (" + r.tenancyId + ")",
  }))
  const reject = kind === "review" || kind === "approval"
  const title = actionLabels[kind]
  const approval = e.status === "awaiting_approval"
  const reasons =
    d.certificateType === "gas_safety_cp12"
      ? ["no_gas_supply"]
      : d.certificateType === "epc"
        ? ["listed_building_epc_exempt"]
        : d.licensing
          ? ["non_hmo_property", "not_applicable_other"]
          : ["not_applicable_other"]
  const contractor = e.data.contractorId
  return (
    <ComplianceForm
      title={d.label}
      onSubmit={onSubmit}
      pending={pending}
      submit={
        kind === "review" ? "Accept findings" : kind === "approval" ? "Record approval" : title
      }
      alternate={reject ? "Reject" : undefined}
      danger={["reopen", "cancel", "not_applicable", "revoke_links"].includes(kind)}
    >
      {(kind === "upload" || kind === "use_completion") && (
        <InspectionFields
          linked={kind === "use_completion"}
          definition={d}
          suppliers={suppliers}
          owners={owners}
          contractorId={contractor}
        />
      )}
      {kind === "review" && (
        <>
          <p className="col-span-full">
            Check the attached report, address, inspection date, registration and findings.
            Accepting mandatory defects opens remedial work.
          </p>
          {d.certifications.length > 0 && !e.data.certificate?.contractorId && (
            <ComplianceSelect
              label="Match contractor"
              name="contractorId"
              options={peopleChoices(suppliers)}
              optional
            />
          )}
          <ComplianceNote label="Review notes or reason for rejection" />
        </>
      )}
      {kind === "resolve" && (
        <>
          <p className="col-span-full">
            Check that all linked work is signed off in Maintenance and the written confirmation
            covers each defect.
          </p>
          {!contractor && d.certifications.length > 0 && (
            <ComplianceSelect
              name="contractorId"
              label="Original inspector"
              options={peopleChoices(suppliers)}
              initial={e.data.certificate?.contractorId ?? null}
              optional
            />
          )}
          <ComplianceFile label="Written confirmation" />
          <ComplianceNote label="Verification notes" />
        </>
      )}
      {kind === "access" && (
        <>
          <ComplianceField name="attemptedAt" label="Contact date and time" type="datetime-local" />
          <ComplianceField name="noticeHoursGiven" label="Hours of notice" type="number" min={0} />
          <ComplianceSelect
            name="channel"
            label="Method"
            options={choices(AccessAttempt.fields.channel.literals)}
          />
          <ComplianceSelect
            name="outcome"
            label="Outcome"
            options={choices(AccessAttempt.fields.outcome.literals)}
          />
          <Label className="col-span-full">
            <Checkbox name="formalNotice" />
            Formal notice sent by tracked post
          </Label>
          <ComplianceFile label="Evidence" />
        </>
      )}
      {kind === "application" && (
        <>
          <ComplianceField name="reference" label="Application reference" />
          <ComplianceField name="submittedOn" label="Submitted" type="date" />
        </>
      )}
      {kind === "configure" && (
        <>
          {p.propertyId && (
            <ComplianceSelect
              label="Service level"
              name="serviceLevel"
              options={choices(LettingsServiceLevel.literals)}
              initial={p.serviceLevel}
            />
          )}
          <ComplianceField
            name="limit"
            label="Works limit (£)"
            type="number"
            step="0.01"
            min={0}
            defaultValue={p.walOverridePence !== null ? p.walOverridePence / 100 : ""}
            required={false}
          />
          <ComplianceSelect
            label="Preferred contractor"
            name="contractorId"
            initial={p.preferredContractorId}
            options={peopleChoices(suppliers)}
            optional
          />
        </>
      )}
      {kind === "instruct" && (
        <>
          <ComplianceSelect
            label="Contractor"
            name="contractorId"
            initial={p.preferredContractorId}
            options={peopleChoices(suppliers)}
          />
          <ComplianceField name="appointmentDate" label="Inspection date" type="date" />
          <ComplianceField
            name="estimate"
            label="Estimated cost (£)"
            type="number"
            min="0.01"
            step="0.01"
          />
          <p className="col-span-full text-muted-foreground">
            Maintenance checks authorisation and registration before booking.
          </p>
        </>
      )}
      {kind === "schedule" && (
        <ComplianceField
          name="dueDate"
          type="date"
          label="Due by"
          defaultValue={p.currentExpiryDate ?? e.dueDate}
        />
      )}
      {kind === "not_applicable" && (
        <>
          <div className="col-span-full">
            <ComplianceSelect label="Reason" name="reason" options={choices(reasons)} />
          </div>
          <ComplianceNote label="Supporting evidence" />
        </>
      )}
      {["cancel", "reactivate", "reopen", "settle_visit"].includes(kind) && (
        <ComplianceNote label="Reason and supporting evidence" />
      )}
      {kind === "approval" && <ComplianceNote label="Landlord decision and evidence" />}
      {kind === "authority" && <ComplianceNote label="Authority and delivery reference" />}
      {(kind === "serve" || (kind === "link" && documentId)) && (
        <div className="col-span-full">
          <ComplianceSelect name="recipient" label="Adult occupier" options={contactOptions} />
        </div>
      )}
      {kind === "serve" && (
        <>
          <ComplianceField name="servedAt" label="Delivered at" type="datetime-local" />
          <ComplianceSelect
            name="channel"
            label="Method"
            options={choices(TenantService.fields.channel.literals)}
          />
          <ComplianceNote label="Proof of delivery" />
        </>
      )}
      {kind === "link" && !documentId && (
        <div className="col-span-full">
          <ComplianceSelect
            name="partyId"
            label={approval ? "Landlord approval" : "Recipient"}
            options={[
              ...(e.status === "in_progress" && contractor
                ? [{ value: contractor, label: "Assigned contractor" }]
                : []),
              ...(!e.data.contractorId || approval ? peopleChoices(owners) : []),
            ]}
          />
        </div>
      )}
      {kind === "link" && (
        <p className="col-span-full text-muted-foreground">
          Send this private link only to the selected recipient. You can revoke it from the cycle.
        </p>
      )}
      {kind === "request" && (
        <p className="col-span-full">Open an instruction request for the current cycle.</p>
      )}
      {kind === "remind" && (
        <p className="col-span-full">
          Send a secure {approval ? "approval" : "report"} link to the registered landlord.
        </p>
      )}
      {kind === "revoke_links" && (
        <p className="col-span-full">
          This immediately withdraws every link for cycle {e.cycleNumber}, including tenant download
          links.
        </p>
      )}
    </ComplianceForm>
  )
}
