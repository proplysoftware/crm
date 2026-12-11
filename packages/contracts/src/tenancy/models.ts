import { Inspection } from "../lettings"
import { Schema as S } from "effect"
import { LettingsServiceLevel } from "../appraisal"

import {
  Day as DateOnly,
  Amount as Pence,
  Id,
  PartyRole,
  RentInterval,
  TenancyType,
} from "../lettings"
export { DateOnly, Pence, Id }
export const Evidence = S.NonEmptyString.check(S.isPattern(/\S/), S.isMaxLength(500))
export const Count = S.Int.check(S.isGreaterThan(0))
const opt = S.NullOr
const list = <T extends S.Top>(item: T) => S.Array(item).check(S.isMaxLength(100))
export const Party = S.Struct({
  partyId: Id,
  name: Evidence,
  role: PartyRole,
  shareBps: opt(S.Int),
  movedInDate: opt(DateOnly),
  movedOutDate: opt(DateOnly),
})
export type Party = typeof Party.Type

export const Source = S.Struct({
  tenancyId: Id,
  organisationId: Id,
  branchId: Id,
  propertyId: Id,
  roomId: opt(Id),
  landlordPartyId: Id,
  leadTenantId: Id,
  listingId: opt(Id),
  instructionId: opt(Id),
  reference: Evidence,
  address: Evidence,
  uprn: opt(S.String),
  landlordName: Evidence,
  status: S.Literals(["active", "ending", "terminated"]),
  version: S.Int,
  serviceLevel: LettingsServiceLevel,
  tenancyType: TenancyType,
  jurisdiction: S.String,
  protected: S.Boolean,
  piServed: S.Boolean,
  isHmo: S.Boolean,
  moveIn: opt(Inspection),
  licenceCapacity: opt(Count),
  breakClauseDate: opt(DateOnly),
  originalTermStartDate: DateOnly,
  startDate: DateOnly,
  endDate: opt(DateOnly),
  firstRentDueDate: DateOnly,
  nextRentDueDate: opt(DateOnly),
  vacateDate: opt(DateOnly),
  ...RentInterval.fields,
  depositPence: Pence,
  depositPayerPartyId: opt(Id),
  depositHeldBy: S.Literals(["agent", "landlord"]),
  tdpScheme: opt(S.String),
  tdpReference: opt(S.String),
  parties: S.Array(Party),
})
export type Source = typeof Source.Type
export const Utility = S.Literals(["electric", "electric_night", "gas", "water"])
export const Handover = S.Struct({
  inventory: Evidence,
  keySets: list(Evidence),
  utilities: list(Utility),
  noKeysReason: opt(Evidence),
  noMetersReason: opt(Evidence),
  licenceLimit: opt(Count),
  householdLimit: opt(Count),
  breakFrom: opt(DateOnly),
  breakTo: opt(DateOnly),
  noticeDays: opt(Count),
  authority: opt(Evidence),
  protection: opt(Evidence),
  prescribedInfo: opt(Evidence),
})
export type Handover = typeof Handover.Type
export const Renewal = S.Struct({
  startDate: DateOnly,
  months: Count,
  rentPence: Pence,
  feePence: Pence,
  authority: Evidence,
})
export const Swap = S.Struct({
  outgoingId: Id,
  incomingId: Id,
  leadTenantId: Id,
  households: Count,
  consent: Evidence,
  feePence: Pence,
  reasonableCost: opt(Evidence),
  tenantRequest: opt(Evidence),
})
export const Ground = S.Literals(["1", "1A", "2", "8", "10", "11", "12", "14"])
export const Notice = S.Struct({
  kind: S.Literals([
    "section_21",
    "section_8",
    "tenant_notice",
    "break_clause",
    "mutual_surrender",
    "company_ntq",
  ]),
  servedOn: DateOnly,
  deemedOn: DateOnly,
  expiresOn: DateOnly,
  method: S.Literals(["hand", "post", "email", "other"]),
  evidence: Evidence,
  grounds: list(Ground),
  arrearsSchedule: opt(Evidence),
  excludedBenefitsPence: Pence,
  agreement: opt(Evidence),
})
export type Notice = typeof Notice.Type
export const Possession = S.Struct({
  claim: Evidence,
  issuedOn: DateOnly,
  hearing: opt(DateOnly),
  order: opt(DateOnly),
  warrant: opt(Evidence),
  eviction: opt(DateOnly),
})
export const Meter = S.Union([
  S.TaggedStruct("reading", {
    utility: Utility,
    serial: Evidence,
    supplyId: opt(Evidence),
    reading: S.String.check(S.isPattern(/^\d{1,15}(\.\d{1,6})?$/)),
    takenOn: DateOnly,
    photo: Evidence,
  }),
  S.TaggedStruct("inaccessible", { utility: Utility, reason: Evidence }),
])
export const Defect = S.Struct({
  id: Id,
  room: Evidence,
  before: Evidence,
  after: Evidence,
  photo: Evidence,
  liability: S.Literals([
    "fair_wear_and_tear",
    "tenant_damage",
    "cleaning_shortfall",
    "missing_item",
    "landlord_maintenance",
  ]),
  ageMonths: S.Int.check(S.isGreaterThanOrEqualTo(0)),
  lifeMonths: Count,
  costPence: Pence,
  repair: S.Boolean,
})
export type Defect = typeof Defect.Type
export const Checkout = S.Struct({
  occupationAuthority: S.optional(opt(Evidence)),
  vacatedAt: DateOnly,
  possession: S.Literals(["surrender", "bailiff", "executor", "public_trustee", "abandonment"]),
  proof: Evidence,
  inspection: opt(Evidence),
  waiver: opt(Evidence),
  forwardingAddress: Evidence,
  meters: list(Meter),
  keys: list(S.Struct({ id: Evidence, status: S.Literals(["returned", "lost"]) })),
  defects: list(Defect),
  abandonment: opt(
    S.Struct({
      utilityCheck: Evidence,
      contactLog: Evidence,
      warning: Evidence,
      legalSignOff: Evidence,
    }),
  ),
})
export type Checkout = typeof Checkout.Type
export const Deduction = S.Struct({
  id: Id,
  kind: S.Literals([
    "arrears",
    "cleaning",
    "dilapidations",
    "missing_keys",
    "gardening",
    "utility_recharge",
    "other",
  ]),
  description: Evidence,
  amountPence: Pence.check(S.makeFilter((n) => n > 0n)),
  evidence: Evidence,
  invoiceId: opt(Id),
  defectId: opt(Id),
})
export type Deduction = typeof Deduction.Type
export const Response = S.Struct({ disputed: list(Id), reason: opt(Evidence) })
export type Response = typeof Response.Type
export const Award = S.Struct({ lineId: Id, amountPence: Pence })
export const Settlement = S.Struct({
  stage: S.Literals(["proposed", "agreed", "disputed", "adjudicated", "released"]),
  lines: list(Deduction),
  agreedAt: opt(S.String),
  dueOn: opt(DateOnly),
  response: opt(Response),
  caseReference: opt(Evidence),
  awardDocument: opt(Evidence),
  awards: list(Award),
  reservedPence: Pence,
  paidPence: Pence,
  receipts: S.Array(Id),
  releasedAt: opt(S.String),
  alert: opt(S.Literals(["warning", "urgent", "breach"])),
})
export type Settlement = typeof Settlement.Type
export const Stage = S.Literals([
  "active",
  "expiring",
  "renewing",
  "sharer_swap_in_progress",
  "notice_served",
  "ending",
  "holdover_possession",
  "check_out_completed",
  "deposit_settlement",
  "terminated",
])
export type Stage = typeof Stage.Type
export const UtilityHandover = S.Struct({
  address: Evidence,
  uprn: opt(S.String),
  vacatedAt: DateOnly,
  forwardingAddress: Evidence,
  tenants: S.Array(Evidence),
  landlord: Evidence,
  branch: S.String,
  email: opt(S.String),
  phone: opt(S.String),
  liability: S.Literals(["landlord", "incoming_tenant"]),
  replacementStarts: opt(DateOnly),
  meters: list(Meter),
})
export type UtilityHandover = typeof UtilityHandover.Type
export const PermanentDecantSurrender = S.Struct({
  branchId: Id,
  tenancyId: Id,
  decantId: Id,
  envelopeId: Id,
  vacateDate: DateOnly,
  depositSettlement: Evidence,
})
export type PermanentDecantSurrender = typeof PermanentDecantSurrender.Type
export const State = S.Struct({
  assignedUserId: S.optional(Id),
  occupation: S.optional(
    S.Struct({ from: DateOnly, through: DateOnly, amountPence: Pence, invoiceId: opt(Id) }),
  ),
  permanentDecant: S.optional(PermanentDecantSurrender),
  utilityHandover: S.optional(UtilityHandover),
  stage: Stage,
  handover: opt(Handover),
  renewal: opt(S.Struct({ ...Renewal.fields, endDate: DateOnly, signed: opt(Evidence) })),
  swap: opt(Swap),
  piDue: opt(DateOnly),
  piTenantIds: S.optional(list(Id)),
  notice: opt(Notice),
  possession: opt(Possession),
  deceased: opt(Evidence),
  moveOut: opt(
    S.Struct({
      on: DateOnly,
      inspection: S.Boolean,
      inspectionId: S.optional(opt(Id)),
      remarket: S.Boolean,
      availableFrom: opt(DateOnly),
      finalPeriodStart: DateOnly,
      finalRentPence: Pence,
    }),
  ),
  checkout: opt(Checkout),
  settlement: opt(Settlement),
  expiryAlert: opt(S.Int),
  voidDue: opt(DateOnly),
  rentSyncDue: S.Boolean,
  maintenanceDue: S.Boolean,
  legalFollowUp: S.Boolean,
})
export type State = typeof State.Type

export const Balances = S.Struct({
  tenantPence: S.BigIntFromString,
  landlordPence: S.BigIntFromString,
  depositPence: S.BigIntFromString,
  suspensePence: S.BigIntFromString,
  unstatedPence: S.BigIntFromString,
  floatPence: S.BigIntFromString,
  draftStatements: S.Int,
  pendingRecharges: S.Int,
})
export type Balances = typeof Balances.Type
export const ResidentReview = S.Struct({
  reference: Evidence,
  depositPence: Pence,
  lines: list(
    S.Struct({ id: Id, kind: Deduction.fields.kind, description: Evidence, amountPence: Pence }),
  ),
  refundPence: Pence,
})
export const LifecycleData = S.Struct({
  piRecipients: S.Array(S.Struct({ partyId: Id, name: Evidence })),
  agreements: S.Array(S.Struct({ id: Id, category: S.String, title: S.String })),
  nextTermStart: opt(DateOnly),
  unpaidRent: S.Array(
    S.Struct({ id: Id, invoiceNumber: S.String, dueDate: DateOnly, balancePence: Pence }),
  ),
  claims: S.Array(S.Struct({ id: Id, amountPence: Pence })),
  source: Source,
  keys: S.Array(S.Struct({ keySetId: Id, tag: S.String, holderPartyId: Id })),
  state: State,
  today: DateOnly,
  depositCapPence: opt(Pence),
  canManage: S.Boolean,
  canPost: S.Boolean,
  canEdit: S.Boolean,
  history: S.Array(
    S.Struct({ version: S.Int, actor: S.String, at: S.String, topic: S.String, detail: S.String }),
  ),
  release: opt(S.Struct({ refundPence: Pence, deductionsPence: Pence, reservePence: Pence })),
  balances: opt(Balances),
  balanceError: opt(S.String),
})
