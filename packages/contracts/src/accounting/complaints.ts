import { Schema } from "effect"
import { Amount, Day, Name, Notes, Positive, Request } from "./money"
import { WorkStatus } from "./documents"
export const Region = Schema.Literals(["england_wales", "scotland", "northern_ireland"])
export type Region = typeof Region.Type
export const ComplaintCategory = Schema.Literals([
  "sales",
  "lettings",
  "maintenance",
  "client_accounting",
  "staff_conduct",
  "compliance",
  "data_protection",
])
export const ComplaintStage = Schema.Literals([
  "logged",
  "acknowledged",
  "investigating",
  "stage_1_issued",
  "escalated_stage_2",
  "final_viewpoint",
  "ombudsman_referred",
  "resolved",
  "adjudicated_closed",
])
export const Scheme = Schema.Literals(["tpo", "prs"])
export const Outcome = Schema.Literals(["not_upheld", "partially_upheld", "upheld", "settled"])
export const Channel = Schema.Literals(["phone", "email", "letter", "in_person", "portal"])
export const Policy = Schema.Struct({
  region: Region,
  stageFromReceipt: Schema.Boolean,
  managerLimitPence: Amount,
})
const caseFields = { ...Request, complaintId: Name }
const received = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
  Schema.makeFilter((s) => Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s),
)
const intake = {
  contact: Name,
  category: ComplaintCategory,
  summary: Notes,
  channel: Channel,
  receivedAt: received,
  linkedEntityId: Schema.NullOr(Name),
  parentComplaintId: Schema.NullOr(Name),
}
const evidence = { evidence: Name }
export const ComplaintCommand = Schema.Union([
  Schema.Struct({ ...Request, action: Schema.Literal("policy"), ...Policy.fields }),
  Schema.Struct({ ...Request, action: Schema.Literal("log"), ...intake }),
  Schema.Struct({
    ...caseFields,
    action: Schema.Literal("acknowledge"),
    ...evidence,
    investigatorUserId: Name,
  }),
  Schema.Struct({ ...caseFields, action: Schema.Literal("investigate"), detail: Notes }),
  Schema.Struct({
    ...caseFields,
    action: Schema.Literal("stage_1"),
    rootCause: Name,
    findings: Notes,
    ...evidence,
  }),
  Schema.Struct({
    ...caseFields,
    action: Schema.Literal("escalate"),
    reviewerUserId: Name,
    reason: Notes,
  }),
  Schema.Struct({
    ...caseFields,
    action: Schema.Literal("final"),
    ...evidence,
    scheme: Scheme,
    referralNoticeIncluded: Schema.Literal(true),
  }),
  Schema.Struct({ ...caseFields, action: Schema.Literal("refer"), scheme: Scheme, caseId: Name }),
  Schema.Struct({ ...caseFields, action: Schema.Literal("resolve"), detail: Notes }),
  Schema.Struct({
    ...caseFields,
    action: Schema.Literal("adjudicate"),
    outcome: Outcome,
    directions: Notes,
    amountPence: Amount,
    ...evidence,
  }),
  Schema.Struct({
    ...caseFields,
    action: Schema.Literal("goodwill_payment"),
    amountPence: Positive,
    ...evidence,
  }),
  Schema.Struct({
    ...caseFields,
    action: Schema.Literal("fee_waiver"),
    invoiceId: Name,
    amountPence: Positive,
    reason: Notes,
  }),
  Schema.Struct({ ...caseFields, action: Schema.Literal("apology"), ...evidence }),
  Schema.Struct({ ...caseFields, action: Schema.Literal("remedial_work"), detail: Notes }),
])
export type ComplaintCommand = typeof ComplaintCommand.Type
export const CaseFile = Schema.Struct({
  ...intake,
  id: Name,
  reference: Name,
  status: ComplaintStage,
  ackDue: Day,
  stageDue: Day,
  finalDue: Day,
  referralDue: Schema.NullOr(Day),
  investigatorUserId: Schema.NullOr(Name),
  reviewerUserId: Schema.NullOr(Name),
  scheme: Schema.NullOr(Scheme),
  caseId: Schema.NullOr(Name),
  events: Schema.Array(
    Schema.Struct({
      id: Name,
      action: Name,
      detail: Schema.String,
      amountPence: Amount,
      createdAt: Name,
      actorId: Schema.NullOr(Name),
      work: WorkStatus,
    }),
  ),
})
export type CaseFile = typeof CaseFile.Type
export const CasesView = Schema.Struct({
  today: Day,
  policy: Policy,
  cases: Schema.Array(CaseFile),
})
export type CasesView = typeof CasesView.Type
export const Abatement = Schema.Struct({
  ...Request,
  tenancyId: Name,
  invoiceId: Name,
  amountPence: Positive,
  reason: Notes,
})
