import { assert, describe, layer } from "@effect/vitest"
import { Effect, Result } from "effect"

import {
  Forbidden,
  PreconditionFailed,
  PublicToken,
  ReportVersionId,
  TokenInactive,
  ValuationId,
} from "@proply/contracts/appraisal"
import { Database } from "@proply/db"

import { followUpDueDates } from "../domain"
import { queueList } from "./queues"
import { lockValuationRow } from "./read-models"
import {
  publicReportGet,
  publicReportRespond,
  reportApprove,
  reportListVersions,
  reportPublish,
  reportRequestApproval,
  reportReturn,
  reportRevoke,
  reportSaveDraft,
} from "./reports"
import { contendWithLock, hasDatabase, type TestOrganisation } from "./test-fixtures"
import {
  addComparables,
  pricedValuation,
  ScenarioServices,
  setBranch,
  staffActor,
  withScenarioOrganisation,
} from "./test-scenarios"
import type { SalesTermsPatch } from "@proply/contracts/appraisal"

const failure = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flip(effect).pipe(
    Effect.map((error) => (error instanceof PreconditionFailed ? error : null)),
  )

const inactive = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flip(effect).pipe(Effect.map((error) => (error instanceof TokenInactive ? error : null)))

const SALES_COMPARABLES = [44_000_000, 45_000_000, 46_000_000]

const draftFor = (
  organisation: TestOrganisation,
  options: { readonly sales?: SalesTermsPatch } = {},
) =>
  Effect.gen(function* () {
    const priced = yield* pricedValuation(organisation, options)
    yield* addComparables(priced.valuationId, "sales", SALES_COMPARABLES)
    const draft = yield* reportSaveDraft(organisation.actor, {
      valuationId: ValuationId.make(priced.valuationId),
      mode: "sales",
    })
    return { priced, draft }
  })

const tasksFor = (valuationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database
    return yield* db.query.tasks.findMany({ where: { valuationId } }).pipe(Effect.orDie)
  })

const reportRow = (reportVersionId: string) =>
  Effect.gen(function* () {
    const db = yield* Database
    const row = yield* db.query.valuationReportVersions
      .findFirst({ where: { id: reportVersionId } })
      .pipe(Effect.orDie)
    if (row === undefined) return yield* Effect.die(`Report ${reportVersionId} is missing`)
    return row
  })

const lockLikeReportWriter = (organisation: TestOrganisation, valuationId: string, id: string) =>
  Effect.gen(function* () {
    const db = yield* Database
    yield* lockValuationRow(organisation.organisationId, valuationId).pipe(Effect.orDie)
    yield* db.$client`SELECT id FROM valuation_report_versions WHERE id = ${id} FOR UPDATE`.pipe(
      Effect.orDie,
    )
  })

describe.skipIf(!hasDatabase)(
  "proposal services (Postgres; skipped when DATABASE_URL is unset)",
  () => {
    layer(ScenarioServices(), { excludeTestServices: true })("reports", (it) => {
      it.effect("applies the branch approval rule before publishing", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            const admin = organisation.actor
            const manager = yield* staffActor(organisation, "manager", "manager")
            const valuer = yield* staffActor(organisation, "valuer3", "valuer")
            yield* setBranch(organisation, {
              proposalApproval: "on_risk",
              minimumSalesFeePercent: 1.5,
            })

            const { priced, draft } = yield* draftFor(organisation, {
              sales: { feeValue: 1.5, vatType: "inc_vat" },
            })
            assert.deepStrictEqual(draft.riskCodes, ["FEE_BELOW_BRANCH_MINIMUM"])
            assert.strictEqual(draft.legs[0]?.comparables.length, 3)
            assert.deepStrictEqual(draft.attributions, ["Source: manual entry."])
            assert.isTrue(draft.marketingPlanCopy.length > 0)

            const unapproved = yield* failure(
              reportPublish(admin, { reportVersionId: draft.id, channels: ["copy_link"] }),
            )
            assert.strictEqual(unapproved?.code, "REPORT_APPROVAL_REQUIRED")
            assert.deepStrictEqual(unapproved?.riskCodes, ["FEE_BELOW_BRANCH_MINIMUM"])
            assert.strictEqual(
              (yield* failure(reportApprove(manager, draft.id)))?.code,
              "INVALID_TRANSITION",
            )

            const pending = yield* reportRequestApproval(admin, draft.id)
            assert.strictEqual(pending.status, "pending_approval")
            const approvals = yield* queueList(manager, { queue: "approvals" })
            assert.strictEqual(approvals.length, 1)
            assert.strictEqual(approvals[0]?.valuation?.id, priced.valuationId)
            assert.strictEqual(approvals[0]?.task.detail, "FEE_BELOW_BRANCH_MINIMUM")

            assert.instanceOf(yield* Effect.flip(reportApprove(admin, draft.id)), Forbidden)
            assert.instanceOf(yield* Effect.flip(reportApprove(valuer, draft.id)), Forbidden)

            const returned = yield* reportReturn(manager, {
              reportVersionId: draft.id,
              comment: "Explain the fee to the owner first.",
            })
            assert.strictEqual(returned.status, "draft")
            assert.strictEqual(returned.returnComment, "Explain the fee to the owner first.")
            assert.strictEqual((yield* queueList(manager, { queue: "approvals" })).length, 0)

            yield* reportRequestApproval(admin, draft.id)
            assert.strictEqual((yield* queueList(manager, { queue: "approvals" })).length, 1)
            const approved = yield* reportApprove(manager, draft.id)
            assert.strictEqual(approved.status, "approved")
            assert.strictEqual(approved.approverUserId, manager.userId)

            const published = yield* reportPublish(admin, {
              reportVersionId: draft.id,
              channels: ["copy_link"],
            })
            assert.strictEqual(published.status, "published")
            assert.isNotNull(published.token)
            const followUps = (yield* tasksFor(priced.valuationId)).filter(
              (task) => task.kind === "proposal_follow_up",
            )
            assert.strictEqual(followUps.length, followUpDueDates(new Date()).length)
            const db = yield* Database
            const leg = yield* db.query.valuationLegs
              .findFirst({ where: { valuationId: priced.valuationId } })
              .pipe(Effect.orDie)
            assert.strictEqual(leg?.legStatus, "awaiting_response")
            const valuation = yield* db.query.valuations
              .findFirst({ where: { id: priced.valuationId } })
              .pipe(Effect.orDie)
            assert.strictEqual(valuation?.overallOutcome, "awaiting_response")

            yield* setBranch(organisation, {
              proposalApproval: "always",
              allowSelfApproval: true,
              minimumSalesFeePercent: null,
            })
            const second = yield* draftFor(organisation)
            assert.deepStrictEqual(second.draft.riskCodes, [])
            const always = yield* failure(
              reportPublish(admin, { reportVersionId: second.draft.id, channels: [] }),
            )
            assert.strictEqual(always?.code, "REPORT_APPROVAL_REQUIRED")
            yield* reportRequestApproval(admin, second.draft.id)
            const selfApproved = yield* reportApprove(admin, second.draft.id)
            assert.strictEqual(selfApproved.approverUserId, admin.userId)

            yield* setBranch(organisation, { proposalApproval: "off" })
            const third = yield* draftFor(organisation)
            assert.strictEqual(
              (yield* failure(reportRequestApproval(admin, third.draft.id)))?.code,
              "INVALID_TRANSITION",
            )
            const direct = yield* reportPublish(admin, {
              reportVersionId: third.draft.id,
              channels: ["email"],
            })
            assert.strictEqual(direct.status, "published")
            const emails = yield* db.query.outboundMessages
              .findMany({ where: { relatedId: third.draft.id } })
              .pipe(Effect.orDie)
            assert.strictEqual(emails.length, 1)
            assert.include(emails[0]?.body ?? "", `/proposal/${direct.token}`)
          }),
        ),
      )

      it.effect("supersedes the previous version and redirects its link", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            yield* setBranch(organisation, { proposalApproval: "off" })
            const admin = organisation.actor
            const { priced, draft } = yield* draftFor(organisation)
            const first = yield* reportPublish(admin, { reportVersionId: draft.id, channels: [] })
            const second = yield* reportSaveDraft(admin, {
              valuationId: ValuationId.make(priced.valuationId),
              mode: "sales",
              marketingPlanCopy: "Professional photos and a floor plan within a week.",
            })
            assert.strictEqual(second.versionNumber, 2)
            const republished = yield* reportPublish(admin, {
              reportVersionId: second.id,
              channels: [],
            })
            if (first.token === null || republished.token === null) {
              return yield* Effect.die("Published versions need tokens")
            }
            const oldToken = PublicToken.make(first.token)
            const newToken = PublicToken.make(republished.token)

            const redirect = yield* inactive(publicReportGet(oldToken))
            assert.strictEqual(redirect?.redirectToken, newToken)
            assert.strictEqual(redirect?.branchPhone, "020 7946 0000")

            const page = yield* publicReportGet(newToken)
            assert.strictEqual(page.versionNumber, 2)
            assert.strictEqual(page.ownerName, "Olive Owner")
            assert.deepStrictEqual(page.valuerNames, ["Val Uer"])
            assert.strictEqual(page.vatRateBps, 2_000)
            assert.strictEqual(
              page.marketingPlanCopy,
              "Professional photos and a floor plan within a week.",
            )

            const versions = yield* reportListVersions(admin, ValuationId.make(priced.valuationId))
            assert.deepStrictEqual(
              versions.map((version) => [version.versionNumber, version.status]),
              [
                [2, "published"],
                [1, "superseded"],
              ],
            )
            assert.strictEqual(versions[1]?.supersededById, republished.id)

            yield* reportRevoke(admin, {
              reportVersionId: ReportVersionId.make(republished.id),
              reason: "Figures changed after the survey.",
            })
            const revoked = yield* inactive(publicReportGet(newToken))
            assert.isNull(revoked?.redirectToken)
            assert.strictEqual(revoked?.branchEmail, "branch@example.test")
            assert.isNull((yield* inactive(publicReportGet(oldToken)))?.redirectToken)
          }),
        ),
      )

      it.effect("raises one urgent task for hot viewing and records owner responses", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            yield* setBranch(organisation, { proposalApproval: "off" })
            const admin = organisation.actor
            const { priced, draft } = yield* draftFor(organisation)
            const published = yield* reportPublish(admin, {
              reportVersionId: draft.id,
              channels: [],
            })
            if (published.token === null) return yield* Effect.die("No token")
            const token = PublicToken.make(published.token)
            const hotTasks = Effect.map(tasksFor(priced.valuationId), (tasks) =>
              tasks.filter((task) => task.kind === "proposal_hot"),
            )

            yield* publicReportGet(token)
            yield* publicReportGet(token)
            assert.strictEqual((yield* hotTasks).length, 0)
            yield* publicReportGet(token)
            yield* publicReportGet(token)
            const hot = yield* hotTasks
            assert.strictEqual(hot.length, 1)
            assert.isTrue(hot[0]?.urgent)

            const [version] = yield* reportListVersions(admin, ValuationId.make(priced.valuationId))
            assert.strictEqual(version?.viewCount, 4)
            assert.isNotNull(version?.proposalOpenedAt)
            const db = yield* Database
            const viewedEvents = yield* db.query.outboxEvents
              .findMany({ where: { entityId: draft.id, topic: "valuation.report.viewed" } })
              .pipe(Effect.orDie)
            assert.strictEqual(viewedEvents.length, 1)

            const responded = yield* publicReportRespond({
              token,
              leg: "sales",
              response: "interested",
              message: "Can we talk on Monday?",
            })
            assert.strictEqual(responded.legs[0]?.ownerResponse, "interested")
            assert.strictEqual(responded.legs[0]?.ownerResponseMessage, "Can we talk on Monday?")
            const responseTasks = (yield* tasksFor(priced.valuationId)).filter(
              (task) => task.kind === "owner_response",
            )
            assert.strictEqual(responseTasks.length, 1)
            assert.isTrue(responseTasks[0]?.urgent)
            assert.strictEqual(responseTasks[0]?.detail, "Can we talk on Monday?")
            const wrongLeg = yield* failure(
              publicReportRespond({ token, leg: "lettings", response: "declined", message: null }),
            )
            assert.strictEqual(wrongLeg?.code, "INVALID_TRANSITION")
          }),
        ),
      )

      it.effect("does not publish content that a concurrent draft save unapproved", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            const admin = organisation.actor
            yield* setBranch(organisation, { proposalApproval: "always", allowSelfApproval: true })
            const { priced, draft } = yield* draftFor(organisation)
            yield* reportRequestApproval(admin, draft.id)
            const approved = yield* reportApprove(admin, draft.id)
            assert.strictEqual(approved.status, "approved")

            const { held, contended } = yield* contendWithLock({
              hold: lockLikeReportWriter(organisation, priced.valuationId, draft.id),
              whileHeld: reportSaveDraft(admin, {
                valuationId: ValuationId.make(priced.valuationId),
                mode: "sales",
                marketingPlanCopy: "Unreviewed copy that nobody approved.",
              }),
              contender: Effect.result(
                reportPublish(admin, { reportVersionId: draft.id, channels: ["copy_link"] }),
              ),
            })
            assert.strictEqual(held.id, draft.id)
            assert.strictEqual(held.status, "draft")
            assert.isTrue(Result.isFailure(contended))
            if (Result.isFailure(contended)) {
              assert.instanceOf(contended.failure, PreconditionFailed)
              assert.strictEqual(
                contended.failure instanceof PreconditionFailed ? contended.failure.code : null,
                "REPORT_APPROVAL_REQUIRED",
              )
            }
            const stored = yield* reportRow(draft.id)
            assert.strictEqual(stored.status, "draft")
            assert.isNull(stored.token)
            assert.isNull(stored.approvedAt)
          }),
        ),
      )

      it.effect("saves a new version instead of reopening a version published meanwhile", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            const admin = organisation.actor
            yield* setBranch(organisation, { proposalApproval: "off" })
            const { priced, draft } = yield* draftFor(organisation)

            const { held, contended } = yield* contendWithLock({
              hold: lockLikeReportWriter(organisation, priced.valuationId, draft.id),
              whileHeld: reportPublish(admin, { reportVersionId: draft.id, channels: [] }),
              contender: reportSaveDraft(admin, {
                valuationId: ValuationId.make(priced.valuationId),
                mode: "sales",
                marketingPlanCopy: "A later edit.",
              }),
            })
            assert.strictEqual(held.status, "published")
            assert.notStrictEqual(contended.id, draft.id)
            assert.strictEqual(contended.versionNumber, 2)
            assert.strictEqual(contended.status, "draft")
            const live = yield* reportRow(draft.id)
            assert.strictEqual(live.status, "published")
            assert.strictEqual(live.token, held.token)
          }),
        ),
      )

      it.effect("builds a combined sell or let comparison for a dual valuation", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            const priced = yield* pricedValuation(organisation, {
              valuationType: "sales_and_lettings",
            })
            yield* addComparables(priced.valuationId, "sales", SALES_COMPARABLES)
            yield* addComparables(priced.valuationId, "lettings", [195_000, 200_000, 205_000])
            const draft = yield* reportSaveDraft(organisation.actor, {
              valuationId: ValuationId.make(priced.valuationId),
              mode: "combined",
            })
            assert.deepStrictEqual(
              draft.legs.map((leg) => leg.kind),
              ["sales", "lettings"],
            )
            assert.isNotNull(draft.sellVsLet)
            assert.strictEqual(draft.sellVsLet?.annualRentPence, 2_400_000)
            assert.isTrue((draft.legs[1]?.beforeYouCanLet.length ?? 0) > 0)
            assert.strictEqual(draft.legs[0]?.beforeYouCanLet.length, 0)
          }),
        ),
      )
    })
  },
)
