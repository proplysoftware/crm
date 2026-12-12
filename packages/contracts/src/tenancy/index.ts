import { Schema as S } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Forbidden, StaffSession } from "../appraisal"
import { Amount, LIMITS, RightToRentMethod } from "../lettings"
import {
  Award,
  Checkout,
  DateOnly,
  Deduction,
  Evidence,
  Handover,
  Id,
  LifecycleData,
  Notice,
  Possession,
  Renewal,
  ResidentReview,
  Response,
  Swap,
} from "./models"
export * from "./models"

const opt = S.NullOr
export const Command = S.Union([
  S.TaggedStruct("setup", Handover.fields),
  S.TaggedStruct("renew", Renewal.fields),
  S.TaggedStruct("commitRenewal", { signedAgreement: Evidence }),
  S.TaggedStruct("cancelRenewal", { reason: Evidence }),
  S.TaggedStruct("rollPeriodic", {}),
  S.TaggedStruct("sharerSwap", { ...Swap.fields, contactProof: Evidence }),
  S.TaggedStruct("completeSwap", {
    dateOfBirth: DateOnly,
    method: RightToRentMethod,
    checkedOn: DateOnly,
    rightToRent: Evidence,
    referencing: opt(Evidence),
    annualIncomePence: opt(Amount),
    keyTransfers: S.Array(S.Struct({ keySetId: Id, proof: Evidence })).check(S.isMaxLength(100)),
    deed: Id,
    depositTransfer: opt(Evidence),
    expiresOn: opt(DateOnly),
  }),
  S.TaggedStruct("cancelSwap", { reason: Evidence }),
  S.TaggedStruct("servePI", {
    certificate: Evidence,
    roster: Evidence,
    recipients: S.Array(Id).check(S.isMaxLength(LIMITS.maxRoster + 1)),
  }),
  S.TaggedStruct("notice", Notice.fields),
  S.TaggedStruct("withdrawNotice", { mutualConsent: Evidence }),
  S.TaggedStruct("moveOut", {
    on: DateOnly,
    inspection: S.Boolean,
    remarketAuthority: opt(Evidence),
    availableFrom: opt(DateOnly),
    agreement: opt(Evidence),
  }),
  S.TaggedStruct("holdover", {}),
  S.TaggedStruct("possession", Possession.fields),
  S.TaggedStruct("recordDeath", { evidence: Evidence }),
  S.TaggedStruct("checkout", Checkout.fields),
  S.TaggedStruct("propose", {
    lines: S.Array(Deduction).check(S.isMaxLength(100)),
    authority: Evidence,
  }),
  S.TaggedStruct("reviewLink", {}),
  S.TaggedStruct("recordResponse", { ...Response.fields, proof: Evidence }),
  S.TaggedStruct("disputeFiled", { caseReference: Evidence }),
  S.TaggedStruct("adjudicate", {
    awards: S.Array(Award).check(S.isMaxLength(100)),
    document: Evidence,
  }),
  S.TaggedStruct("release", { reference: Evidence }),
  S.TaggedStruct("terminate", {}),
])
export type Command = typeof Command.Type
export const LifecycleView = S.Struct({
  ...LifecycleData.fields,
  actions: S.Array(S.Union(Command.members.map((c) => c.fields["_tag"]))),
})
export type LifecycleView = typeof LifecycleView.Type
export type Action<T extends Command["_tag"]> = Extract<Command, { _tag: T }>
export const Key = S.NonEmptyString.check(S.isPattern(/^[a-zA-Z0-9_-]{8,128}$/))
export const Request = S.Struct({
  tenancyId: Id,
  version: S.Int,
  idempotencyKey: Key,
  command: Command,
})
export type Request = typeof Request.Type
export const Receipt = S.Struct({ version: S.Int, topic: S.String, reviewUrl: opt(S.String) })
export type Receipt = typeof Receipt.Type
export class LifecycleError extends S.TaggedError<LifecycleError>()("LifecycleError", {
  code: S.Literals([
    "NOT_FOUND",
    "UNAVAILABLE",
    "STALE_VERSION",
    "IDEMPOTENCY_CONFLICT",
    "INVALID_TRANSITION",
    "INVALID_EVIDENCE",
    "LEAD_TENANT_REASSIGNMENT_REQUIRED",
    "HMO_OCCUPANCY_LIMIT_EXCEEDED",
    "REPLACEMENT_TENANCY_EXISTS",
    "INVALID_NOTICE",
    "BALANCE_OUTSTANDING",
    "LINK_INACTIVE",
    "ACCOUNTING_FAILED",
    "INVALID_INPUT",
  ]),
  message: S.String,
}) {}
const error = S.Union([Forbidden, LifecycleError])
export const PackKind = S.Literals(["utilities", "deposit_evidence", "prescribed_information"])
export type PackKind = typeof PackKind.Type
export const Pack = S.Struct({ pdf: S.NonEmptyString, manifest: S.NonEmptyString })
export const LifecycleRpcs = RpcGroup.make(
  Rpc.make("TenancyPack", {
    payload: { tenancyId: Id, version: S.Int, kind: PackKind },
    success: Pack,
    error,
  }),
  Rpc.make("TenancyLifecycle", { payload: { tenancyId: Id }, success: LifecycleView, error }),
  Rpc.make("TenancyAction", { payload: Request.fields, success: Receipt, error }),
).middleware(StaffSession)

const token = S.String.check(S.isPattern(/^tok_[a-z2-7]{52}$/))
export const ReviewRequest = S.Struct({ token, idempotencyKey: Key, response: Response })
export type ReviewRequest = typeof ReviewRequest.Type
export const DepositRpcs = RpcGroup.make(
  Rpc.make("DepositReview", { payload: { token }, success: ResidentReview, error: LifecycleError }),
  Rpc.make("DepositRespond", {
    payload: ReviewRequest.fields,
    success: S.Struct({ accepted: S.Boolean }),
    error: LifecycleError,
  }),
)
export const TenancyRpcs = LifecycleRpcs.merge(DepositRpcs)
export const tenancyRpcPath = "/rpc/tenancy"
