import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"

import {
  NotFound,
  type OwnerQuestionnaire,
  Postcode,
  PublicToken,
} from "@proply/contracts/appraisal"
import { Database } from "@proply/db"

import { emptyVisit } from "../domain"
import {
  packGet,
  packRevoke,
  packSend,
  publicPackGet,
  publicPackRequestRebook,
  publicPackSubmitQuestionnaire,
  publicPackTrackSection,
} from "./packs"
import { lockValuationRow } from "./read-models"
import {
  conflictOf,
  contendWithLock,
  preconditionOf,
  tokenInactiveOf,
  hasDatabase,
  ServicesTest,
  slotFrom,
  type TestOrganisation,
  withOrganisation,
} from "./test-fixtures"
import {
  valuationBook,
  type ValuationBookInput,
  valuationCancel,
  valuationConfirm,
} from "./valuations"
import { valuationGetVisit, valuationSaveVisit } from "./visits"

const bookInput = (
  organisation: TestOrganisation,
  overrides: Partial<ValuationBookInput> = {},
): ValuationBookInput => ({
  branchId: organisation.branchId,
  brandId: organisation.brandId,
  propertyId: null,
  newProperty: {
    address: {
      line1: "4 Pack Lane",
      line2: null,
      town: "London",
      county: null,
      postcode: Postcode.make("N1 0PN"),
      uprn: null,
    },
    propertyType: "flat",
    bedrooms: 2,
    tenure: "leasehold",
  },
  owners: [
    {
      existingPartyId: null,
      kind: "person",
      displayName: "Priya Owner",
      email: "priya@example.test",
      phone: null,
      marketingConsent: true,
      sharePercent: null,
      role: "owner",
    },
  ],
  valuationType: "sales",
  provisional: false,
  slot: slotFrom(72, organisation.valuerId),
  lettingsValuerUserId: null,
  leadSource: "website",
  moveReason: null,
  desiredMoveTimeframe: null,
  acknowledgeDuplicates: true,
  ...overrides,
})

const answers: OwnerQuestionnaire = {
  moveReason: "downsizing",
  timeframe: "Within three months",
  improvements: [{ item: "New boiler", year: 2023, costPence: null, guaranteeHeld: true }],
  knownIssues: null,
  hopedFigurePence: null,
  otherAgentsVisiting: null,
  bestContactTimes: "Evenings",
  onwardPosition: "looking",
  tenure: "leasehold",
  leaseYearsRemaining: 95,
  occupancy: null,
  furnishing: null,
  gasSupply: null,
  gasSafetyCertificate: null,
  eicr: null,
  epcHeld: null,
  alarmsFitted: null,
  licenceHeld: null,
  mortgageConsentToLet: null,
  leaseSublet: null,
  residence: null,
}

const ownerActsDuringCancellation = <A, E, R>(
  organisation: TestOrganisation,
  slotOffsetHours: number,
  ownerAction: (token: string) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const { actor } = organisation
    const booked = yield* valuationBook(
      actor,
      bookInput(organisation, { slot: slotFrom(slotOffsetHours, organisation.valuerId) }),
    )
    const pack = yield* packSend(actor, {
      valuationId: booked.id,
      channels: ["copy_link"],
      refreshData: false,
    })
    const { held, contended } = yield* contendWithLock({
      hold: lockValuationRow(organisation.organisationId, booked.id).pipe(Effect.orDie),
      whileHeld: valuationCancel(actor, {
        valuationId: booked.id,
        expectedVersion: booked.version,
        reason: "The owner sold privately.",
        ownerCancelledLate: false,
      }),
      contender: Effect.flip(ownerAction(pack.token)),
    })
    assert.strictEqual(held.appointmentStatus, "cancelled")
    return { valuationId: booked.id, rejection: tokenInactiveOf(contended) }
  })

describe.skipIf(!hasDatabase)(
  "pack services (Postgres; skipped when DATABASE_URL is unset)",
  () => {
    layer(ServicesTest, { excludeTestServices: true })("packs", (it) => {
      it.effect("blocks unsendable packs, versions resends, and redirects superseded tokens", () =>
        withOrganisation((organisation) =>
          Effect.gen(function* () {
            const { actor } = organisation
            const provisional = yield* valuationBook(
              actor,
              bookInput(organisation, { provisional: true }),
            )
            const blocked = yield* Effect.flip(
              packSend(actor, {
                valuationId: provisional.id,
                channels: ["copy_link"],
                refreshData: false,
              }),
            )
            assert.strictEqual(preconditionOf(blocked)?.code, "PACK_NOT_SENDABLE")
            assert.include(preconditionOf(blocked)?.details ?? [], "provisional")

            const past = yield* valuationBook(
              actor,
              bookInput(organisation, { slot: slotFrom(-3, organisation.valuerId) }),
            )
            const passed = yield* Effect.flip(
              packSend(actor, {
                valuationId: past.id,
                channels: ["copy_link"],
                refreshData: false,
              }),
            )
            assert.include(preconditionOf(passed)?.details ?? [], "visit_passed")

            const confirmed = yield* valuationConfirm(actor, provisional.id, provisional.version)
            assert.strictEqual(confirmed.packStatus, null)
            const first = yield* packSend(actor, {
              valuationId: provisional.id,
              channels: ["email", "copy_link"],
              refreshData: false,
            })
            assert.strictEqual(first.version, 1)
            assert.strictEqual(first.status, "sent")
            assert.deepStrictEqual(first.channels, ["email", "copy_link"])
            assert.strictEqual(first.snapshot.ownerName, "Priya Owner")
            assert.include(first.snapshot.blocks, "appointment")
            assert.include(first.snapshot.blocks, "valuer")
            assert.notInclude(first.snapshot.blocks, "track_record")

            const resent = yield* packSend(actor, {
              valuationId: provisional.id,
              channels: ["copy_link"],
              refreshData: false,
            })
            assert.strictEqual(resent.id, first.id)

            const second = yield* packSend(actor, {
              valuationId: provisional.id,
              channels: ["copy_link"],
              refreshData: true,
            })
            assert.strictEqual(second.version, 2)
            const redirected = yield* Effect.flip(publicPackGet(first.token))
            assert.isNotNull(tokenInactiveOf(redirected))
            assert.strictEqual(tokenInactiveOf(redirected)?.redirectToken, second.token)

            const viewed = yield* publicPackGet(second.token)
            assert.strictEqual(viewed.status, "viewed")
            assert.isFalse(viewed.appointmentCancelled)
            yield* publicPackTrackSection(second.token, "valuer")
            yield* publicPackTrackSection(second.token, "valuer")
            const staffView = yield* packGet(actor, provisional.id)
            assert.strictEqual(staffView?.viewCount, 1)
            assert.deepStrictEqual(staffView?.sectionsViewed, ["valuer"])
            assert.isNotNull(staffView?.firstViewedAt)

            const revoked = yield* packRevoke(actor, provisional.id, "Sent to the wrong person")
            assert.strictEqual(revoked.status, "revoked")
            const gone = yield* Effect.flip(publicPackGet(second.token))
            assert.strictEqual(tokenInactiveOf(gone)?.branchPhone, "020 7946 0000")
            const unknown = yield* Effect.flip(publicPackGet(PublicToken.make("tok_missing")))
            assert.instanceOf(unknown, NotFound)

            const db = yield* Database
            const packMessages = yield* db.query.outboundMessages
              .findMany({
                where: {
                  organisationId: organisation.organisationId,
                  template: "pre_valuation_pack",
                },
              })
              .pipe(Effect.orDie)
            assert.strictEqual(packMessages.length, 1)
            assert.strictEqual(packMessages[0]?.status, "sent")
          }),
        ),
      )

      it.effect("sends the pack automatically when the branch setting is on", () =>
        withOrganisation(
          (organisation) =>
            Effect.gen(function* () {
              const booked = yield* valuationBook(organisation.actor, bookInput(organisation))
              assert.strictEqual(booked.packStatus, "sent")
              const pack = yield* packGet(organisation.actor, booked.id)
              assert.strictEqual(pack?.version, 1)
            }),
          { autoSendPack: true },
        ),
      )

      it.effect("merges questionnaire answers without overwriting staff facts", () =>
        withOrganisation((organisation) =>
          Effect.gen(function* () {
            const { actor } = organisation
            const booked = yield* valuationBook(actor, bookInput(organisation))
            const pack = yield* packSend(actor, {
              valuationId: booked.id,
              channels: ["copy_link"],
              refreshData: false,
            })

            const blank = yield* valuationGetVisit(actor, booked.id)
            assert.strictEqual(blank.version, 0)
            const saved = yield* valuationSaveVisit(actor, booked.id, 0, {
              ...emptyVisit(),
              moveReason: { value: "relocating", provenance: "valuer_confirmed" },
            })
            assert.strictEqual(saved.version, 1)

            const engaged = yield* publicPackSubmitQuestionnaire(pack.token, answers, ["lease.pdf"])
            assert.strictEqual(engaged.status, "engaged")
            assert.isTrue(engaged.questionnaireCompleted)

            const merged = yield* valuationGetVisit(actor, booked.id)
            assert.strictEqual(merged.version, 2)
            assert.deepStrictEqual(merged.moveReason, {
              value: "relocating",
              provenance: "valuer_confirmed",
            })
            assert.deepStrictEqual(merged.timeframe, {
              value: "Within three months",
              provenance: "owner_stated",
            })
            assert.deepStrictEqual(merged.leaseYearsRemaining, {
              value: 95,
              provenance: "owner_stated",
            })
            assert.strictEqual(merged.improvements.length, 1)

            const stale = yield* Effect.flip(valuationSaveVisit(actor, booked.id, 1, emptyVisit()))
            assert.strictEqual(conflictOf(stale)?.code, "VISIT_VERSION_CONFLICT")

            yield* publicPackRequestRebook(pack.token, "Weekday mornings")
            const db = yield* Database
            const tasks = yield* db.query.tasks
              .findMany({ where: { valuationId: booked.id } })
              .pipe(Effect.orDie)
            assert.isTrue(tasks.some((task) => task.kind === "review_owner_answers"))
            const rebook = tasks.find((task) => task.kind === "rebook")
            assert.strictEqual(rebook?.detail, "Weekday mornings")
            const stored = yield* packGet(actor, booked.id)
            assert.deepStrictEqual(stored?.uploadedDocumentNames, ["lease.pdf"])
          }),
        ),
      )

      it.effect("queues a questionnaire behind a cancellation instead of deadlocking", () =>
        withOrganisation((organisation) =>
          Effect.gen(function* () {
            const { valuationId, rejection } = yield* ownerActsDuringCancellation(
              organisation,
              96,
              (token) => publicPackSubmitQuestionnaire(token, answers, ["lease.pdf"]),
            )
            assert.isNotNull(rejection)
            const visit = yield* valuationGetVisit(organisation.actor, valuationId)
            assert.strictEqual(visit.version, 0)
            const pack = yield* packGet(organisation.actor, valuationId)
            assert.strictEqual(pack?.status, "revoked")
            assert.isNull(pack?.questionnaireCompletedAt)
          }),
        ),
      )

      it.effect("locks the valuation before the pack on every public pack write", () =>
        withOrganisation((organisation) =>
          Effect.gen(function* () {
            const rebook = yield* ownerActsDuringCancellation(organisation, 100, (token) =>
              publicPackRequestRebook(token, "Weekday mornings"),
            )
            assert.isNotNull(rebook.rejection)
            const track = yield* ownerActsDuringCancellation(organisation, 104, (token) =>
              publicPackTrackSection(token, "valuer"),
            )
            assert.isNotNull(track.rejection)
            const view = yield* ownerActsDuringCancellation(organisation, 108, publicPackGet)
            assert.isNotNull(view.rejection)
          }),
        ),
      )
    })
  },
)
