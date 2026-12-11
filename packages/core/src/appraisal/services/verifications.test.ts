import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"

import {
  Forbidden,
  type InstructionId,
  IsoDateTime,
  PartyId,
  PreconditionFailed,
  type StaffActor,
} from "@proply/contracts/appraisal"
import { Database } from "@proply/db"

import { WebhookRejected } from "../../integrations/errors"
import type { VerificationProvider } from "../../integrations/verification"
import {
  complianceGetVerificationDetail,
  complianceListSanctionsReviews,
  complianceReviewSanctions,
} from "./compliance"
import { NEUTRAL_DECLINE_NOTE } from "./instruction-state"
import {
  instructionGet,
  instructionRecordOwnershipVerified,
  instructionRecordSigned,
} from "./instructions"
import { listingGet } from "./listings"
import { hasDatabase, type TestOrganisation } from "./test-fixtures"
import {
  instruct,
  pricedValuation,
  ScenarioServices,
  setBranch,
  staffActor,
  withScenarioOrganisation,
} from "./test-scenarios"
import {
  processVerificationWebhook,
  verificationList,
  verificationRecordManual,
  verificationRequest,
  verificationResolve,
} from "./verifications"

const encode = (text: string) => new TextEncoder().encode(text)

const failure = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flip(effect).pipe(
    Effect.map((error) => (error instanceof PreconditionFailed ? error : null)),
  )

const signedInstruction = (organisation: TestOrganisation) =>
  Effect.gen(function* () {
    const priced = yield* pricedValuation(organisation)
    const created = yield* instruct(organisation, priced, ["sales"])
    if (created.sales === null) return yield* Effect.die("No sales instruction")
    yield* instructionRecordSigned(organisation.actor, {
      instructionId: created.sales,
      signingChannel: "on_premises",
      ownerIsConsumer: true,
      signedAt: IsoDateTime.make(new Date().toISOString()),
      earlyStartWaiver: false,
      evidenceNote: "Signed in branch.",
    })
    const checks = yield* verificationList(organisation.actor, created.sales)
    const check = checks[0]
    if (check === undefined) return yield* Effect.die("No verification was started")
    return { instructionId: created.sales, verificationId: check.id, priced }
  })

const record = (
  actor: StaffActor,
  verificationId: string,
  outcome: {
    readonly identity: "passed" | "refer" | "failed"
    readonly sanctions?: "clear" | "possible_match" | "confirmed_match"
    readonly pepFlag?: boolean
  },
) =>
  verificationRecordManual(actor, {
    verificationId,
    identity: outcome.identity,
    sanctions: outcome.sanctions ?? "clear",
    pepFlag: outcome.pepFlag ?? false,
    evidenceNote: "Documents reviewed in branch.",
  })

const tasksFor = (instructionId: InstructionId) =>
  Effect.gen(function* () {
    const db = yield* Database
    return yield* db.query.tasks.findMany({ where: { instructionId } }).pipe(Effect.orDie)
  })

describe.skipIf(!hasDatabase)(
  "verification services (Postgres; skipped when DATABASE_URL is unset)",
  () => {
    layer(ScenarioServices(), { excludeTestServices: true })("manual checks", (it) => {
      it.effect("refers, retries up to the limit, then allows a manager override", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            const admin = organisation.actor
            const valuer = yield* staffActor(organisation, "valuer2", "valuer")
            const { instructionId, verificationId } = yield* signedInstruction(organisation)

            const referred = yield* record(valuer, verificationId, { identity: "refer" })
            assert.strictEqual(referred.status, "refer")
            assert.isTrue(
              (yield* tasksFor(instructionId)).some((task) => task.title.startsWith("Ask ")),
            )
            const early = yield* failure(
              verificationResolve(admin, {
                verificationId,
                action: "manual_override",
                note: "Too soon.",
              }),
            )
            assert.strictEqual(early?.code, "INVALID_TRANSITION")

            for (const attempt of [2, 3]) {
              const retried = yield* verificationResolve(valuer, {
                verificationId,
                action: "retry",
                note: "Owner sent a clearer photo.",
              })
              assert.strictEqual(retried.status, "pending")
              assert.strictEqual(retried.attempts, attempt)
              yield* record(valuer, verificationId, { identity: "refer" })
            }
            const exhausted = yield* failure(
              verificationResolve(valuer, { verificationId, action: "retry", note: "Again." }),
            )
            assert.strictEqual(exhausted?.code, "INVALID_TRANSITION")
            const notManager = yield* Effect.flip(
              verificationResolve(valuer, {
                verificationId,
                action: "manual_override",
                note: "Accept other evidence.",
              }),
            )
            assert.instanceOf(notManager, Forbidden)

            const overridden = yield* verificationResolve(admin, {
              verificationId,
              action: "manual_override",
              note: "Solicitor certified copy of passport accepted.",
            })
            assert.strictEqual(overridden.status, "manual_override")
            assert.strictEqual(
              overridden.overrideReason,
              "Solicitor certified copy of passport accepted.",
            )
            assert.isNotNull(overridden.expiresOn)

            const cleared = yield* instructionRecordOwnershipVerified(admin, {
              instructionId,
              evidenceNote: "Title register matches.",
            })
            assert.strictEqual(cleared.status, "pre_marketing")
          }),
        ),
      )

      it.effect("routes a politically exposed person to enhanced due diligence", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            const admin = organisation.actor
            const { instructionId, verificationId } = yield* signedInstruction(organisation)
            const edd = yield* record(admin, verificationId, { identity: "passed", pepFlag: true })
            assert.strictEqual(edd.status, "edd_required")
            assert.isTrue(edd.pepFlag)
            assert.isTrue(
              (yield* tasksFor(instructionId)).some((task) =>
                task.title.startsWith("Enhanced due diligence"),
              ),
            )
            const approved = yield* verificationResolve(admin, {
              verificationId,
              action: "approve_edd",
              note: "Source of funds: sale of previous home, completion statement seen.",
            })
            assert.strictEqual(approved.status, "passed")
          }),
        ),
      )

      it.effect("needs a second member of staff when four-eyes is on", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            yield* setBranch(organisation, { manualAmlFourEyes: true })
            const admin = organisation.actor
            const manager = yield* staffActor(organisation, "manager", "manager")
            const { verificationId } = yield* signedInstruction(organisation)
            const first = yield* record(admin, verificationId, { identity: "passed" })
            assert.strictEqual(first.status, "in_progress")
            const same = yield* Effect.flip(record(admin, verificationId, { identity: "passed" }))
            assert.instanceOf(same, Forbidden)
            const mismatch = yield* failure(record(manager, verificationId, { identity: "refer" }))
            assert.strictEqual(mismatch?.code, "INVALID_TRANSITION")
            const confirmed = yield* record(manager, verificationId, { identity: "passed" })
            assert.strictEqual(confirmed.status, "passed")
          }),
        ),
      )

      it.effect("declines and revokes on a confirmed sanctions match without tipping off", () =>
        withScenarioOrganisation((organisation) =>
          Effect.gen(function* () {
            const db = yield* Database
            const admin = organisation.actor
            const officer = yield* staffActor(organisation, "mlro", "manager", [
              "nominated_officer",
            ])
            const { instructionId, verificationId } = yield* signedInstruction(organisation)

            yield* record(admin, verificationId, {
              identity: "passed",
              sanctions: "possible_match",
            })
            const staffView = yield* verificationList(admin, instructionId)
            assert.strictEqual(staffView[0]?.status, "in_progress")
            const officerView = yield* verificationList(officer, instructionId)
            assert.strictEqual(officerView[0]?.status, "sanctions_review")
            const reviews = yield* complianceListSanctionsReviews(officer)
            assert.strictEqual(reviews.length, 1)
            assert.strictEqual(reviews[0]?.instruction.id, instructionId)
            assert.instanceOf(yield* Effect.flip(complianceListSanctionsReviews(admin)), Forbidden)
            assert.instanceOf(
              yield* Effect.flip(
                verificationResolve(admin, { verificationId, action: "decline", note: "No." }),
              ),
              Forbidden,
            )
            const detail = yield* complianceGetVerificationDetail(officer, verificationId)
            assert.strictEqual(detail.sanctions, "possible_match")

            const reviewed = yield* complianceReviewSanctions(officer, {
              verificationId,
              confirmed: true,
              note: "Name, date of birth and nationality match the OFSI list entry.",
            })
            assert.strictEqual(reviewed.status, "failed")

            const instruction = yield* instructionGet(admin, instructionId)
            assert.strictEqual(instruction.status, "revoked")
            assert.strictEqual(instruction.revocationReason, "aml_failed")
            const listing = yield* listingGet(admin, instructionId)
            assert.strictEqual(listing.status, "withdrawn")

            const messages = yield* db.query.outboundMessages
              .findMany({ where: { relatedId: instructionId } })
              .pipe(Effect.orDie)
            assert.strictEqual(messages.length, 1)
            assert.strictEqual(messages[0]?.template, "instruction_declined")
            assert.notMatch(messages[0]?.body ?? "", /sanction|suspicion|money laundering/i)

            const notes = yield* db.query.fileNotes
              .findMany({ where: { entityId: instructionId, kind: "revocation" } })
              .pipe(Effect.orDie)
            assert.strictEqual(notes[0]?.body, NEUTRAL_DECLINE_NOTE)
            const events = yield* db.query.outboxEvents
              .findMany({ where: { organisationId: organisation.organisationId } })
              .pipe(Effect.orDie)
            assert.includeMembers(
              events.filter((event) => event.audience === "restricted").map((event) => event.topic),
              ["compliance.sanctions_review_required", "compliance.sanctions_match_confirmed"],
            )
            assert.isFalse(
              events.some(
                (event) => event.audience === "branch" && event.topic.startsWith("compliance."),
              ),
            )
            const branchAudit = yield* db.query.auditEvents
              .findMany({
                where: { organisationId: organisation.organisationId, restricted: false },
              })
              .pipe(Effect.orDie)
            assert.isFalse(
              branchAudit.some((entry) =>
                /sanction/i.test(`${entry.action} ${entry.detail ?? ""}`),
              ),
            )
          }),
        ),
      )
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
          state: "decided",
          identity: "passed",
          sanctions: "clear",
          pepFlag: false,
          summary: "Document, liveness and face match approved.",
        }),
      verifyWebhook: (request) =>
        request.body.length === 0
          ? Effect.fail(new WebhookRejected({ provider: "didit", reason: "invalid_signature" }))
          : Effect.succeed({
              provider: "didit",
              providerReference: request.body,
              verificationId: null,
              final: true,
            }),
    }

    layer(ScenarioServices([fakeProvider]), { excludeTestServices: true })(
      "provider checks",
      (it) => {
        it.effect("sends the provider link and applies the decision from a webhook", () =>
          withScenarioOrganisation((organisation) =>
            Effect.gen(function* () {
              const db = yield* Database
              const admin = organisation.actor
              const priced = yield* pricedValuation(organisation)
              const created = yield* instruct(organisation, priced, ["sales"])
              if (created.sales === null) return yield* Effect.die("No sales instruction")
              const requested = yield* verificationRequest(admin, {
                instructionId: created.sales,
                partyId: PartyId.make(priced.ownerPartyId),
                subjectRole: "owner",
                provider: "didit",
                channels: ["email"],
              })
              assert.strictEqual(requested.provider, "didit")
              assert.isNotNull(requested.linkUrl)
              const queued = yield* db.query.outboundMessages
                .findMany({ where: { relatedId: requested.id } })
                .pipe(Effect.orDie)
              assert.strictEqual(queued[0]?.template, "verification_link")

              const duplicate = yield* failure(
                verificationRequest(admin, {
                  instructionId: created.sales,
                  partyId: PartyId.make(priced.ownerPartyId),
                  subjectRole: "owner",
                  provider: "didit",
                  channels: [],
                }),
              )
              assert.strictEqual(duplicate?.code, "INVALID_TRANSITION")

              assert.strictEqual(
                yield* processVerificationWebhook({
                  provider: "didit",
                  headers: new Headers(),
                  rawBody: encode(""),
                }),
                "rejected",
              )
              assert.strictEqual(
                yield* processVerificationWebhook({
                  provider: "trustid",
                  headers: new Headers(),
                  rawBody: encode("x"),
                }),
                "not_configured",
              )
              assert.strictEqual(
                yield* processVerificationWebhook({
                  provider: "didit",
                  headers: new Headers(),
                  rawBody: encode(`sess_${requested.id}`),
                }),
                "accepted",
              )
              const [after] = yield* verificationList(admin, created.sales)
              assert.strictEqual(after?.status, "passed")
              assert.isNotNull(after?.expiresOn)
            }),
          ),
        )
      },
    )
  },
)
