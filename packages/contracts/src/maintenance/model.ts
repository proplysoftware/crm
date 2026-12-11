import { Schema as S } from "effect"

export const REPAIR_LIMITS = {
  attachmentBytes: 5 * 1024 * 1024,
  lines: 50,
  tenderSize: 12,
  maximumPence: 1_000_000_000_000,
  percent: 100,
  scale: 10_000,
} as const
export const id = S.NonEmptyString.check(S.isMaxLength(180), S.isPattern(/^[a-zA-Z0-9_:.-]+$/))
export const text = S.NonEmptyString.check(S.isPattern(/\S/), S.isMaxLength(4000))
export const label = S.NonEmptyString.check(S.isPattern(/\S/), S.isMaxLength(200))
export const money = S.Int.check(S.isBetween({ minimum: 0, maximum: REPAIR_LIMITS.maximumPence }))
export const positive = money.check(S.isGreaterThan(0))
export const basis = S.Int.check(S.isBetween({ minimum: 0, maximum: REPAIR_LIMITS.scale }))
export const date = S.String.check(
  S.isPattern(/^\d{4}-\d\d-\d\d$/),
  S.makeFilter(
    (v) => Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v,
  ),
)
export const instant = S.String.check(
  S.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/),
  S.makeFilter(
    (v) =>
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString() === (v.includes(".") ? v : v.replace("Z", ".000Z")),
  ),
)
const n = S.NullOr
export const Priority = S.Literals([
  "emergency",
  "urgent",
  "routine_high",
  "routine_normal",
  "routine_low",
])
export const Hazard = S.Literals([
  "none",
  "damp_and_mould",
  "gas_leak",
  "electrical_hazard",
  "no_heating_hot_water",
  "structural_security",
])
export const Trade = S.Literals(["general", "plumbing", "gas", "electrical", "solid_fuel", "fgas"])
export const Credential = S.Literals([
  "pli",
  "employers_liability",
  "gas_safe",
  "niceic",
  "napit",
  "hetas",
  "fgas",
  "safecontractor",
])
export const Audience = S.Literals([
  "internal",
  "tenant_visible",
  "landlord_visible",
  "contractor_visible",
])
export const GrantKind = S.Literals([
  "report",
  "track",
  "confirm-limits",
  "notice",
  "approve",
  "quote",
  "jobs",
])
export const Access = S.Literals(["tenant", "keys", "notice", "emergency", "lockbox", "concierge"])
export const Fault = S.Literals([
  "plumbing",
  "heating",
  "damp",
  "gas",
  "electrical",
  "security",
  "condensation",
  "other",
])
export const Details = { title: label, description: text, priority: Priority, hazard: Hazard }
export const Instruction = S.Struct({ contractorId: id, trade: Trade, authorisedLimitPence: money })
export const viewingLocksmith = {
  source: "viewing",
  priority: "emergency",
  hazard: "structural_security",
  blockId: null,
  title: "Replace locks after lost viewing keys",
  description: "Arrange an emergency locksmith to replace the affected locks.",
} as const
export const MaintenanceIntake = S.Struct({
  branchId: id,
  source: S.Literals(["compliance", "decant", "inspection", "viewing"]),
  sourceId: id,
  propertyId: n(id),
  blockId: n(id),
  ...Details,
  instruction: S.optionalKey(Instruction),
}).check(
  S.makeFilter((i) => (i.propertyId === null) !== (i.blockId === null)),
  S.makeFilter((i) =>
    i.source === "viewing"
      ? /^lost-key:[^:]+$/.test(i.sourceId) &&
        i.blockId === null &&
        i.instruction === undefined &&
        i.title === viewingLocksmith.title &&
        i.description === viewingLocksmith.description &&
        i.priority === viewingLocksmith.priority &&
        i.hazard === viewingLocksmith.hazard
      : !i.sourceId.startsWith("lost-key:"),
  ),
)
export type MaintenanceIntake = typeof MaintenanceIntake.Type

export const TargetTerms = S.Struct({
  tenancyId: n(id),
  occupiers: S.Array(id),
  landlordId: n(id),
  service: S.Literals([
    "fully_managed",
    "rent_collection",
    "let_only",
    "void",
    "block",
    "unverified",
  ]),
  addendum: S.Boolean,
  emergencyAuthority: S.Boolean,
  agencyWal: n(money),
  landlordWal: n(money),
  blockWal: n(money),
  minPliPence: positive,
  accredited: S.Boolean,
  markupBps: basis,
  requiresQuote: S.Boolean,
  keySets: S.Array(id),
  assetSupplier: n(id),
  propertySupplier: n(id),
  blockSupplier: n(id),
  landlordSupplier: n(id),
  asset: n(label),
  warranty: n(S.Struct({ contractorId: id, expires: date })),
  evidence: label,
})
export type TargetTerms = typeof TargetTerms.Type
export const Target = S.Struct({
  id,
  version: S.Int,
  propertyId: n(id),
  blockId: n(id),
  label,
  terms: TargetTerms,
})
export type Target = typeof Target.Type
export const Contact = S.Struct({ id, name: label })
export const Certificate = S.Struct({
  kind: Credential,
  reference: label,
  expiryDate: date,
  verified: S.Boolean,
  coverPence: money,
})
export const SupplierData = S.Struct({
  name: label,
  email: n(label),
  active: S.Boolean,
  billingVerified: S.Boolean,
  hasEmployees: S.Boolean,
  trades: S.Array(Trade),
  certificates: S.Array(Certificate),
})
export const Supplier = S.Struct({ id, version: S.Int, ...SupplierData.fields })
export type Supplier = typeof Supplier.Type
export const Upload = S.Struct({
  name: label,
  mediaType: S.Literals(["application/pdf", "image/jpeg", "image/png"]),
  content: S.NonEmptyString.check(S.isMaxLength(Math.ceil(REPAIR_LIMITS.attachmentBytes / 3) * 4)),
})
export type Upload = typeof Upload.Type
export const DocumentRef = S.Struct({ id, name: label, mediaType: Upload.fields.mediaType })
export type DocumentRef = typeof DocumentRef.Type
export const Draft = S.Struct({
  fault: Fault,
  description: text,
  vulnerable: S.Boolean,
  allowKeys: S.Boolean,
  accessNotes: n(text),
  emergency: S.Boolean,
})
export type Draft = typeof Draft.Type
export const Line = S.Struct({
  kind: S.Literals(["labour", "materials", "other"]),
  description: label,
  netPence: positive,
  vat: S.Literals([0, 5, 20]),
})
export const Lines = S.Array(Line).check(S.isMinLength(1), S.isMaxLength(REPAIR_LIMITS.lines))
export const Allocation = S.Struct({
  kind: S.Literals(["landlord", "tenant_recharge", "split", "agency", "block_cost_code"]),
  tenantBps: basis,
  costCodeId: n(id),
  evidence: n(text),
})
export type Allocation = typeof Allocation.Type
export const Breakdown = S.Struct({
  netPence: money,
  vatPence: money,
  landlordPence: money,
  agencyPence: money,
  tenantPence: money,
  blockPence: money,
  markupNetPence: money,
  markupVatPence: money,
})
export type Breakdown = typeof Breakdown.Type
export const Quote = S.Struct({
  id,
  tenderId: id,
  contractorId: id,
  trade: Trade,
  deadline: instant,
  allocation: Allocation,
  lines: S.Array(Line),
  amounts: n(Breakdown),
  status: S.Literals([
    "requested",
    "submitted",
    "awaiting_approval",
    "approved",
    "declined",
    "withdrawn",
  ]),
  decidedAt: n(instant),
  decidedBy: n(id),
})
export type Quote = typeof Quote.Type
export const Visit = S.Struct({
  id,
  startsAt: instant,
  endsAt: instant,
  access: Access,
  keySetId: n(id),
  custody: n(S.Literals(["out", "returned", "lost"])),
  status: S.Literals(["proposed", "scheduled", "attended", "no_access", "completed", "cancelled"]),
  reason: n(text),
  confirmedAt: n(instant),
  noticeAt: n(instant),
  noticeProof: S.optionalKey(DocumentRef),
  arrivedAt: n(instant),
  proof: n(DocumentRef),
})
export type Visit = typeof Visit.Type
export const Invoice = S.Struct({
  number: label,
  document: DocumentRef,
  amounts: Breakdown,
  postingId: n(id),
  tenantInvoiceId: n(id),
  dispute: n(S.Literals(["disputed", "upheld", "reduced", "waived"])),
  creditPence: money,
  pendingAction: n(id),
})
export const WorkOrder = S.Struct({
  id,
  reference: id,
  contractorId: id,
  trade: Trade,
  quoteId: n(id),
  authorisedLimitPence: money,
  committedPence: money,
  allocation: Allocation,
  warranty: S.Boolean,
  dependsOn: n(id),
  estimatedCompletion: n(instant),
  status: S.Literals([
    "instructed",
    "proposed",
    "scheduled",
    "attended",
    "no_access",
    "handed_back",
    "superseded_by_quote",
    "awaiting_sign_off",
    "agency_review",
    "on_hold",
    "confirmed",
    "invoice_submitted",
    "posting_pending",
    "invoiced",
  ]),
  visits: S.Array(Visit),
  completedAt: n(instant),
  completionNotes: n(text),
  completionFile: n(DocumentRef),
  signOffDueAt: n(instant),
  signedAt: n(instant),
  rating: n(S.Int),
  invoice: n(Invoice),
  reversed: S.optionalKey(
    S.Array(S.Struct({ invoice: Invoice, at: instant, reason: text, receiptId: id })),
  ),
})
export type WorkOrder = typeof WorkOrder.Type
export const Message = S.Struct({
  at: instant,
  audience: Audience,
  contractorId: n(id),
  body: text,
})
export type Message = typeof Message.Type
export const IssueStatus = S.Literals([
  "reported",
  "landlord_to_fix",
  "quotes_requested",
  "quotes_submitted",
  "awaiting_approval",
  "works_ordered",
  "awaiting_sign_off",
  "agency_review",
  "ready_to_invoice",
  "invoiced",
  "escalated",
  "closed",
])
export const Issue = S.Struct({
  id,
  version: S.Int,
  reference: id,
  branchId: id,
  target: Target,
  source: id,
  sourceId: id,
  parentIssueId: n(id),
  reportedBy: n(id),
  ...Details,
  createdAt: instant,
  investigationDueAt: instant,
  remediationDueAt: instant,
  findingsDueAt: n(instant),
  inspectedAt: n(instant),
  findingsAt: n(instant),
  remediation: n(DocumentRef),
  escalated: S.Boolean,
  reminded: S.Boolean,
  allowKeys: S.Boolean,
  accessNotes: n(text),
  authority: S.Literals([
    "unverified",
    "agency_managed",
    "landlord_self_managed",
    "one_off_authorised",
  ]),
  overrideWal: n(money),
  signedAuthorities: S.optionalKey(
    S.Array(
      S.Struct({
        requestId: id,
        envelopeId: id,
        quoteId: n(id),
        wal: money,
        approvedBy: id,
        at: instant,
        requestHash: id,
      }),
    ),
  ),
  warrantyDeclined: S.Boolean,
  closedReason: n(text),
  mergedInto: n(id),
  files: S.Array(DocumentRef),
  reportFiles: S.Array(DocumentRef),
  landlordNotices: S.optionalKey(S.Array(DocumentRef)),
  quotes: S.Array(Quote),
  orders: S.Array(WorkOrder),
  messages: S.Array(Message),
})
export type Issue = typeof Issue.Type
export class RepairError extends S.TaggedError<RepairError>()("RepairError", {
  code: S.Literals([
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "PRECONDITION",
    "INVALID",
    "CONTRACTOR_COMPLIANCE_BLOCKED",
    "STATUTORY_HAZARD_CLOSE_BLOCKED",
    "UNAVAILABLE",
  ]),
  message: S.String,
}) {}
