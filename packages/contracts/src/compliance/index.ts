import { Schema as S } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { AgencyError, LettingsServiceLevel, StaffSession } from "../appraisal"
import {
  oneTarget,
  AccessAttempt,
  Asset,
  CalendarDay,
  FileUpload,
  GrantPurpose,
  Identifier,
  Inspection,
  NonApplicability,
  NonNegative,
  ProgrammeDefinition,
  ProgrammeDetail,
  ProgrammeSummary,
  Readiness,
  ReadinessInput,
  Reason,
  TenantService,
} from "./models"
export * from "./models"

const optionalId = S.NullOr(Identifier)
const mandate = {
  serviceLevel: LettingsServiceLevel,
  walOverridePence: S.NullOr(NonNegative),
  preferredContractorId: optionalId,
}
export const BindProgramme = S.Struct({
  requestId: Identifier,
  code: Identifier,
  propertyId: optionalId,
  blockId: optionalId,
  ...mandate,
}).check(S.makeFilter(oneTarget))
export type BindProgramme = typeof BindProgramme.Type
export const CreateBlock = S.Struct({
  label: Identifier,
  costCode: Identifier,
  propertyIds: S.NonEmptyArray(Identifier),
})
export type CreateBlock = typeof CreateBlock.Type
const action = <const K extends string, F extends S.Struct.Fields>(kind: K, fields: F) =>
  S.Struct({ kind: S.Literal(kind), ...fields })
export const ProgrammeAction = S.Union([
  action("configure", mandate),
  action("not_applicable", { reason: NonApplicability.fields.reason, note: Reason }),
  action("reactivate", { reason: Reason }),
  action("request", {}),
  action("instruct", {
    contractorId: Identifier,
    appointmentDate: CalendarDay,
    estimatePence: NonNegative,
  }),
  action("approval", { approve: S.Boolean, evidence: Reason }),
  action("cancel", { reason: Reason }),
  action("schedule", { dueDate: CalendarDay }),
  action("upload", { inspection: Inspection, file: FileUpload }),
  action("use_completion", { inspection: Inspection, documentId: Identifier }),
  action("review", {
    contractorId: S.optionalKey(Identifier),
    decision: S.Literals(["approve", "reject"]),
    note: Reason,
  }),
  action("settle_visit", { reason: Reason }),
  action("resolve", { file: FileUpload, note: Reason, contractorId: S.optionalKey(Identifier) }),
  action("serve", { delivery: TenantService }),
  action("authority", { proof: Reason }),
  action("access", { attempt: AccessAttempt, file: FileUpload }),
  action("reopen", { reason: Reason }),
  action("application", { reference: Identifier, submittedOn: CalendarDay }),
  action("revoke_links", {}),
  action("remind", {}),
])
export type ProgrammeAction = typeof ProgrammeAction.Type
export const ChangeProgramme = S.Struct({
  requestId: Identifier,
  programmeId: Identifier,
  eventId: Identifier,
  version: S.Int,
  action: ProgrammeAction,
})
export type ChangeProgramme = typeof ChangeProgramme.Type
export const IssueLink = S.Struct({
  programmeId: Identifier,
  eventId: Identifier,
  purpose: GrantPurpose,
  partyId: Identifier,
  tenancyId: optionalId,
  documentId: optionalId,
})
export type IssueLink = typeof IssueLink.Type
export const Register = S.Struct({
  branches: S.Array(S.Struct({ id: Identifier, name: S.String })),
  programmes: S.Array(ProgrammeSummary),
  assets: S.Array(Asset),
  definitions: S.Array(ProgrammeDefinition),
  canEdit: S.Boolean,
  canManage: S.Boolean,
})
export const PortalInfo = S.Struct({
  purpose: GrantPurpose,
  address: S.String,
  definition: ProgrammeDefinition,
  dueDate: CalendarDay,
  reason: S.NullOr(S.String),
  estimatePence: S.NullOr(NonNegative),
  documentName: optionalId,
  canUpload: S.Boolean,
})
export type PortalInfo = typeof PortalInfo.Type
export const PortalAction = S.Union([
  action("upload", { inspection: Inspection, file: FileUpload }),
  action("approval", { approve: S.Boolean, evidence: Reason }),
])
export type PortalAction = typeof PortalAction.Type
const programmeId = { programmeId: Identifier }
const call = <const T extends string, P extends S.Struct.Fields, R extends S.Top>(
  tag: T,
  payload: P,
  success: R,
) => Rpc.make(tag, { payload, success, error: AgencyError })
const token = { token: Identifier }
export class ComplianceRpcs extends RpcGroup.make(
  call("ComplianceRegister", {}, Register),
  call("ComplianceGet", programmeId, ProgrammeDetail),
  call("ComplianceReadiness", ReadinessInput.fields, Readiness),
  Rpc.make("ComplianceBind", { payload: BindProgramme, success: Identifier, error: AgencyError }),
  call("ComplianceCreateBlock", CreateBlock.fields, Identifier),
  call(
    "ComplianceSetDefinition",
    { code: Identifier, instructionDays: NonNegative, requiresReview: S.Boolean },
    ProgrammeDefinition,
  ),
  call("ComplianceChange", ChangeProgramme.fields, Identifier),
  call("ComplianceLink", IssueLink.fields, Identifier),
  call("ComplianceFile", { ...programmeId, documentId: Identifier }, FileUpload),
  call("ComplianceEvidencePack", { ...programmeId, eventId: Identifier }, FileUpload),
).middleware(StaffSession) {}
export class CompliancePortalRpcs extends RpcGroup.make(
  call("CompliancePortal", token, PortalInfo),
  call("CompliancePortalFile", token, FileUpload),
  call(
    "ComplianceConfirmDownload",
    { ...token, checksum: S.String.check(S.isPattern(/^[0-9a-f]{64}$/)) },
    S.Boolean,
  ),
  call("CompliancePortalSubmit", { ...token, action: PortalAction }, S.Boolean),
) {}
