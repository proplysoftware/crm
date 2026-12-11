import { assert, describe, layer } from "@effect/vitest"
import { Effect, Result } from "effect"
import { OrganisationId } from "@proply/contracts/appraisal"
import type { Access, Booking } from "@proply/contracts/viewing"
import { Database, eq, listings } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { Transaction } from "../platform"
import { HOUR_MS } from "../units"
import { attendance, cancel, confirmParty, custody } from "./access"
import { book, bookFollowOn, reschedule, updateViewing } from "./booking"
import { convertToOffer, recordFeedback, shareFeedback, ViewingLettings } from "./feedback"
import { withViewings, type Fixture } from "./fixtures"
import { issueLink } from "./links"
import { publicViewingGet, publicViewingRespond } from "./public"
import { checkoutMaintenanceKeys, returnMaintenanceKeys } from "./keys"
import { desk, getViewing, listFollowUps, listingSummary } from "./queries"

const vacant: Access = {
  occupantType: "vacant",
  accessMethod: "key_holder",
  keySetId: null,
  viewingArrangements: "accompanied",
  occupantNoticeRequiredHours: 24,
}
const time = (hours: number) => new Date(Date.now() + hours * HOUR_MS).toISOString()
const booking = (f: Fixture, hours = -2): Booking => ({
  listingId: f.sale.id,
  applicantPartyId: f.applicantPartyId,
  startAt: time(hours),
  endAt: time(hours + 1),
  backdated: hours < 0,
  access: vacant,
})
const confirm = (f: Fixture, id: string) =>
  Effect.gen(function* () {
    yield* confirmParty(f.actor, { viewingId: id, action: "agent" })
    return yield* confirmParty(f.actor, { viewingId: id, action: "applicant" })
  })
const attend = (f: Fixture, b: Booking) =>
  Effect.gen(function* () {
    const v = yield* book(f.actor, b)
    yield* confirm(f, v.id)
    return yield* attendance(f.actor, { viewingId: v.id }, true)
  })
const sales = {
  listingKind: "sale",
  currencyCode: "GBP",
  amountPence: 48500000,
  fundingType: "cash",
} as const
const neverLet = ViewingLettings.of({ create: () => Effect.die("A sale must not call lettings") })
describe.skipIf(!hasDatabase)("viewing workflow", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("listing lifecycle", (test) => {
    test.effect("keeps applicant, tenant and owner links scoped, revocable and privacy safe", () =>
      withViewings((f) =>
        Effect.gen(function* () {
          const { actor } = f,
            db = yield* Database
          const v = yield* book(actor, booking(f)),
            viewingId = v.id
          const link = (role: "applicant" | "report" | "feedback") =>
            issueLink(actor, { viewingId, role }).pipe(
              Effect.map((r) => r.url?.split("/").at(-1) ?? ""),
            )
          const old = yield* link("applicant"),
            token = yield* link("applicant")
          yield* Effect.flip(publicViewingGet(old))
          yield* Effect.flip(publicViewingRespond(token, { action: "refuse_access" }))
          yield* Effect.flip(
            publicViewingRespond(token, {
              action: "submit_feedback",
              feedback: { overallRating: "okay" },
            }),
          )
          yield* publicViewingRespond(token, { action: "confirm" })
          yield* confirmParty(actor, { viewingId, action: "agent" })
          yield* attendance(actor, { viewingId }, true)
          yield* Effect.flip(publicViewingGet(token))
          const feedback = yield* link("feedback")
          yield* publicViewingRespond(feedback, {
            action: "submit_feedback",
            feedback: { applicantComments: "Private comment", pricePerception: "overpriced" },
          })
          yield* Effect.flip(
            publicViewingRespond(feedback, {
              action: "submit_feedback",
              feedback: { pricePerception: "fair" },
            }),
          )
          yield* recordFeedback(actor, {
            viewingId,
            outcome: "not_interested",
            feedback: { internalNotes: "Private note" },
          })
          yield* Effect.flip(link("report"))
          yield* shareFeedback(actor, { viewingId, vendorSafeSummary: "Consider the asking price" })
          const owner = yield* link("report")
          const report = yield* publicViewingGet(owner)
          assert.equal(report.report?.pricePerception, "overpriced")
          for (const value of ["Private", f.applicantPartyId, "internalNotes", "applicantComments"])
            assert.notInclude(JSON.stringify(report), value)
          yield* publicViewingGet(owner)
          assert.lengthOf(
            yield* db.query.auditEvents.findMany({
              where: { entityId: viewingId, action: "viewing.owner_report_viewed" },
            }),
            1,
          )
          yield* Effect.flip(publicViewingRespond(owner, { action: "cancel", reason: "Stop" }))
          yield* issueLink(actor, { role: "report", viewingId, revoke: true })
          yield* Effect.flip(publicViewingGet(owner))
        }),
      ),
    )
    test.effect("enforces the visit date, written waiver and refusal even after confirmation", () =>
      withViewings((f) =>
        Effect.gen(function* () {
          yield* f.occupy
          const { actor } = f
          const v = yield* book(actor, {
            ...booking(f, 6),
            access: {
              ...vacant,
              occupantType: "tenants",
              accessMethod: "office_keys",
              keySetId: f.keySetId,
            },
          })
          const viewingId = v.id
          yield* confirmParty(actor, {
            viewingId,
            action: "serve_occupant_notice",
            noticeChannel: "hand_delivered",
            evidence: "Signed",
          })
          yield* confirm(f, viewingId)
          const token =
            (yield* issueLink(actor, { viewingId, role: "tenant", partyId: f.tenant })).url
              ?.split("/")
              .at(-1) ?? ""
          assert.isTrue((yield* publicViewingGet(token)).shortNotice)
          yield* Effect.flip(
            publicViewingRespond(token, {
              action: "confirm",
              occupantAccessMode: "permission_to_use_keys",
            }),
          )
          yield* publicViewingRespond(token, {
            action: "confirm",
            occupantAccessMode: "permission_to_use_keys",
            waiveNotice: true,
          })
          assert.equal((yield* getViewing(actor, { viewingId })).status, "confirmed")
          yield* publicViewingRespond(token, { action: "refuse_access" })
          yield* Effect.flip(
            custody(
              actor,
              { viewingId, keySetId: f.keySetId, expectedReturnAt: time(10) },
              "checkout",
            ),
          )
          assert.equal((yield* getViewing(actor, { viewingId })).cancelledBy, "tenant")
        }),
      ),
    )
    test.effect("preserves the exact four-week rent, trusted identity and replay boundary", () =>
      withViewings((f) =>
        Effect.gen(function* () {
          const v = yield* attend(f, { ...booking(f), listingId: f.letting.id })
          let calls = 0
          const convert = convertToOffer(f.actor, {
            viewingId: v.id,
            terms: {
              listingKind: "letting",
              rentAmountPence: "100001",
              desiredMoveInDate: "2027-01-01",
              termMonths: null,
              conditions: null,
              pets: false,
              smokers: false,
              roomId: null,
            },
          }).pipe(
            Effect.provideService(
              ViewingLettings,
              ViewingLettings.of({
                create: (_actor, input) =>
                  Effect.sync(() => {
                    calls++
                    assert.equal(input.rentAmountPence, 100001n)
                    assert.equal(input.applicantPartyId, f.applicantPartyId)
                    assert.equal(input.listingId, f.letting.id)
                    assert.equal(input.organisationId, f.organisationId)
                    return { offerId: "lettings-offer" }
                  }),
              }),
            ),
          )
          assert.deepEqual(yield* convert, yield* convert)
          assert.equal(calls, 1)
        }),
      ),
    )
    test.effect(
      "converts exactly once through real sales, with outer rollback and denied replay",
      () =>
        withViewings((f) =>
          Effect.gen(function* () {
            const { actor } = f,
              db = yield* Database,
              tx = yield* Transaction
            const v = yield* attend(f, booking(f))
            const input = { viewingId: v.id, terms: sales, version: v.version }
            const convert = convertToOffer(actor, input)
            yield* Effect.flip(
              convertToOffer(actor, { ...input, terms: { ...sales, currencyCode: "ZZZ" } }),
            )
            yield* Effect.flip(convertToOffer({ ...actor, role: "valuer" }, input))
            yield* Effect.flip(tx.run(convert.pipe(Effect.andThen(Effect.fail("stop")))))
            const offers = db.query.salesOffers.findMany({ where: { viewingId: v.id } })
            const events = db.query.outboxEvents.findMany({
              where: { entityId: v.id, topic: "viewing.converted_to_offer" },
            })
            assert.lengthOf(yield* offers, 0)
            assert.lengthOf(yield* events, 0)
            assert.isNull((yield* getViewing(actor, input)).convertedOfferId)
            const [a, b] = yield* Effect.all([convert, convert], { concurrency: 2 })
            assert.deepEqual(a, b)
            assert.equal((yield* offers)[0]?.id, a.offerId)
            assert.lengthOf(yield* offers, 1)
            assert.lengthOf(yield* events, 1)
            assert.equal((yield* getViewing(actor, input)).outcome, "made_offer")
            yield* Effect.flip(
              convertToOffer(actor, { ...input, terms: { ...sales, amountPence: 50000000 } }),
            )
            yield* Effect.flip(convertToOffer({ ...actor, branchIds: [] }, input))
            yield* Effect.flip(
              convertToOffer({ ...actor, organisationId: OrganisationId.make("other") }, input),
            )
            yield* Effect.flip(
              updateViewing(actor, { viewingId: v.id, correctionReason: "Wrong appointment" }),
            )
            assert.equal((yield* listingSummary(actor, { listingId: f.sale.id })).offersCount, 1)
            assert.equal(
              (yield* listingSummary(actor, { listingId: f.letting.id })).attendedCount,
              0,
            )
          }).pipe(Effect.provideService(ViewingLettings, neverLet)),
        ),
    )
    test.effect("honours market and overlap guards and rolls back failed demand", () =>
      withViewings((f) =>
        Effect.gen(function* () {
          const db = yield* Database,
            { actor } = f
          assert.lengthOf((yield* desk(actor, {})).listings, 2)
          const b = booking(f, 6)
          yield* db.update(listings).set({ status: "sold_stc" }).where(eq(listings.id, f.sale.id))
          yield* Effect.flip(book(actor, b))
          const override = {
            ...b,
            overrideListingGuard: true,
            overrideReason: "backup_buyer_interest" as const,
          }
          yield* Effect.flip(book(actor, { ...override, qualification: { kind: "renting" } }))
          assert.lengthOf(
            yield* db.query.diaryEvents.findMany({ where: { propertyId: f.propertyId } }),
            0,
          )
          const held = yield* book(actor, { ...override, provisional: true })
          assert.equal(held.status, "provisional")
          yield* Effect.flip(book(actor, { ...b, listingId: f.letting.id }))
          yield* Effect.flip(updateViewing(actor, { viewingId: held.id, provisional: false }))
          yield* updateViewing(actor, {
            viewingId: held.id,
            provisional: false,
            overrideListingGuard: true,
            overrideReason: "other",
          })
          yield* db.update(listings).set({ status: "completed" }).where(eq(listings.id, f.sale.id))
          yield* Effect.flip(book(actor, { ...override, acknowledgeOverlaps: true }))
          assert.lengthOf(yield* db.query.viewings.findMany({ where: { listingId: f.sale.id } }), 1)
        }),
      ),
    )
    test.effect(
      "isolates a follow-on, clears and reopens the queue and preserves a curated report",
      () =>
        withViewings((f) =>
          Effect.gen(function* () {
            const { actor } = f,
              db = yield* Database
            const v = yield* attend(f, booking(f)),
              target = { viewingId: v.id }
            const queue = listFollowUps(actor, {})
            assert.lengthOf(yield* queue, 1)
            yield* recordFeedback(actor, {
              ...target,
              outcome: "under_consideration",
              feedback: {
                internalNotes: "private",
                applicantComments: "private",
                pricePerception: "fair",
              },
            })
            assert.lengthOf(yield* queue, 0)
            yield* recordFeedback(actor, { ...target, outcome: "awaiting_follow_up", feedback: {} })
            assert.lengthOf(yield* queue, 1)
            yield* shareFeedback(actor, { ...target, vendorSafeSummary: "Liked the kitchen" })
            const feedback = yield* db.query.viewingFeedback.findFirst({ where: target })
            assert.notInclude(JSON.stringify(feedback?.ownerReport), "private")
            const child = yield* bookFollowOn(actor, {
              ...target,
              startAt: time(8),
              endAt: time(9),
              access: vacant,
            })
            assert.equal(child.parentViewingId, v.id)
            assert.equal(child.applicantPartyId, v.applicantPartyId)
            assert.lengthOf(yield* queue, 0)
          }),
        ),
    )
    test.effect("scopes block capacity, cancellation and shared diary event", () =>
      withViewings((f) =>
        Effect.gen(function* () {
          const { actor } = f
          const b = booking(f, 3)
          const v = yield* book(actor, { ...b, viewingMode: "block_slot", siteEndAt: time(6) })
          const second = {
            listingId: b.listingId,
            startAt: time(4.5),
            endAt: time(5.5),
            siteVisitId: v.diaryEventId,
            applicantPartyId: f.tenant,
          }
          const other = yield* book(actor, second)
          yield* Effect.flip(book(actor, second))
          const cancelOne = {
            scope: "single_slot",
            cancelledBy: "applicant",
            cancellationReason: "Unavailable",
          } as const
          yield* cancel(actor, { ...cancelOne, viewingId: v.id })
          const db = yield* Database
          const diary = db.query.diaryEvents.findFirst({ where: { id: v.diaryEventId } })
          assert.equal((yield* diary)?.status, "unconfirmed")
          yield* cancel(actor, { ...cancelOne, viewingId: other.id })
          assert.equal((yield* diary)?.status, "cancelled")
        }),
      ),
    )
    test.effect("checks sitting tenant access, shared key races, loss and changes to notice", () =>
      withViewings((f) =>
        Effect.gen(function* () {
          const { actor } = f
          yield* f.occupy
          const b = booking(f, 72)
          yield* Effect.flip(book(actor, b))
          const v = yield* book(actor, {
            ...b,
            access: {
              ...vacant,
              occupantType: "tenants",
              accessMethod: "office_keys",
              keySetId: f.keySetId,
            },
          })
          const target = { viewingId: v.id },
            keys = { ...target, keySetId: f.keySetId, expectedReturnAt: time(96) }
          assert.equal(v.status, "awaiting_tenant_notice")
          const notice = confirmParty(actor, {
            ...target,
            action: "serve_occupant_notice",
            noticeChannel: "post",
            evidence: "Delivery receipt",
          })
          yield* notice
          yield* confirm(f, v.id)
          yield* Effect.flip(confirmParty(actor, { ...target, action: "owner" }))
          yield* Effect.flip(custody(actor, keys, "checkout"))
          const access = confirmParty(actor, {
            ...target,
            action: "tenant",
            partyId: f.tenant,
            evidence: "Signed reply",
            occupantAccessMode: "permission_to_use_keys",
          })
          assert.equal((yield* access).status, "confirmed")
          const moved = yield* reschedule(actor, {
            ...target,
            newStartAt: time(84),
            newEndAt: time(85),
            rescheduleReason: "Changed time",
          })
          assert.isNull(moved.occupantNoticeSentAt)
          assert.isFalse(moved.applicantConfirmed)
          yield* notice
          yield* confirm(f, v.id)
          yield* access
          const work = {
            keySetId: f.keySetId,
            propertyId: f.propertyId,
            blockId: null,
            branchId: f.branchId,
            workOrderId: "job",
            contractorId: "supplier",
          }
          const [a, both] = yield* Effect.all(
            [
              Effect.result(custody(actor, keys, "checkout")),
              Effect.result(checkoutMaintenanceKeys(actor, work)),
            ],
            { concurrency: 2 },
          )
          assert.notEqual(Result.isSuccess(a), Result.isSuccess(both))
          if (Result.isSuccess(a)) yield* custody(actor, { ...keys, incidentNotes: "Lost" }, "lost")
          else yield* returnMaintenanceKeys(actor, { ...work, lost: true, reason: "Lost" })
          yield* Effect.flip(custody(actor, keys, "checkout"))
          yield* Effect.flip(checkoutMaintenanceKeys(actor, work))
          assert.equal((yield* getViewing(actor, target)).accessBlockedReason, "key_set_lost")
        }),
      ),
    )
  })
})
