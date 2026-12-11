import { Schema as S } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { StaffSession, SignedInSession, Forbidden, NotFound } from "../appraisal"
import {
  Key,
  Text,
  Day,
  CaseDetail,
  CaseSummary,
  Rate,
  Hold,
  Benefit,
  PlanTerms,
  Notice,
  Proceedings,
  Recovery,
  Policy,
  Positive,
  ResidentAccount,
} from "./models"
export * from "./models"

export class ArrearsError extends S.TaggedError<ArrearsError>()("ArrearsError", {
  code: S.Literals([
    "INVALID_TRANSITION",
    "INVALID_INPUT",
    "IDEMPOTENCY_CONFLICT",
    "VERSION_CONFLICT",
    "BANK_GATE",
    "HOLD",
    "TFA_PROHIBITED_LATE_FEE",
    "GROUND_8_BLOCKED_UC_PROTECTION",
    "SOURCE_UNAVAILABLE",
    "LEDGER_UNAVAILABLE",
    "MISSING_RATE",
    "NOT_ELIGIBLE",
    "DELIVERY_REQUIRED",
  ]),
  message: S.String,
}) {}
export const ArrearsFailure = S.Union([ArrearsError, Forbidden, NotFound])
export const Action = S.Union([
  S.Struct({ kind: S.Literal("configure"), policy: Policy }),
  S.Struct({ kind: S.Literal("escalate") }),
  S.Struct({ kind: S.Literal("hold"), hold: Hold, benefit: S.NullOr(Benefit) }),
  S.Struct({ kind: S.Literal("release"), reason: Hold.fields.reason, note: Text }),
  S.Struct({ kind: S.Literal("benefit"), benefit: S.NullOr(Benefit), evidence: Text }),
  S.Struct({ kind: S.Literal("plan"), plan: PlanTerms, replaceId: S.NullOr(Key) }),
  S.Struct({ kind: S.Literal("notify"), reference: Text, notifiedOn: Day }),
  S.Struct({ kind: S.Literal("claim"), reference: Text }),
  S.Struct({ kind: S.Literal("payout"), reference: Text, amountPence: Positive }),
  S.Struct({
    kind: S.Literal("reimburse"),
    cycleId: S.optionalKey(Key),
    reference: Text,
    amountPence: Positive,
  }),
  S.Struct({ kind: S.Literal("accrue") }),
  S.Struct({ kind: S.Literal("waive"), reason: Text }),
  S.Struct({ kind: S.Literal("notice"), notice: Notice }),
  S.Struct({ kind: S.Literal("possession"), proceedings: Proceedings }),
  S.Struct({ kind: S.Literals(["write_off", "transfer"]), ...Recovery.fields }),
  S.Struct({ kind: S.Literal("post"), deliveryId: Key, evidence: Text }),
  S.Struct({ kind: S.Literal("link"), partyId: Key, userId: S.NullOr(Key), evidence: Text }),
  S.Struct({ kind: S.Literal("sweep") }),
])
export type Action = typeof Action.Type
export const CaseCommand = S.Struct({
  id: Key,
  version: S.Int.check(S.isGreaterThanOrEqualTo(0)),
  idempotencyKey: Key,
  action: Action,
})
export type CaseCommand = typeof CaseCommand.Type
export const BankCheck = S.Struct({
  branchId: Key,
  bankAccountId: Key,
  evidence: Text,
  idempotencyKey: Key,
})
export type BankCheck = typeof BankCheck.Type
export const RateInput = S.Struct({ branchId: Key, rate: Rate, idempotencyKey: Key })
export type RateInput = typeof RateInput.Type
export const ListInput = S.Struct({
  branchId: S.optionalKey(Key),
  cursor: S.optionalKey(Key),
  tenancyId: S.optionalKey(Key),
})
export type ListInput = typeof ListInput.Type
export const Worklist = S.Struct({
  items: S.Array(CaseSummary),
  nextCursor: S.NullOr(Key),
  sourceReady: S.Boolean,
})
export const MutationResult = S.Struct({ id: Key, replayed: S.Boolean })
const call = <const Name extends string, Fields extends S.Struct.Fields, T extends S.Top>(
  name: Name,
  payload: Fields,
  success: T,
) => Rpc.make(name, { payload, success, error: ArrearsFailure })
export class ArrearsRpcs extends RpcGroup.make(
  call("ArrearsListCases", ListInput.fields, Worklist),
  call("ArrearsGetCase", { id: Key }, CaseDetail),
  call("ArrearsExecute", CaseCommand.fields, MutationResult),
  call("ArrearsConfirmMorningBankFeed", BankCheck.fields, MutationResult),
  call("ArrearsRecordBoeBaseRate", RateInput.fields, MutationResult),
  call("ArrearsListBoeBaseRates", { branchId: Key }, S.Array(Rate)),
).middleware(StaffSession) {}
export class ResidentRentRpcs extends RpcGroup.make(
  call("ResidentRentAccounts", {}, S.Array(ResidentAccount)),
).middleware(SignedInSession) {}
