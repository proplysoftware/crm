import { Effect, Schema } from "effect"

import {
  ApprovalRule,
  ComparableEvidence,
  type DeliveryChannel,
  Forbidden,
  type LegKind,
  type LettingsLeg,
  NotFound,
  type OwnerResponse,
  PreconditionFailed,
  PublicReport,
  ReportLegContent,
  type ReportMode,
  type SalesLeg,
  SellVsLet,
  type StaffActor,
  TokenInactive,
  type Valuation,
  ValuationReportVersion,
} from "@proply/contracts/appraisal"
import * as P from "@proply/contracts/appraisal"
import {
  and,
  Database,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  reportViewEvents,
  sql,
  tasks as tasksTable,
  valuationLegs,
  valuationReportVersions,
  valuations,
} from "@proply/db"

import { Audit } from "../../platform/audit"
import { Ids } from "../../platform/ids"
import { hasPermission, hasRole } from "../../platform/policy"
import { decodeStored, encodeStored } from "../../platform/stored"
import { Tasks } from "../../platform/tasks"
import { now, toIso, toIsoOrNull } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { COMPARABLES, JOBS, PROPOSAL, STATUTORY } from "../config"
import {
  addMs,
  approvalRequired,
  beforeYouCanLet,
  checkLegAction,
  deriveOverallOutcome,
  followUpDueDates,
  isHotViewing,
  londonDate,
  missingForPublish,
  proposalRiskCodes,
  sellVsLet,
  staleValuation,
  unopenedAlertDue,
} from "../domain"
import { preconditionFailed } from "../domain/failures"
import { emitEvent, lettingsReadinessFor } from "./instruction-state"
import { proposalUrl, publicLinks, queueMessages } from "./messages"
import {
  findValuationRow,
  loadValuation,
  loadValuationForOrganisation,
  lockValuationRow,
  requireValuationRow,
  type ValuationRow,
} from "./read-models"

type ReportRow = typeof valuationReportVersions.$inferSelect

const ReportContent = Schema.Struct({
  legs: Schema.Array(ReportLegContent),
  sellVsLet: Schema.NullOr(SellVsLet),
  marketingPlanCopy: P.LongText,
  attributions: Schema.Array(Schema.String),
})
type ReportContent = typeof ReportContent.Type

const LEGS_FOR_MODE: { readonly [M in ReportMode]: ReadonlyArray<LegKind> } = {
  sales: ["sales"],
  lettings: ["lettings"],
  separate: ["sales", "lettings"],
  combined: ["sales", "lettings"],
}

const EDITABLE_STATUSES: ReadonlySet<string> = new Set(["draft", "pending_approval", "approved"])
const FOLLOW_UP_KINDS = [
  "proposal_follow_up",
  "proposal_unopened",
  "proposal_hot",
  "stale_valuation",
] as const
const APPROVER_ROLES = ["manager", "admin"] as const

const RESPONSE_LABELS: { readonly [R in OwnerResponse]: string } = {
  interested: "I'd like to proceed",
  has_questions: "I have questions",
  not_now: "Not right now",
  declined: "No thanks",
}

const PROPOSAL_MESSAGE = {
  subject: "Your valuation proposal",
  body: (url: string) =>
    `Thank you for inviting us to value your property. Your written proposal is ready: ${url}`,
} as const

const unique = <A>(items: ReadonlyArray<A>): Array<A> => [...new Set(items)]

const decodeContent = (row: ReportRow) =>
  decodeStored(ReportContent, {
    table: "valuation_report_versions",
    column: "content",
    rowId: row.id,
  })(row.content).pipe(Effect.orDie)

const encodeContent = (rowId: string, content: ReportContent) =>
  encodeStored(ReportContent, {
    table: "valuation_report_versions",
    column: "content",
    rowId,
  })(content).pipe(Effect.orDie)

export const reportVersionOf = Effect.fn("Reports.versionOf")(function* (row: ReportRow) {
  const content = yield* decodeContent(row)
  return yield* decodeStored(ValuationReportVersion, {
    table: "valuation_report_versions",
    rowId: row.id,
  })({
    id: row.id,
    valuationId: row.valuationId,
    versionNumber: row.versionNumber,
    mode: row.mode,
    status: row.status,
    token: row.token,
    legs: content.legs,
    sellVsLet: content.sellVsLet,
    marketingPlanCopy: content.marketingPlanCopy,
    riskCodes: row.riskCodes,
    authorUserId: row.authorUserId,
    approverUserId: row.approverUserId,
    approvedAt: toIsoOrNull(row.approvedAt),
    returnComment: row.returnComment,
    publishedAt: toIsoOrNull(row.publishedAt),
    proposalOpenedAt: toIsoOrNull(row.proposalOpenedAt),
    lastViewedAt: toIsoOrNull(row.lastViewedAt),
    viewCount: row.viewCount,
    supersededById: row.supersededById,
    revokedReason: row.revokedReason,
    attributions: content.attributions,
    createdAt: toIso(row.createdAt),
  }).pipe(Effect.orDie)
})

const comparablesFor = Effect.fn("Reports.comparablesFor")(function* (valuationId: string) {
  const db = yield* Database
  const rows = yield* db.query.comparableEvidence
    .findMany({ where: { valuationId }, orderBy: { createdAt: "asc" } })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (row) =>
    decodeStored(ComparableEvidence, { table: "comparable_evidence", rowId: row.id })({
      id: row.id,
      legKind: row.legKind,
      marketTransactionId: row.marketTransactionId,
      kind: row.kind,
      source: row.source,
      providerName: row.providerName,
      address: row.address,
      postcode: row.postcode,
      propertyType: row.propertyType,
      bedrooms: row.bedrooms,
      floorAreaSqFt: row.floorAreaSqFt,
      amountPence: row.amountPence,
      rentFrequency: row.rentFrequency,
      transactedOn: row.transactedOn,
      distanceMetres: row.distanceMetres,
      adjustmentPence: row.adjustmentPence,
      adjustmentReason: row.adjustmentReason,
      attribution: row.attribution,
    }).pipe(Effect.orDie),
  )
})

const branchRules = Effect.fn("Reports.branchRules")(function* (branchId: string) {
  const db = yield* Database
  const branch = yield* db.query.branches.findFirst({ where: { id: branchId } }).pipe(Effect.orDie)
  if (branch === undefined) return yield* Effect.die(`Branch ${branchId} is missing`)
  const rule = yield* decodeStored(ApprovalRule, {
    table: "branches",
    column: "proposal_approval",
    rowId: branch.id,
  })(branch.proposalApproval).pipe(Effect.orDie)
  return { branch, rule }
})

const legOf = (valuation: Valuation, kind: LegKind): SalesLeg | LettingsLeg | null =>
  kind === "sales" ? valuation.salesLeg : valuation.lettingsLeg

const requireLegs = Effect.fn("Reports.requireLegs")(function* (
  valuation: Valuation,
  kinds: ReadonlyArray<LegKind>,
) {
  const legs: Array<SalesLeg | LettingsLeg> = []
  const missing: Array<string> = []
  for (const kind of kinds) {
    const leg = legOf(valuation, kind)
    if (leg === null) missing.push(`${kind}Leg`)
    else legs.push(leg)
  }
  if (missing.length > 0) {
    return yield* preconditionFailed(
      "REPORT_LEG_INCOMPLETE",
      "This valuation does not have every leg the proposal needs.",
      missing,
    )
  }
  const cancelled = legs.filter((leg) => leg.legStatus === "cancelled").map((leg) => leg.kind)
  if (cancelled.length > 0) {
    return yield* preconditionFailed(
      "INVALID_TRANSITION",
      "A cancelled leg cannot be part of a proposal.",
      cancelled,
    )
  }
  return legs
})

const buildContent = Effect.fn("Reports.buildContent")(function* (input: {
  readonly valuation: Valuation
  readonly mode: ReportMode
  readonly marketingPlanCopy: string
  readonly minimumSalesFeePercent: number | null
  readonly minimumLettingsFeePercent: number | null
}) {
  const at = yield* now
  const today = londonDate(at)
  const legs = yield* requireLegs(input.valuation, LEGS_FOR_MODE[input.mode])
  const comparables = yield* comparablesFor(input.valuation.id)
  const readiness = legs.some((leg) => leg.kind === "lettings")
    ? yield* lettingsReadinessFor(input.valuation.id)
    : null
  const legContent = legs.map((leg) => {
    const selected = comparables
      .filter((comparable) => comparable.legKind === leg.kind)
      .slice(0, COMPARABLES.maxInReport)
    const shared = {
      kind: leg.kind,
      introMessage: leg.introMessage,
      comparables: selected,
      ownerResponse: null,
      ownerResponseMessage: null,
      ownerRespondedAt: null,
    }
    return leg.kind === "sales"
      ? {
          ...shared,
          recommendedAmountPence: leg.terms.recommendedAmountPence,
          lowAmountPence: leg.terms.lowAmountPence,
          highAmountPence: leg.terms.highAmountPence,
          priceQualifier: leg.terms.priceQualifier,
          rentFrequency: null,
          salesTerms: leg.terms,
          lettingsTerms: null,
          beforeYouCanLet: [],
        }
      : {
          ...shared,
          recommendedAmountPence: leg.terms.recommendedRentPence,
          lowAmountPence: leg.terms.lowRentPence,
          highAmountPence: leg.terms.highRentPence,
          priceQualifier: null,
          rentFrequency: leg.terms.rentFrequency,
          salesTerms: null,
          lettingsTerms: leg.terms,
          beforeYouCanLet: beforeYouCanLet(readiness, today),
        }
  })
  const salesLeg = input.valuation.salesLeg
  const lettingsLeg = input.valuation.lettingsLeg
  const comparison =
    input.mode === "combined" && salesLeg !== null && lettingsLeg !== null
      ? sellVsLet(salesLeg.terms, lettingsLeg.terms, STATUTORY.vatRateBps)
      : null
  const riskCodes = unique(
    legs.flatMap((leg) =>
      proposalRiskCodes({
        leg,
        comparables,
        minimumSalesFeePercent: input.minimumSalesFeePercent,
        minimumLettingsFeePercent: input.minimumLettingsFeePercent,
        vatRateBps: STATUTORY.vatRateBps,
      }),
    ),
  )
  const content = yield* decodeStored(ReportContent, {
    table: "valuation_report_versions",
    column: "content",
    rowId: input.valuation.id,
  })({
    legs: legContent,
    sellVsLet: comparison,
    marketingPlanCopy: input.marketingPlanCopy,
    attributions: unique(
      legContent.flatMap((leg) =>
        leg.comparables.flatMap((comparable) =>
          comparable.attribution === null ? [] : [comparable.attribution],
        ),
      ),
    ),
  }).pipe(Effect.orDie)
  return { content, riskCodes }
})

const findReportRow = Effect.fn("Reports.findRow")(function* (
  organisationId: string,
  reportVersionId: string,
) {
  const db = yield* Database
  const row = yield* db.query.valuationReportVersions
    .findFirst({ where: { id: reportVersionId, organisationId } })
    .pipe(Effect.orDie)
  if (row === undefined) return yield* new NotFound({ entity: "report", id: reportVersionId })
  return row
})

const lockReportRow = Effect.fn("Reports.lockRow")(function* (
  organisationId: string,
  reportVersionId: string,
) {
  const db = yield* Database
  const [row] = yield* db
    .select()
    .from(valuationReportVersions)
    .where(
      and(
        eq(valuationReportVersions.id, reportVersionId),
        eq(valuationReportVersions.organisationId, organisationId),
      ),
    )
    .for("update")
    .pipe(Effect.orDie)
  if (row === undefined) return yield* new NotFound({ entity: "report", id: reportVersionId })
  return row
})

const lockLatestReportRow = Effect.fn("Reports.lockLatestRow")(function* (valuationId: string) {
  const db = yield* Database
  const [row] = yield* db
    .select()
    .from(valuationReportVersions)
    .where(eq(valuationReportVersions.valuationId, valuationId))
    .orderBy(desc(valuationReportVersions.versionNumber))
    .limit(1)
    .for("update")
    .pipe(Effect.orDie)
  return row
})

const requireReport = Effect.fn("Reports.require")(function* (
  actor: StaffActor,
  reportVersionId: string,
) {
  const found = yield* findReportRow(actor.organisationId, reportVersionId)
  yield* requireValuationRow(actor, found.valuationId)
  const valuationRow = yield* lockValuationRow(actor.organisationId, found.valuationId)
  const row = yield* lockReportRow(actor.organisationId, reportVersionId)
  return { row, valuationRow }
})

const missingAcrossLegs = Effect.fn("Reports.missingAcrossLegs")(function* (
  valuation: Valuation,
  kinds: ReadonlyArray<LegKind>,
) {
  const comparables = yield* comparablesFor(valuation.id)
  const legs = yield* requireLegs(valuation, kinds)
  return legs.flatMap((leg) =>
    missingForPublish(
      leg,
      comparables.filter((comparable) => comparable.legKind === leg.kind).length,
    ).map((path) => `${leg.kind}.${path}`),
  )
})

const updateReport = Effect.fn("Reports.update")(function* (
  rowId: string,
  changes: Partial<typeof valuationReportVersions.$inferInsert>,
) {
  const db = yield* Database
  const [updated] = yield* db
    .update(valuationReportVersions)
    .set(changes)
    .where(eq(valuationReportVersions.id, rowId))
    .returning()
    .pipe(Effect.orDie)
  if (updated === undefined) return yield* new NotFound({ entity: "report", id: rowId })
  return updated
})

const openApprovalTasks = Effect.fn("Reports.openApprovalTasks")(function* (row: ReportRow) {
  const db = yield* Database
  return yield* db
    .select({ id: tasksTable.id })
    .from(tasksTable)
    .where(
      and(
        eq(tasksTable.organisationId, row.organisationId),
        eq(tasksTable.status, "open"),
        sql`${tasksTable.dedupeKey} LIKE ${`report:${row.id}:approval:%`}`,
      ),
    )
    .pipe(Effect.orDie)
})

const closeApprovalTasks = Effect.fn("Reports.closeApprovalTasks")(function* (
  row: ReportRow,
  note: string,
) {
  const tasks = yield* Tasks
  const open = yield* openApprovalTasks(row)
  yield* Effect.forEach(
    open,
    (task) => Effect.orDie(tasks.complete(row.organisationId, P.TaskId.make(task.id), note)),
    { discard: true },
  )
})

export const reportSaveDraft = Effect.fn("Reports.saveDraft")(function* (
  actor: StaffActor,
  input: {
    readonly valuationId: string
    readonly mode: ReportMode
    readonly marketingPlanCopy?: string
  },
) {
  const db = yield* Database
  const ids = yield* Ids
  const audit = yield* Audit
  const transaction = yield* Transaction
  const saved = yield* transaction.run(
    Effect.gen(function* () {
      yield* lockValuationRow(actor.organisationId, input.valuationId)
      const valuation = yield* loadValuation(actor, input.valuationId)
      if (valuation.appointmentStatus === "cancelled") {
        return yield* preconditionFailed("INVALID_TRANSITION", "This valuation was cancelled.")
      }
      const { branch } = yield* branchRules(valuation.branchId)
      const template = yield* db.query.packTemplates
        .findFirst({
          where: {
            organisationId: actor.organisationId,
            brandId: valuation.brandId,
            valuationType: valuation.valuationType,
          },
        })
        .pipe(Effect.orDie)
      const { content, riskCodes } = yield* buildContent({
        valuation,
        mode: input.mode,
        marketingPlanCopy: input.marketingPlanCopy ?? template?.marketingCopy ?? "",
        minimumSalesFeePercent: branch.minimumSalesFeePercent,
        minimumLettingsFeePercent: branch.minimumLettingsFeePercent,
      })
      const latest = yield* lockLatestReportRow(valuation.id)
      if (latest !== undefined && EDITABLE_STATUSES.has(latest.status)) {
        if (latest.status === "pending_approval") {
          yield* closeApprovalTasks(latest, "Proposal edited after approval was requested.")
        }
        return yield* updateReport(latest.id, {
          mode: input.mode,
          status: "draft",
          content: yield* encodeContent(latest.id, content),
          riskCodes: [...riskCodes],
          authorUserId: actor.userId,
          approverUserId: null,
          approvedAt: null,
        })
      }
      const id = yield* ids.make("report")
      const [created] = yield* db
        .insert(valuationReportVersions)
        .values({
          id,
          organisationId: actor.organisationId,
          valuationId: valuation.id,
          versionNumber: (latest?.versionNumber ?? 0) + 1,
          mode: input.mode,
          status: "draft",
          content: yield* encodeContent(id, content),
          riskCodes: [...riskCodes],
          authorUserId: actor.userId,
        })
        .returning()
        .pipe(Effect.orDie)
      if (created === undefined) return yield* Effect.die("Report insert returned no row")
      return created
    }),
  )
  yield* audit.record({
    organisationId: actor.organisationId,
    actorUserId: actor.userId,
    entityType: "report",
    entityId: saved.id,
    action: "valuation.report.draft_saved",
  })
  return yield* reportVersionOf(saved)
})

export const reportListVersions = Effect.fn("Reports.listVersions")(function* (
  actor: StaffActor,
  valuationId: string,
) {
  const db = yield* Database
  const valuation = yield* requireValuationRow(actor, valuationId)
  const rows = yield* db.query.valuationReportVersions
    .findMany({
      where: { valuationId: valuation.id, organisationId: actor.organisationId },
      orderBy: { versionNumber: "desc" },
    })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, reportVersionOf)
})

export const reportRequestApproval = Effect.fn("Reports.requestApproval")(function* (
  actor: StaffActor,
  reportVersionId: string,
) {
  const db = yield* Database
  const tasks = yield* Tasks
  const audit = yield* Audit
  const transaction = yield* Transaction
  const updated = yield* transaction.run(
    Effect.gen(function* () {
      const { row, valuationRow } = yield* requireReport(actor, reportVersionId)
      if (row.status !== "draft") {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "Only a draft can be sent for approval.",
          [row.status],
        )
      }
      const { rule } = yield* branchRules(valuationRow.branchId)
      const riskCodes = yield* decodeRiskCodes(row)
      if (!approvalRequired(rule, riskCodes)) {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "This proposal does not need approval.",
        )
      }
      const valuation = yield* loadValuation(actor, row.valuationId)
      const content = yield* decodeContent(row)
      const missing = yield* missingAcrossLegs(
        valuation,
        content.legs.map((leg) => leg.kind),
      )
      if (missing.length > 0) {
        return yield* preconditionFailed(
          "REPORT_LEG_INCOMPLETE",
          "Complete the figures, terms and comparables first.",
          missing,
        )
      }
      const previous = yield* db
        .select({ id: tasksTable.id })
        .from(tasksTable)
        .where(sql`${tasksTable.dedupeKey} LIKE ${`report:${row.id}:approval:%`}`)
        .pipe(Effect.orDie)
      const at = yield* now
      yield* tasks.create({
        organisationId: row.organisationId,
        branchId: valuationRow.branchId,
        kind: "approval_request",
        title: `Approve proposal for ${valuationRow.reference}`,
        detail: riskCodes.length === 0 ? "Branch rule: every proposal" : riskCodes.join(", "),
        dueAt: at,
        urgent: false,
        assigneeUserId: null,
        valuationId: row.valuationId,
        instructionId: null,
        legKind: null,
        dedupeKey: `report:${row.id}:approval:${previous.length + 1}`,
      })
      const saved = yield* updateReport(row.id, { status: "pending_approval" })
      yield* emitEvent(
        row.organisationId,
        valuationRow.branchId,
        "report",
        row.id,
        "valuation.report.approval_requested",
      )
      yield* audit.record({
        organisationId: row.organisationId,
        actorUserId: actor.userId,
        entityType: "report",
        entityId: row.id,
        action: "valuation.report.approval_requested",
        detail: riskCodes.join(", "),
      })
      return saved
    }),
  )
  return yield* reportVersionOf(updated)
})

const decodeRiskCodes = (row: ReportRow) =>
  decodeStored(Schema.Array(P.ProposalRiskCode), {
    table: "valuation_report_versions",
    column: "risk_codes",
    rowId: row.id,
  })(row.riskCodes).pipe(Effect.orDie)

const requireApprover = Effect.fn("Reports.requireApprover")(function* (
  actor: StaffActor,
  row: ReportRow,
  allowSelfApproval: boolean,
) {
  if (!hasPermission(actor, "approve_proposals") && !hasRole(actor, APPROVER_ROLES)) {
    return yield* new Forbidden({ reason: "You cannot approve proposals." })
  }
  if (row.authorUserId === actor.userId && !allowSelfApproval) {
    return yield* new Forbidden({ reason: "Someone else must approve your proposal." })
  }
})

export const reportApprove = Effect.fn("Reports.approve")(function* (
  actor: StaffActor,
  reportVersionId: string,
) {
  const audit = yield* Audit
  const transaction = yield* Transaction
  const updated = yield* transaction.run(
    Effect.gen(function* () {
      const { row, valuationRow } = yield* requireReport(actor, reportVersionId)
      if (row.status !== "pending_approval") {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "This proposal is not waiting for approval.",
          [row.status],
        )
      }
      const { branch } = yield* branchRules(valuationRow.branchId)
      yield* requireApprover(actor, row, branch.allowSelfApproval)
      const at = yield* now
      const saved = yield* updateReport(row.id, {
        status: "approved",
        approverUserId: actor.userId,
        approvedAt: at,
      })
      yield* closeApprovalTasks(row, "Approved")
      yield* emitEvent(
        row.organisationId,
        valuationRow.branchId,
        "report",
        row.id,
        "valuation.report.approved",
      )
      yield* audit.record({
        organisationId: row.organisationId,
        actorUserId: actor.userId,
        entityType: "report",
        entityId: row.id,
        action: "valuation.report.approved",
      })
      return saved
    }),
  )
  return yield* reportVersionOf(updated)
})

export const reportReturn = Effect.fn("Reports.return")(function* (
  actor: StaffActor,
  input: { readonly reportVersionId: string; readonly comment: string },
) {
  const audit = yield* Audit
  const transaction = yield* Transaction
  const updated = yield* transaction.run(
    Effect.gen(function* () {
      const { row, valuationRow } = yield* requireReport(actor, input.reportVersionId)
      if (row.status !== "pending_approval") {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "This proposal is not waiting for approval.",
          [row.status],
        )
      }
      if (input.comment.trim().length === 0) {
        return yield* preconditionFailed("INVALID_TRANSITION", "Add a comment for the valuer.", [
          "comment",
        ])
      }
      const { branch } = yield* branchRules(valuationRow.branchId)
      yield* requireApprover(actor, row, branch.allowSelfApproval)
      const saved = yield* updateReport(row.id, { status: "draft", returnComment: input.comment })
      yield* closeApprovalTasks(row, input.comment)
      yield* emitEvent(
        row.organisationId,
        valuationRow.branchId,
        "report",
        row.id,
        "valuation.report.returned",
      )
      yield* audit.record({
        organisationId: row.organisationId,
        actorUserId: actor.userId,
        entityType: "report",
        entityId: row.id,
        action: "valuation.report.returned",
        detail: input.comment,
      })
      return saved
    }),
  )
  return yield* reportVersionOf(updated)
})

export const reportPublish = Effect.fn("Reports.publish")(function* (
  actor: StaffActor,
  input: { readonly reportVersionId: string; readonly channels: ReadonlyArray<DeliveryChannel> },
) {
  const db = yield* Database
  const ids = yield* Ids
  const tasks = yield* Tasks
  const audit = yield* Audit
  const transaction = yield* Transaction
  const links = yield* publicLinks
  const published = yield* transaction.run(
    Effect.gen(function* () {
      const { row, valuationRow } = yield* requireReport(actor, input.reportVersionId)
      if (row.status !== "draft" && row.status !== "approved") {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "This version cannot be published.",
          [row.status],
        )
      }
      const valuation = yield* loadValuation(actor, row.valuationId)
      const content = yield* decodeContent(row)
      const kinds = content.legs.map((leg) => leg.kind)
      const legs = yield* requireLegs(valuation, kinds)
      for (const leg of legs) yield* checkLegAction(leg.legStatus, "publish")
      const missing = yield* missingAcrossLegs(valuation, kinds)
      if (missing.length > 0) {
        return yield* preconditionFailed(
          "REPORT_LEG_INCOMPLETE",
          "Complete the figures, terms and comparables first.",
          missing,
        )
      }
      const { rule } = yield* branchRules(valuationRow.branchId)
      const riskCodes = yield* decodeRiskCodes(row)
      if (approvalRequired(rule, riskCodes) && row.status !== "approved") {
        return yield* new PreconditionFailed({
          code: "REPORT_APPROVAL_REQUIRED",
          message: "A manager must approve this proposal before it is published.",
          details: [],
          gates: [],
          riskCodes,
        })
      }
      const at = yield* now
      const token = yield* ids.token
      const saved = yield* updateReport(row.id, {
        status: "published",
        token,
        publishedAt: at,
        supersededById: null,
      })
      yield* db
        .update(valuationReportVersions)
        .set({ status: "superseded", supersededById: row.id })
        .where(
          and(
            eq(valuationReportVersions.valuationId, row.valuationId),
            eq(valuationReportVersions.status, "published"),
            ne(valuationReportVersions.id, row.id),
          ),
        )
        .pipe(Effect.orDie)
      yield* tasks.cancelFor({
        organisationId: row.organisationId,
        valuationId: row.valuationId,
        kinds: FOLLOW_UP_KINDS,
      })
      const dueDates = followUpDueDates(at)
      for (const leg of legs) {
        for (const [index, dueAt] of dueDates.entries()) {
          yield* tasks.create({
            organisationId: row.organisationId,
            branchId: valuationRow.branchId,
            kind: "proposal_follow_up",
            title: `Follow up on the ${leg.kind} proposal`,
            detail: null,
            dueAt,
            urgent: false,
            assigneeUserId: leg.valuerUserId ?? row.authorUserId,
            valuationId: row.valuationId,
            instructionId: null,
            legKind: leg.kind,
            dedupeKey: `report:${row.id}:${leg.kind}:follow-up:${index}`,
          })
        }
      }
      yield* db
        .update(valuationLegs)
        .set({ legStatus: "awaiting_response" })
        .where(
          and(
            eq(valuationLegs.valuationId, row.valuationId),
            inArray(valuationLegs.kind, kinds),
            eq(valuationLegs.legStatus, "completed"),
          ),
        )
        .pipe(Effect.orDie)
      const liveLegs = [valuation.salesLeg, valuation.lettingsLeg].flatMap((leg) =>
        leg === null
          ? []
          : [
              {
                kind: leg.kind,
                legStatus:
                  kinds.includes(leg.kind) && leg.legStatus === "completed"
                    ? ("awaiting_response" as const)
                    : leg.legStatus,
              },
            ],
      )
      yield* db
        .update(valuations)
        .set({
          overallOutcome: deriveOverallOutcome(valuation.appointmentStatus, liveLegs),
          version: valuation.version + 1,
        })
        .where(eq(valuations.id, row.valuationId))
        .pipe(Effect.orDie)
      yield* queueMessages(valuation.owners, input.channels, {
        organisationId: row.organisationId,
        template: "proposal_published",
        subject: PROPOSAL_MESSAGE.subject,
        body: PROPOSAL_MESSAGE.body(proposalUrl(links, token)),
        relatedEntity: "report",
        relatedId: row.id,
      })
      yield* emitEvent(
        row.organisationId,
        valuationRow.branchId,
        "report",
        row.id,
        "valuation.report_published",
      )
      yield* emitEvent(
        row.organisationId,
        valuationRow.branchId,
        "valuation",
        row.valuationId,
        "valuation.updated",
      )
      yield* audit.record({
        organisationId: row.organisationId,
        actorUserId: actor.userId,
        entityType: "report",
        entityId: row.id,
        action: "valuation.report_published",
        detail: input.channels.join(", "),
      })
      return saved
    }),
  )
  return yield* reportVersionOf(published)
})

export const reportRevoke = Effect.fn("Reports.revoke")(function* (
  actor: StaffActor,
  input: { readonly reportVersionId: string; readonly reason: string },
) {
  const tasks = yield* Tasks
  const audit = yield* Audit
  const transaction = yield* Transaction
  const revoked = yield* transaction.run(
    Effect.gen(function* () {
      const { row, valuationRow } = yield* requireReport(actor, input.reportVersionId)
      if (row.status !== "published") {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "Only a published proposal can be revoked.",
          [row.status],
        )
      }
      if (input.reason.trim().length === 0) {
        return yield* preconditionFailed("INVALID_TRANSITION", "Give a reason.", ["reason"])
      }
      const saved = yield* updateReport(row.id, { status: "revoked", revokedReason: input.reason })
      yield* tasks.cancelFor({
        organisationId: row.organisationId,
        valuationId: row.valuationId,
        kinds: FOLLOW_UP_KINDS,
      })
      yield* emitEvent(
        row.organisationId,
        valuationRow.branchId,
        "report",
        row.id,
        "valuation.report.revoked",
      )
      yield* audit.record({
        organisationId: row.organisationId,
        actorUserId: actor.userId,
        entityType: "report",
        entityId: row.id,
        action: "valuation.report.revoked",
        detail: input.reason,
      })
      return saved
    }),
  )
  return yield* reportVersionOf(revoked)
})

const branchContact = Effect.fn("Reports.branchContact")(function* (valuation: ValuationRow) {
  const db = yield* Database
  const branch = yield* db.query.branches
    .findFirst({ where: { id: valuation.branchId } })
    .pipe(Effect.orDie)
  return { branchPhone: branch?.phone ?? null, branchEmail: branch?.email ?? null }
})

const inactiveReport = Effect.fn("Reports.inactive")(function* (row: ReportRow) {
  const db = yield* Database
  const valuation = yield* findValuationRow(row.organisationId, row.valuationId).pipe(Effect.orDie)
  const contact = yield* branchContact(valuation)
  const newest =
    row.status === "superseded"
      ? yield* db.query.valuationReportVersions
          .findFirst({ where: { valuationId: row.valuationId, status: "published" } })
          .pipe(Effect.orDie)
      : undefined
  return yield* new TokenInactive({
    kind: "report",
    redirectToken: newest?.token ?? null,
    ...contact,
  })
})

const valuerNames = Effect.fn("Reports.valuerNames")(function* (
  organisationId: string,
  userIds: ReadonlyArray<string>,
) {
  if (userIds.length === 0) return []
  const db = yield* Database
  const profiles = yield* db.query.valuerProfiles
    .findMany({ where: { userId: { in: [...userIds] }, organisationId } })
    .pipe(Effect.orDie)
  const users = yield* db.query.user
    .findMany({ where: { id: { in: [...userIds] } } })
    .pipe(Effect.orDie)
  return userIds.flatMap((userId) => {
    const name =
      profiles.find((profile) => profile.userId === userId)?.displayName ??
      users.find((user) => user.id === userId)?.name
    return name === undefined ? [] : [name]
  })
})

const toPublicReport = Effect.fn("Reports.toPublic")(function* (row: ReportRow) {
  const db = yield* Database
  const valuation = yield* loadValuationForOrganisation(row.organisationId, row.valuationId).pipe(
    Effect.orDie,
  )
  const brand = yield* db.query.brands
    .findFirst({ where: { id: valuation.brandId } })
    .pipe(Effect.orDie)
  const valuationRow = yield* findValuationRow(row.organisationId, row.valuationId).pipe(
    Effect.orDie,
  )
  const contact = yield* branchContact(valuationRow)
  const content = yield* decodeContent(row)
  const names = yield* valuerNames(row.organisationId, valuation.valuerUserIds)
  return yield* decodeStored(PublicReport, { table: "valuation_report_versions", rowId: row.id })({
    token: row.token,
    brandName: brand?.name ?? "",
    brandLogoUrl: brand?.logoUrl ?? null,
    ...contact,
    ownerName: valuation.owners.map((owner) => owner.displayName).join(" and "),
    address: valuation.property.address,
    valuerNames: names,
    versionNumber: row.versionNumber,
    publishedAt: toIsoOrNull(row.publishedAt),
    mode: row.mode,
    legs: content.legs,
    sellVsLet: content.sellVsLet,
    vatRateBps: STATUTORY.vatRateBps,
    marketingPlanCopy: content.marketingPlanCopy,
    attributions: content.attributions,
  }).pipe(Effect.orDie)
})

const findByToken = Effect.fn("Reports.findByToken")(function* (token: string) {
  const db = yield* Database
  const row = yield* db.query.valuationReportVersions
    .findFirst({ where: { token } })
    .pipe(Effect.orDie)
  if (row === undefined) return yield* new NotFound({ entity: "report", id: token })
  if (row.status !== "published") return yield* inactiveReport(row)
  return row
})

const responsibleUser = (row: ReportRow, valuation: Valuation, kind: LegKind | null) =>
  (kind === null ? null : legOf(valuation, kind)?.valuerUserId) ??
  valuation.salesLeg?.valuerUserId ??
  valuation.lettingsLeg?.valuerUserId ??
  row.authorUserId

export const publicReportGet = Effect.fn("Reports.publicGet")(function* (token: string) {
  const db = yield* Database
  const ids = yield* Ids
  const tasks = yield* Tasks
  const transaction = yield* Transaction
  return yield* transaction.run(
    Effect.gen(function* () {
      const row = yield* findByToken(token)
      const at = yield* now
      yield* db
        .insert(reportViewEvents)
        .values({ id: yield* ids.make("reportView"), reportVersionId: row.id, viewedAt: at })
        .pipe(Effect.orDie)
      const firstView = row.proposalOpenedAt === null
      const viewed = yield* updateReport(row.id, {
        viewCount: row.viewCount + 1,
        lastViewedAt: at,
        proposalOpenedAt: row.proposalOpenedAt ?? at,
      })
      const valuation = yield* loadValuationForOrganisation(
        row.organisationId,
        row.valuationId,
      ).pipe(Effect.orDie)
      if (firstView) {
        yield* emitEvent(
          row.organisationId,
          valuation.branchId,
          "report",
          row.id,
          "valuation.report.viewed",
        )
      }
      const recent = yield* db
        .select({ viewedAt: reportViewEvents.viewedAt })
        .from(reportViewEvents)
        .where(
          and(
            eq(reportViewEvents.reportVersionId, row.id),
            gte(reportViewEvents.viewedAt, addMs(at, -PROPOSAL.hotViewWindowMs)),
          ),
        )
        .pipe(Effect.orDie)
      const hotKey = `report:${row.id}:hot:${londonDate(at)}`
      const alreadyHot = yield* db.query.tasks
        .findFirst({ where: { dedupeKey: hotKey } })
        .pipe(Effect.orDie)
      if (
        alreadyHot === undefined &&
        isHotViewing(
          recent.map((view) => view.viewedAt),
          at,
        )
      ) {
        yield* tasks.create({
          organisationId: row.organisationId,
          branchId: valuation.branchId,
          kind: "proposal_hot",
          title: "Call the owner: they keep reading the proposal",
          detail: null,
          dueAt: at,
          urgent: true,
          assigneeUserId: responsibleUser(row, valuation, null),
          valuationId: row.valuationId,
          instructionId: null,
          legKind: null,
          dedupeKey: hotKey,
        })
        yield* emitEvent(
          row.organisationId,
          valuation.branchId,
          "report",
          row.id,
          "valuation.report.hot",
        )
      }
      return yield* toPublicReport(viewed)
    }),
  )
})

export const publicReportRespond = Effect.fn("Reports.publicRespond")(function* (input: {
  readonly token: string
  readonly leg: LegKind
  readonly response: OwnerResponse
  readonly message: string | null
}) {
  const tasks = yield* Tasks
  const transaction = yield* Transaction
  return yield* transaction.run(
    Effect.gen(function* () {
      const row = yield* findByToken(input.token)
      const content = yield* decodeContent(row)
      if (!content.legs.some((leg) => leg.kind === input.leg)) {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "This proposal has no such section.",
          [input.leg],
        )
      }
      const at = yield* now
      const next: ReportContent = {
        ...content,
        legs: content.legs.map((leg) =>
          leg.kind === input.leg
            ? {
                ...leg,
                ownerResponse: input.response,
                ownerResponseMessage: input.message,
                ownerRespondedAt: toIso(at),
              }
            : leg,
        ),
      }
      const saved = yield* updateReport(row.id, { content: yield* encodeContent(row.id, next) })
      const valuation = yield* loadValuationForOrganisation(
        row.organisationId,
        row.valuationId,
      ).pipe(Effect.orDie)
      yield* tasks.create({
        organisationId: row.organisationId,
        branchId: valuation.branchId,
        kind: "owner_response",
        title: `Owner replied to the ${input.leg} proposal: ${RESPONSE_LABELS[input.response]}`,
        detail: input.message,
        dueAt: at,
        urgent: true,
        assigneeUserId: responsibleUser(row, valuation, input.leg),
        valuationId: row.valuationId,
        instructionId: null,
        legKind: input.leg,
        dedupeKey: `report:${row.id}:${input.leg}:response:${input.response}`,
      })
      yield* emitEvent(
        row.organisationId,
        valuation.branchId,
        "report",
        row.id,
        "valuation.owner_responded",
      )
      return yield* toPublicReport(saved)
    }),
  )
})

const taskExists = (dedupeKeySql: ReturnType<typeof sql>) =>
  sql`EXISTS (SELECT 1 FROM ${tasksTable} WHERE ${tasksTable.dedupeKey} = ${dedupeKeySql})`

export const runUnopenedProposalAlerts = Effect.fn("Reports.runUnopenedAlerts")(function* () {
  const db = yield* Database
  const tasks = yield* Tasks
  const transaction = yield* Transaction
  const at = yield* now
  const rows = yield* db
    .select({ report: valuationReportVersions, branchId: valuations.branchId })
    .from(valuationReportVersions)
    .innerJoin(valuations, eq(valuations.id, valuationReportVersions.valuationId))
    .where(
      and(
        eq(valuationReportVersions.status, "published"),
        isNull(valuationReportVersions.proposalOpenedAt),
        lte(valuationReportVersions.publishedAt, addMs(at, -PROPOSAL.unopenedAlertMs)),
        sql`NOT ${taskExists(sql`'report:' || ${valuationReportVersions.id} || ':unopened'`)}`,
      ),
    )
    .limit(JOBS.batchSize)
    .pipe(Effect.orDie)
  let created = 0
  for (const { report, branchId } of rows) {
    if (report.publishedAt === null) continue
    if (!unopenedAlertDue(report.publishedAt, report.proposalOpenedAt, at)) continue
    yield* transaction.run(
      Effect.gen(function* () {
        yield* tasks.create({
          organisationId: report.organisationId,
          branchId,
          kind: "proposal_unopened",
          title: "Check the owner received the proposal",
          detail: null,
          dueAt: at,
          urgent: false,
          assigneeUserId: report.authorUserId,
          valuationId: report.valuationId,
          instructionId: null,
          legKind: null,
          dedupeKey: `report:${report.id}:unopened`,
        })
        yield* emitEvent(
          report.organisationId,
          branchId,
          "valuation",
          report.valuationId,
          "valuation.follow_up_due",
        )
      }),
    )
    created += 1
  }
  return created
})

export const runStaleProposalPrompts = Effect.fn("Reports.runStalePrompts")(function* () {
  const db = yield* Database
  const tasks = yield* Tasks
  const transaction = yield* Transaction
  const at = yield* now
  const rows = yield* db
    .select({ report: valuationReportVersions, leg: valuationLegs, branchId: valuations.branchId })
    .from(valuationReportVersions)
    .innerJoin(valuations, eq(valuations.id, valuationReportVersions.valuationId))
    .innerJoin(valuationLegs, eq(valuationLegs.valuationId, valuationReportVersions.valuationId))
    .where(
      and(
        eq(valuationReportVersions.status, "published"),
        lte(valuationReportVersions.publishedAt, addMs(at, -PROPOSAL.staleMs)),
        eq(valuationLegs.legStatus, "awaiting_response"),
        sql`NOT ${taskExists(sql`'report:' || ${valuationReportVersions.id} || ':' || ${valuationLegs.kind} || ':stale'`)}`,
      ),
    )
    .limit(JOBS.batchSize)
    .pipe(Effect.orDie)
  let created = 0
  for (const { report, leg, branchId } of rows) {
    if (report.publishedAt === null || !staleValuation(report.publishedAt, at)) continue
    const content = yield* decodeContent(report)
    if (!content.legs.some((item) => item.kind === leg.kind)) continue
    const kind = leg.kind === "sales" ? "sales" : "lettings"
    yield* transaction.run(
      tasks.create({
        organisationId: report.organisationId,
        branchId,
        kind: "stale_valuation",
        title: `No decision on the ${kind} proposal: defer or mark lost`,
        detail: null,
        dueAt: at,
        urgent: false,
        assigneeUserId: leg.valuerUserId ?? report.authorUserId,
        valuationId: report.valuationId,
        instructionId: null,
        legKind: kind,
        dedupeKey: `report:${report.id}:${kind}:stale`,
      }),
    )
    created += 1
  }
  return created
})
