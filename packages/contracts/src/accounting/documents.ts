import { Schema } from "effect"
import { Name, Notes, limits, Request } from "./money"

export const Email = Name.check(Schema.isPattern(/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/))
export const DocumentCategory = Schema.Literals([
  "general",
  "sales_instruction_agreement",
  "lettings_instruction_agreement",
  "tenancy_agreement_ast",
  "guarantor_deed",
  "tenancy_renewal_addendum",
  "tenancy_assignment_deed",
  "landlord_works_authority",
  "decant_agreement",
  "mutual_surrender",
  "complaint_evidence",
])
export const WorkKind = Schema.Union([DocumentCategory, Schema.Literal("agency_remedial_work")])
export type WorkKind = typeof WorkKind.Type
export const AccountingWork = Schema.Struct({
  id: Name,
  branchId: Name,
  organisationId: Name,
  kind: WorkKind,
  linkedEntityId: Name,
  sourceId: Name,
  detail: Schema.NullOr(Schema.String),
})
export type AccountingWork = typeof AccountingWork.Type
export const WorkStatus = Schema.NullOr(Schema.Struct({ resultId: Schema.NullOr(Name) }))
export const SignRole = Schema.Literals([
  "tenant",
  "guarantor",
  "landlord",
  "vendor",
  "buyer",
  "agency",
])
export const Routing = Schema.Literals(["parallel", "sequential"])
export const Recipient = Schema.Struct({
  name: Name,
  email: Email,
  role: SignRole,
  signOrder: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: limits.signers })),
})
export type Recipient = typeof Recipient.Type
export const EnvelopeDraft = Schema.Struct({
  title: Name,
  category: DocumentCategory,
  linkedEntityId: Name,
  routingMode: Routing,
  pdf: Schema.NonEmptyString.check(Schema.isMaxLength(limits.pdf)),
  signers: Schema.Array(Recipient).check(Schema.isMinLength(1), Schema.isMaxLength(limits.signers)),
})
export type EnvelopeDraft = typeof EnvelopeDraft.Type
export const EnvelopeCommand = Schema.Union([
  Schema.Struct({ ...Request, action: Schema.Literal("create"), draft: EnvelopeDraft }),
  Schema.Struct({ ...Request, action: Schema.Literal("send"), envelopeId: Name }),
  Schema.Struct({ ...Request, action: Schema.Literal("remind"), envelopeId: Name }),
  Schema.Struct({ ...Request, action: Schema.Literal("void"), envelopeId: Name, reason: Notes }),
])
export type EnvelopeCommand = typeof EnvelopeCommand.Type
export const SignatureConsent =
  "I have read this document and agree to sign it electronically using my typed name."
export const SigningDecision = Schema.Union([
  Schema.Struct({
    action: Schema.Literal("sign"),
    signature: Name,
    consent: Schema.Literal(true),
    documentHash: Name,
  }),
  Schema.Struct({ action: Schema.Literal("decline"), reason: Notes }),
])
export type SigningDecision = typeof SigningDecision.Type
export const SignedFile = Schema.Struct({ title: Name, pdf: Schema.String, sha256: Name })
export type SignedFile = typeof SignedFile.Type
export const SigningPage = Schema.Struct({
  ...SignedFile.fields,
  name: Name,
  role: Name,
  expiresAt: Name,
})
export type SigningPage = typeof SigningPage.Type
export const EnvelopeList = Schema.Struct({
  enabled: Schema.Boolean,
  emailEnabled: Schema.Boolean,
  envelopes: Schema.Array(
    Schema.Struct({
      id: Name,
      title: Name,
      category: DocumentCategory,
      linkedEntityId: Name,
      status: Schema.Literals([
        "created",
        "in_progress",
        "completed",
        "declined",
        "expired",
        "voided",
      ]),
      ready: Schema.Boolean,
      work: WorkStatus,
      reason: Schema.NullOr(Schema.String),
      failure: Schema.NullOr(Schema.String),
      routingMode: Routing,
      createdAt: Name,
      expiresAt: Schema.NullOr(Name),
      signers: Schema.Array(Schema.Struct({ ...Recipient.fields, status: Name })),
    }),
  ),
})
export type EnvelopeList = typeof EnvelopeList.Type
export const FileKind = Schema.Literals(["source", "signed", "certificate"])
export type FileKind = typeof FileKind.Type
export const PublicPath = Schema.Struct({
  token: Schema.String.check(Schema.isPattern(/^tok_[a-z2-7]{52}$/)),
})
