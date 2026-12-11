import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"

import {
  type InstructionId,
  IsoDateTime,
  PartyId,
  Pence,
  ValuationId,
} from "@proply/contracts/appraisal"
import {
  Database,
  eq,
  outboundMessages,
  tasks,
  valuationAppointments,
  valuationReportVersions,
  verifications,
} from "@proply/db"

import { WebhookRejected } from "../../integrations/errors"
import type { VerificationProvider } from "../../integrations/verification"
import { VERIFICATION } from "../config"
import {
  instructionRecordFinanceSetup,
  instructionRecordOwnershipVerified,
  instructionRecordSigned,
  runCoolingOffChecks,
} from "./instructions"
import { runDueTaskNotices, runLoneWorkerAlerts } from "./jobs"
import { listingGet, listingSetMarketState, runComplianceExpiry } from "./listings"
import { dispatchQueuedMessages } from "./messages"
import {
  reportPublish,
  reportSaveDraft,
  runStaleProposalPrompts,
  runUnopenedProposalAlerts,
} from "./reports"
import { hasDatabase, type TestOrganisation } from "./test-fixtures"
import {
  addComparables,
  epcValidFor,
  instruct,
  prepareListing,
  pricedValuation,
  ScenarioServices,
  setBranch,
  setEpc,
  withScenarioOrganisation,
} from "./test-scenarios"
import {
  expireVerificationLinks,
  sendVerificationReminders,
  verificationList,
  verificationRecordManual,
  verificationRequest,
} from "./verifications"

const DAY = 24 * 60 * 60 * 1000
const MINUTE = 60 * 1000

const twice = <A, E, R>(job: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    yield* job
    yield* job
  })

const tasksOf = (valuationId: string, kind: string) =>
  Effect.gen(function* () {
    const db = yield* Database
    return yield* db.query.tasks.findMany({ where: { valuationId, kind } }).pipe(Effect.orDie)
  })

const eventsFor = (entityId: string, topic: string) =>
  Effect.gen(function* () {
    const db = yield* Database
    return yield* db.query.outboxEvents.findMany({ where: { entityId, topic } }).pipe(Effect.orDie)
  })

const publishedProposal = (organisation: TestOrganisation) =>
  Effect.gen(function* () {
    yield* setBranch(organisation, { proposalApproval: "off" })
    const priced = yield* pricedValuation(organisation)
    yield* addComparables(priced.valuationId, "sales", [44_000_000, 45_000_000, 46_000_000])
    const draft = yield* reportSaveDraft(organisation.actor, {
      valuationId: ValuationId.make(priced.valuationId),
      mode: "sales",
    })
    yield* reportPublish(organisation.actor, { reportVersionId: draft.id, channels: [] })
    return { priced, reportId: draft.id }
  })

const signNow = (organisation: TestOrganisation, instructionId: InstructionId, ago = 0) =>
  instructionRecordSigned(organisation.actor, {
    instructionId,
    signingChannel: ago === 0 ? "on_premises" : "off_premises",
    ownerIsConsumer: true,
    signedAt: IsoDateTime.make(new Date(Date.now() - ago).toISOString()),
    earlyStartWaiver: false,
    evidenceNote: "Signed.",
  })

const fakeProvider: VerificationProvider = {
  name: "didit",
  enabled: true,
  certifiedFor: ["owner_aml"],
  createSession: (subject) =>
    Effect.succeed({
      provider: "didit",
      providerReference: `sess_${subject.verificationId}`,
      url: `https://verify.example.test/${subject.verificationId}`,
    }),
  fetchDecision: (providerReference) =>
    Effect.succeed({
      provider: "didit",
      providerReference,
      state: "open",
      identity: "pending",
      sanctions: "pending",
      pepFlag: false,
      summary: "",
    }),
  verifyWebhook: () =>
    Effect.fail(new WebhookRejected({ provider: "didit", reason: "unsupported" })),
}

describe.skipIf(!hasDatabase)("worker jobs (Postgres; skipped when DATABASE_URL is unset)", () => {
  layer(ScenarioServices([fakeProvider]), { excludeTestServices: true })("jobs", (it) => {
    it.effect("raises proposal alerts and due notices once", () =>
      withScenarioOrganisation((organisation) =>
        Effect.gen(function* () {
          const db = yield* Database
          const { priced, reportId } = yield* publishedProposal(organisation)
          yield* db
            .update(valuationReportVersions)
            .set({ publishedAt: new Date(Date.now() - 61 * DAY) })
            .where(eq(valuationReportVersions.id, reportId))
            .pipe(Effect.orDie)
          yield* twice(runUnopenedProposalAlerts())
          yield* twice(runStaleProposalPrompts())
          assert.strictEqual((yield* tasksOf(priced.valuationId, "proposal_unopened")).length, 1)
          assert.strictEqual((yield* tasksOf(priced.valuationId, "stale_valuation")).length, 1)

          const [followUp] = yield* tasksOf(priced.valuationId, "proposal_follow_up")
          if (followUp === undefined) return yield* Effect.die("No follow-up task")
          yield* db
            .update(tasks)
            .set({ dueAt: new Date(Date.now() - MINUTE) })
            .where(eq(tasks.id, followUp.id))
            .pipe(Effect.orDie)
          yield* twice(runDueTaskNotices())
          const notices = yield* db.query.auditEvents
            .findMany({ where: { entityId: followUp.id, action: "task.due_notified" } })
            .pipe(Effect.orDie)
          assert.strictEqual(notices.length, 1)
          assert.isTrue(
            (yield* eventsFor(priced.valuationId, "valuation.follow_up_due")).length >= 1,
          )
        }),
      ),
    )

    it.effect("expires links, sends reminders and dispatches messages once", () =>
      withScenarioOrganisation((organisation) =>
        Effect.gen(function* () {
          const db = yield* Database
          const priced = yield* pricedValuation(organisation)
          const created = yield* instruct(organisation, priced, ["sales"])
          if (created.sales === null) return yield* Effect.die("No sales instruction")
          const reminded = yield* verificationRequest(organisation.actor, {
            instructionId: created.sales,
            partyId: PartyId.make(priced.ownerPartyId),
            subjectRole: "owner",
            provider: "didit",
            channels: [],
          })
          const firstReminderAt = new Date(
            Date.now() - (VERIFICATION.reminderDays[0] ?? 0) * DAY - MINUTE,
          )
          yield* db
            .update(verifications)
            .set({ linkExpiresAt: new Date(firstReminderAt.getTime() + VERIFICATION.linkTtlMs) })
            .where(eq(verifications.id, reminded.id))
            .pipe(Effect.orDie)
          yield* twice(sendVerificationReminders())
          const afterReminder = yield* db.query.verifications
            .findFirst({ where: { id: reminded.id } })
            .pipe(Effect.orDie)
          assert.strictEqual(afterReminder?.remindersSent, 1)
          const reminders = yield* db.query.outboundMessages
            .findMany({ where: { relatedId: reminded.id, template: "verification_reminder" } })
            .pipe(Effect.orDie)
          assert.strictEqual(reminders.length, 1)

          yield* db
            .update(verifications)
            .set({ linkExpiresAt: new Date(Date.now() - MINUTE) })
            .where(eq(verifications.id, reminded.id))
            .pipe(Effect.orDie)
          yield* twice(expireVerificationLinks())
          const [expired] = yield* verificationList(organisation.actor, created.sales)
          assert.strictEqual(expired?.status, "expired")
          const chase = yield* db.query.tasks
            .findMany({ where: { instructionId: created.sales, kind: "verification_chase" } })
            .pipe(Effect.orDie)
          assert.strictEqual(chase.filter((task) => task.title.startsWith("Send ")).length, 1)

          yield* db
            .insert(outboundMessages)
            .values({
              id: `msg_stuck_${organisation.organisationId}`,
              organisationId: organisation.organisationId,
              channel: "email",
              toAddress: "stuck@example.test",
              template: "verification_reminder",
              body: "Reminder.",
              status: "sending",
              createdAt: new Date(Date.now() - 20 * MINUTE),
            })
            .pipe(Effect.orDie)
          yield* twice(dispatchQueuedMessages())
          const mine = yield* db.query.outboundMessages
            .findMany({ where: { organisationId: organisation.organisationId } })
            .pipe(Effect.orDie)
          assert.isTrue(mine.length >= 2)
          assert.isTrue(mine.every((message) => message.status === "sent"))
        }),
      ),
    )

    it.effect("ends cooling-off, flags lone workers and suspends lapsed lettings once", () =>
      withScenarioOrganisation((organisation) =>
        Effect.gen(function* () {
          const db = yield* Database
          const actor = organisation.actor
          const priced = yield* pricedValuation(organisation, { valuationType: "lettings" })
          const created = yield* instruct(organisation, priced, ["lettings"])
          if (created.lettings === null) return yield* Effect.die("No lettings instruction")
          const instructionId = created.lettings
          yield* setEpc(priced.propertyId, {
            band: "C",
            currentRating: 70,
            expiresOn: epcValidFor(3),
          })
          yield* prepareListing(organisation, instructionId, "lettings", priced.propertyId)
          yield* signNow(organisation, instructionId, 20 * DAY)
          const [check] = yield* verificationList(actor, instructionId)
          if (check === undefined) return yield* Effect.die("No verification")
          yield* verificationRecordManual(actor, {
            verificationId: check.id,
            identity: "passed",
            sanctions: "clear",
            pepFlag: false,
            evidenceNote: "Passport seen.",
          })
          yield* instructionRecordOwnershipVerified(actor, {
            instructionId,
            evidenceNote: "Title.",
          })
          yield* instructionRecordFinanceSetup(actor, {
            instructionId,
            bankAccountVerified: true,
            nrlStatus: "uk_resident",
            landlordWalPence: Pence.make(50_000),
            minimumBalancePence: Pence.make(20_000),
          })
          const listing = yield* listingGet(actor, instructionId)
          yield* listingSetMarketState(actor, {
            listingId: listing.id,
            target: "public",
            marketFrom: null,
            marketTo: null,
            reason: null,
          })

          yield* twice(runCoolingOffChecks())
          assert.strictEqual(
            (yield* eventsFor(instructionId, "instruction.cooling_off_ended")).length,
            1,
          )

          yield* setEpc(priced.propertyId, {
            band: "C",
            currentRating: 70,
            expiresOn: "2026-01-01",
          })
          yield* twice(runComplianceExpiry(priced.propertyId))
          const lapsed = yield* listingGet(actor, instructionId)
          assert.strictEqual(lapsed.status, "suspended")
          assert.isFalse(lapsed.onMarket)
          assert.strictEqual((yield* eventsFor(listing.id, "compliance.expired")).length, 1)

          const appointment = yield* db.query.valuationAppointments
            .findFirst({ where: { valuationId: priced.valuationId } })
            .pipe(Effect.orDie)
          if (appointment === undefined) return yield* Effect.die("No appointment")
          yield* db
            .update(valuationAppointments)
            .set({
              startAt: new Date(Date.now() - 3 * 60 * MINUTE),
              endAt: new Date(Date.now() - 2 * 60 * MINUTE),
              arrivedAt: new Date(Date.now() - 3 * 60 * MINUTE),
              departedAt: null,
            })
            .where(eq(valuationAppointments.id, appointment.id))
            .pipe(Effect.orDie)
          yield* twice(runLoneWorkerAlerts())
          assert.strictEqual(
            (yield* eventsFor(priced.valuationId, "valuation.lone_worker_overdue")).length,
            1,
          )
        }),
      ),
    )
  })
})
