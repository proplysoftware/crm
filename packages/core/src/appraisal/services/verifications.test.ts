import { assert, describe, layer } from "@effect/vitest"
import { Deferred, Effect, Fiber } from "effect"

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

const sessionAttempts = new Map<string, number>()
const fetchGates = new Map<
  string,
  { readonly fetching: Deferred.Deferred<void>; readonly proceed: Deferred.Deferred<void> }
>()
const FIRST_ATTEMPT_SUFFIX = "_1"

const retryingProvider: VerificationProvider = {
  name: "didit",
  enabled: true,
  certifiedFor: ["owner_aml"],
  createSession: (subject) =>
    Effect.sync(() => {
      const attempt = (sessionAttempts.get(subject.verificationId) ?? 0) + 1
      sessionAttempts.set(subject.verificationId, attempt)
      return {
        provider: "didit" as const,
        providerReference: `sess_${subject.verificationId}_${attempt}`,
        url: `https://verify.example.test/${subject.verificationId}/${attempt}`,
      }
    }),
  fetchDecision: (providerReference) =>
    Effect.gen(function* () {
      const gate = fetchGates.get(providerReference)
      if (gate !== undefined) {
        fetchGates.delete(providerReference)
        yield* Deferred.succeed(gate.fetching, undefined)
        yield* Deferred.await(gate.proceed)
      }
      const firstAttempt = providerReference.endsWith(FIRST_ATTEMPT_SUFFIX)
      return {
        provider: "didit" as const,
        providerReference,
        state: "decided" as const,
        identity: firstAttempt ? ("refer" as const) : ("passed" as const),
        sanctions: "clear" as const,
        pepFlag: false,
        summary: firstAttempt ? "Document photo was blurred." : "Approved.",
      }
    }),
  verifyWebhook: (request) => {
    const [reference, verificationId] = request.body.split(" ")
    return reference === undefined || reference.length === 0
      ? Effect.fail(new WebhookRejected({ provider: "didit", reason: "invalid_signature" }))
      : Effect.succeed({
          provider: "didit",
          providerReference: reference,
          verificationId: verificationId ?? null,
          attempt: null,
          final: true,
        })
  },
}

const webhook = (reference: string, verificationId: string) =>
  processVerificationWebhook({
    provider: "didit",
    headers: new Headers(),
    rawBody: encode(`${reference} ${verificationId}`),
  })

const guestLinkProvider: VerificationProvider = {
  name: "trustid",
  enabled: true,
  certifiedFor: ["owner_aml", "right_to_rent"],
  createSession: (subject) =>
    Effect.succeed({
      provider: "trustid" as const,
      providerReference: null,
      url: `https://guest.example.test/${subject.verificationId}/${subject.attempt}`,
    }),
  fetchDecision: (providerReference) =>
    Effect.succeed({
      provider: "trustid" as const,
      providerReference,
      state: "decided" as const,
      identity: providerReference.startsWith("old_") ? ("refer" as const) : ("passed" as const),
      sanctions: "clear" as const,
      pepFlag: false,
      summary: providerReference.startsWith("old_") ? "Document photo was blurred." : "Approved.",
    }),
  verifyWebhook: (request) => {
    const [reference, verificationId, attempt] = request.body.split(" ")
    return reference === undefined || reference.length === 0
      ? Effect.fail(new WebhookRejected({ provider: "trustid", reason: "invalid_signature" }))
      : Effect.succeed({
          provider: "trustid",
          providerReference: reference,
          verificationId: verificationId ?? null,
          attempt: attempt === undefined ? null : Number(attempt),
          final: true,
        })
  },
}

const guestLinkWebhook = (reference: string, verificationId: string, attempt: number) =>
  processVerificationWebhook({
    provider: "trustid",
    headers: new Headers(),
    rawBody: encode(`${reference} ${verificationId} ${attempt}`),
  })

const referredProviderCheck = (organisation: TestOrganisation) =>
  Effect.gen(function* () {
    const db = yield* Database
    const priced = yield* pricedValuation(organisation)
    const created = yield* instruct(organisation, priced, ["sales"])
    if (created.sales === null) return yield* Effect.die("No sales instruction")
    const requested = yield* verificationRequest(organisation.actor, {
      instructionId: created.sales,
      partyId: PartyId.make(priced.ownerPartyId),
      subjectRole: "owner",
      provider: "didit",
      channels: [],
    })
    const firstSession = `sess_${requested.id}_1`
    assert.strictEqual(yield* webhook(firstSession, requested.id), "accepted")
    const row = Effect.gen(function* () {
      const found = yield* db.query.verifications
        .findFirst({ where: { id: requested.id } })
        .pipe(Effect.orDie)
      if (found === undefined) return yield* Effect.die("Verification row is missing")
      return found
    })
    assert.strictEqual((yield* row).status, "refer")
    return { verificationId: requested.id, firstSession, row }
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
              attempt: null,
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

    layer(ScenarioServices([retryingProvider]), { excludeTestServices: true })(
      "provider retries",
      (it) => {
        it.effect("ignores a delayed webhook for the session a retry replaced", () =>
          withScenarioOrganisation((organisation) =>
            Effect.gen(function* () {
              const { verificationId, firstSession, row } =
                yield* referredProviderCheck(organisation)
              const retried = yield* verificationResolve(organisation.actor, {
                verificationId,
                action: "retry",
                note: "Owner will try again in better light.",
              })
              assert.strictEqual(retried.status, "pending")
              const secondSession = `sess_${verificationId}_2`
              assert.strictEqual((yield* row).providerSessionId, secondSession)

              assert.strictEqual(yield* webhook(firstSession, verificationId), "accepted")
              const afterStale = yield* row
              assert.strictEqual(afterStale.status, "pending")
              assert.strictEqual(afterStale.providerSessionId, secondSession)

              assert.strictEqual(yield* webhook(secondSession, verificationId), "accepted")
              assert.strictEqual((yield* row).status, "passed")
            }),
          ),
        )

        it.effect("drops a decision fetched for a session replaced while it was in flight", () =>
          withScenarioOrganisation((organisation) =>
            Effect.gen(function* () {
              const { verificationId, firstSession, row } =
                yield* referredProviderCheck(organisation)
              const fetching = yield* Deferred.make<void>()
              const proceed = yield* Deferred.make<void>()
              fetchGates.set(firstSession, { fetching, proceed })
              const late = yield* Effect.forkChild(webhook(firstSession, verificationId))
              yield* Deferred.await(fetching)

              yield* verificationResolve(organisation.actor, {
                verificationId,
                action: "retry",
                note: "Owner will try again in better light.",
              })
              yield* Deferred.succeed(proceed, undefined)
              assert.strictEqual(yield* Fiber.join(late), "accepted")

              const after = yield* row
              assert.strictEqual(after.status, "pending")
              assert.strictEqual(after.providerSessionId, `sess_${verificationId}_2`)
              assert.strictEqual(after.identity, "pending")
            }),
          ),
        )
      },
    )

    layer(ScenarioServices([guestLinkProvider]), { excludeTestServices: true })(
      "guest link retries",
      (it) => {
        it.effect("ignores a late callback for an attempt that a retry replaced", () =>
          withScenarioOrganisation((organisation) =>
            Effect.gen(function* () {
              const db = yield* Database
              const priced = yield* pricedValuation(organisation)
              const created = yield* instruct(organisation, priced, ["sales"])
              if (created.sales === null) return yield* Effect.die("No sales instruction")
              const requested = yield* verificationRequest(organisation.actor, {
                instructionId: created.sales,
                partyId: PartyId.make(priced.ownerPartyId),
                subjectRole: "owner",
                provider: "trustid",
                channels: [],
              })
              const row = Effect.gen(function* () {
                const found = yield* db.query.verifications
                  .findFirst({ where: { id: requested.id } })
                  .pipe(Effect.orDie)
                if (found === undefined) return yield* Effect.die("Verification row is missing")
                return found
              })
              assert.strictEqual(
                yield* guestLinkWebhook("old_container", requested.id, 1),
                "accepted",
              )
              assert.strictEqual((yield* row).status, "refer")

              const retried = yield* verificationResolve(organisation.actor, {
                verificationId: requested.id,
                action: "retry",
                note: "Owner will try again in better light.",
              })
              assert.strictEqual(retried.status, "pending")

              assert.strictEqual(
                yield* guestLinkWebhook("old_container", requested.id, 1),
                "accepted",
              )
              const afterLate = yield* row
              assert.strictEqual(afterLate.status, "pending")
              assert.strictEqual(afterLate.providerSessionId, null)

              assert.strictEqual(
                yield* guestLinkWebhook("new_container", requested.id, 2),
                "accepted",
              )
              assert.strictEqual((yield* row).status, "passed")
            }),
          ),
        )
      },
    )
  },
)
