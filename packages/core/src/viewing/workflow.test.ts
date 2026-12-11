import { assert, describe, layer } from "@effect/vitest"
import { Effect, Result, Schema } from "effect"
import { OrganisationId, BranchId, MaterialInfoPartA, UserId } from "@proply/contracts/appraisal"
import { PublicAction, type Access, type Booking } from "@proply/contracts/viewing"
import {
  branches,
  Database,
  diaryEvents,
  eq,
  keySets,
  listings,
  properties,
  tenancies,
} from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { checkAllocation } from "../maintenance/domain"
import { intakeMaintenance } from "../maintenance/intake"
import { readIssue } from "../maintenance/store"
import { Transaction } from "../platform"
import { ensureOpen, loadMarket } from "./state"
import { londonDate } from "../appraisal/domain"
import { HOUR_MS } from "../units"
import { attendance, cancel, confirmParty, custody } from "./access"
import { book, bookFollowOn, reschedule, updateViewing } from "./booking"
import { convertToOffer, recordFeedback, shareFeedback } from "./feedback"
import { withViewings, type Fixture } from "./fixtures"
import { makeRaiseLocksmith, type LocksmithRequest } from "./locksmith"
import { issueLink } from "./links"
import { publicViewingGet, publicViewingRespond } from "./public"
import { checkoutMaintenanceKeys, returnMaintenanceKeys } from "./keys"
import { desk, getViewing, listDiary, listFollowUps, listingSummary } from "./queries"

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
          assert.isNull((yield* publicViewingGet(token)).calendar)
          yield* publicViewingRespond(token, { action: "confirm" })
          yield* confirmParty(actor, { viewingId, action: "agent" })
          const invite = (yield* publicViewingGet(token)).calendar
          assert.isOk(invite)
          assert.notInclude(JSON.stringify(invite), token)
          yield* attendance(actor, { viewingId }, true)
          yield* Effect.flip(publicViewingGet(token))
          const feedback = yield* link("feedback")
          assert.isFalse(
            Schema.is(PublicAction)({
              action: "submit_feedback",
              feedback: { objections: ["private contact detail"] },
            }),
          )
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
          yield* shareFeedback(actor, {
            viewingId,
            vendorSafeSummary: "Consider the asking price",
            includeMarketing: true,
          })
          const owner = yield* link("report")
          const report = yield* publicViewingGet(owner)
          assert.equal(report.report?.pricePerception, "overpriced")
          assert.equal(report.report?.marketing?.uniqueAttendedApplicants, 1)
          assert.isNull(report.calendar)
          assert.notInclude(JSON.stringify(report), f.sale.id)
          yield* Effect.flip(
            recordFeedback(actor, {
              viewingId,
              outcome: "not_interested",
              feedback: { vendorSafeSummary: "Changed" },
            }),
          )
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
          const db = yield* Database
          const material = yield* Schema.decodeUnknownEffect(MaterialInfoPartA)(
            f.letting.materialInfo,
          )
          yield* db
            .update(listings)
            .set({
              pricePence: 100001,
              materialInfo: { ...material, rentFrequency: "four_weekly", priceOrRentPence: 100001 },
            })
            .where(eq(listings.id, f.letting.id))
          const terms = {
            listingKind: "letting",
            rentAmountPence: "100001",
            desiredMoveInDate: londonDate(new Date()),
            termMonths: null,
            conditions: null,
            pets: false,
            smokers: false,
            roomId: null,
          } as const
          const input = { viewingId: v.id, terms }
          const convert = convertToOffer(f.actor, input)
          const offers = db.query.lettingsOffers.findMany({ where: { viewingId: v.id } })
          yield* Effect.flip(
            convertToOffer(f.actor, { ...input, terms: { ...terms, rentAmountPence: "100002" } }),
          )
          yield* Effect.flip(convertToOffer({ ...f.actor, branchIds: [] }, input))
          assert.isEmpty(yield* offers)
          assert.isNull((yield* getViewing(f.actor, input)).convertedOfferId)
          const tx = yield* Transaction
          yield* Effect.flip(tx.run(convert.pipe(Effect.andThen(Effect.fail("rollback")))))
          const events = db.query.outboxEvents.findMany({
            where: { entityId: v.id, topic: "viewing.converted_to_offer" },
          })
          assert.isEmpty(yield* offers)
          assert.isEmpty(yield* events)
          assert.isNull((yield* getViewing(f.actor, input)).convertedOfferId)
          const [first, replay] = yield* Effect.all([convert, convert], { concurrency: 2 })
          assert.deepEqual(first, replay)
          assert.lengthOf(yield* events, 1)
          yield* Effect.flip(
            convertToOffer({ ...f.actor, organisationId: OrganisationId.make("other") }, input),
          )
          const rows = yield* offers
          assert.lengthOf(rows, 1)
          assert.equal(rows[0]?.id, first.offerId)
          assert.equal(rows[0]?.rentPence, 100001n)
          assert.equal(rows[0]?.rentFrequencyCount, 4)
          assert.equal(rows[0]?.rentFrequencyUnit, "weekly")
          assert.equal(rows[0]?.applicantPartyId, f.applicantPartyId)
          assert.equal(rows[0]?.branchId, f.branchId)
          yield* Effect.flip(convertToOffer(f.actor, { ...input, terms: { ...terms, pets: true } }))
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
          }),
        ),
    )
    test.effect(
      "rejects a changed tenancy and property hold on reschedule without moving the visit",
      () =>
        withViewings((f) =>
          Effect.gen(function* () {
            const db = yield* Database
            const { actor } = f
            const listingId = f.sale.id
            const v = yield* book(actor, booking(f, 4))
            const move = {
              viewingId: v.id,
              newStartAt: time(72),
              newEndAt: time(73),
              rescheduleReason: "New date",
            }
            yield* f.occupy
            const otherBranch = BranchId.make("br_b_" + f.organisationId)
            yield* db.insert(branches).values({
              id: otherBranch,
              organisationId: f.organisationId,
              name: "Property management",
              phone: "020 7946 0000",
              email: "service@example.test",
            })
            yield* db
              .update(tenancies)
              .set({ branchId: otherBranch, startDate: londonDate(new Date(time(48))) })
              .where(eq(tenancies.id, f.tenancyId))
            const denial = yield* Effect.flip(reschedule(actor, move))
            assert.equal(denial["_tag"], "Forbidden")
            assert.notInclude(JSON.stringify(denial), f.tenant)
            const multi = { ...actor, branchIds: [...actor.branchIds, otherBranch] }
            const result = yield* Effect.flip(reschedule(multi, move))
            assert.equal(result["_tag"], "ViewingError")
            yield* Effect.flip(book(multi, booking(f, 72)))
            const beforeMove = yield* getViewing(actor, move)
            assert.equal(beforeMove.startAt, v.startAt)
            assert.equal(beforeMove.version, v.version)
            const earlier = { ...move, newStartAt: time(8), newEndAt: time(9) }
            const market = yield* loadMarket(f.organisationId, listingId, actor, false)
            assert.equal(
              (yield* Effect.flip(ensureOpen({ ...market, hold: true }))).code,
              "DECANT_HOLD",
            )
            yield* db
              .update(properties)
              .set({ decantHold: true })
              .where(eq(properties.id, f.propertyId))
            for (const rejected of [reschedule(actor, earlier), book(actor, booking(f, 16))]) {
              const err = yield* Effect.flip(rejected)
              assert.equal(err["_tag"] === "ViewingError" && err.code, "DECANT_HOLD")
            }
            assert.equal((yield* getViewing(actor, move)).version, v.version)
            yield* db
              .update(properties)
              .set({ decantHold: false })
              .where(eq(properties.id, f.propertyId))
            const moved = yield* reschedule(actor, earlier)
            assert.equal(moved.startAt, earlier.newStartAt)
          }),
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
    test.effect(
      "keeps loss permanent and raises one agency repair after spare reassignment without dispatch",
      () =>
        withViewings((f) =>
          Effect.gen(function* () {
            const { actor } = f
            const v = yield* book(actor, {
              ...booking(f, 6),
              access: { ...vacant, accessMethod: "office_keys", keySetId: f.keySetId },
            })
            const target = { viewingId: v.id, keySetId: f.keySetId }
            const calls: LocksmithRequest[] = []
            const repair = makeRaiseLocksmith((staff, request) => {
              calls.push(request)
              return intakeMaintenance(staff, request)
            })
            yield* Effect.flip(repair(actor, target))
            yield* confirm(f, v.id)
            yield* custody(actor, { ...target, expectedReturnAt: time(10) }, "checkout")
            yield* custody(actor, { ...target, incidentNotes: "Private detail" }, "lost")
            yield* Effect.flip(repair({ ...actor, branchIds: [] }, target))
            yield* Effect.flip(
              repair({ ...actor, role: "negotiator", permissions: ["read:viewings"] }, target),
            )
            yield* Effect.flip(
              repair({ ...actor, role: "negotiator", permissions: ["write:keys"] }, target),
            )
            yield* Effect.flip(
              repair({ ...actor, organisationId: OrganisationId.make("other") }, target),
            )
            yield* Effect.flip(repair(actor, { ...target, keySetId: "other" }))
            const other = yield* book(actor, booking(f, 15))
            yield* Effect.flip(repair(actor, { ...target, viewingId: other.id }))
            assert.isEmpty(calls)
            const fail = makeRaiseLocksmith(() => Effect.fail("Disconnected"))
            yield* Effect.flip(fail(actor, target))
            yield* Effect.flip(
              makeRaiseLocksmith(() =>
                Effect.succeed({ issueId: "issue", workOrderId: "unauthorised" }),
              )(actor, target),
            )
            const keys = (yield* desk(actor, {})).keys
            assert.equal(keys[0]?.status, "lost")
            assert.equal(keys[0]?.incidentViewingId, v.id)
            const db = yield* Database
            const scope = {
              organisationId: f.organisationId,
              branchId: f.branchId,
              propertyId: f.propertyId,
            }
            const repairs = () =>
              db.query.maintenanceIssues.findMany({ where: { ...scope, source: "viewing" } })
            assert.isEmpty(yield* repairs())
            const spare = f.keySetId + "_spare"
            yield* db.insert(keySets).values({ ...scope, id: spare, tag: "Spare" })
            yield* db
              .update(diaryEvents)
              .set({ keySetId: spare })
              .where(eq(diaryEvents.id, v.diaryEventId))
            const [a, b] = yield* Effect.all([repair(actor, target), repair(actor, target)], {
              concurrency: 2,
            })
            assert.deepEqual(a, b)
            assert.isNull(a.workOrderId)
            assert.lengthOf(yield* repairs(), 1)
            const issue = yield* readIssue(scope, a.issueId)
            assert.equal(issue.sourceId, "lost-key:" + f.keySetId)
            assert.equal(issue.priority, "emergency")
            assert.equal(issue.hazard, "structural_security")
            assert.isEmpty(issue.orders)
            assert.notInclude(JSON.stringify(issue), "Private detail")
            const allocation = { tenantBps: 0, evidence: null, costCodeId: null }
            assert.isTrue(checkAllocation(issue, { ...allocation, kind: "agency" }))
            assert.isFalse(checkAllocation(issue, { ...allocation, kind: "landlord" }))
            assert.deepEqual(calls[0], {
              branchId: f.branchId,
              propertyId: f.propertyId,
              blockId: null,
              source: "viewing",
              sourceId: "lost-key:" + f.keySetId,
              title: "Replace locks after lost viewing keys",
              description: "Arrange an emergency locksmith to replace the affected locks.",
              priority: "emergency",
              hazard: "structural_security",
            })
          }),
        ),
    )
    test.effect(
      "binds a key return to the checkout slot and holder and retires corrected no-show tasks",
      () =>
        withViewings((f) =>
          Effect.gen(function* () {
            const db = yield* Database,
              { actor } = f
            const a = yield* book(actor, {
              ...booking(f, -3),
              viewingMode: "block_slot",
              siteEndAt: time(-1),
              access: { ...vacant, accessMethod: "office_keys", keySetId: f.keySetId },
            })
            const b = yield* book(actor, {
              applicantPartyId: f.tenant,
              listingId: f.sale.id,
              siteVisitId: a.diaryEventId,
              startAt: time(-1.99),
              endAt: time(-1.5),
              backdated: true,
            })
            const key = { viewingId: a.id, keySetId: f.keySetId, expectedReturnAt: time(1) }
            yield* confirm(f, a.id)
            yield* custody(actor, key, "checkout")
            yield* Effect.flip(
              custody({ ...actor, userId: UserId.make(f.valuerId) }, key, "checkin"),
            )
            yield* Effect.flip(custody(actor, { ...key, viewingId: b.id }, "checkin"))
            const missed = yield* attendance(actor, key, false)
            assert.equal(missed.outcome, "no_show")
            assert.equal(missed.noShowCount, 1)
            assert.isEmpty(yield* listFollowUps(actor, {}))
            const tasks = db.query.tasks.findMany({
              where: { organisationId: f.organisationId, kind: "viewing_no_show", status: "open" },
            })
            assert.lengthOf(yield* tasks, 1)
            yield* custody(actor, key, "checkin")
            yield* Effect.flip(
              updateViewing(actor, { ...key, correctionReason: "Delayed", version: a.version }),
            )
            yield* updateViewing(actor, { ...key, correctionReason: "Delayed" })
            assert.isEmpty(yield* tasks)
            assert.lengthOf(yield* listFollowUps(actor, {}), 1)
            assert.equal((yield* attendance(actor, key, true)).noShowCount, 0)
            const day = londonDate(new Date(a.startAt))
            assert.isTrue(
              (yield* listDiary(actor, { fromDate: day, toDate: day })).some((v) => v.id === a.id),
            )
            yield* Effect.flip(listDiary(actor, { branchId: "other", fromDate: day, toDate: day }))
          }),
        ),
    )
    test.effect("escalates a second refusal after a tenant requests a new time", () =>
      withViewings((f) =>
        Effect.gen(function* () {
          const db = yield* Database,
            { actor } = f
          yield* f.occupy
          const v = yield* book(actor, {
            ...booking(f, 48),
            access: { ...vacant, occupantType: "tenants", accessMethod: "meet_tenant" },
          })
          const target = { viewingId: v.id }
          const notice = confirmParty(actor, {
            ...target,
            action: "serve_occupant_notice",
            noticeChannel: "hand_delivered",
            evidence: "Receipt",
          })
          yield* notice
          yield* confirmParty(actor, {
            ...target,
            action: "request_reschedule",
            partyId: f.tenant,
            evidence: "Next week",
          })
          const review = db.query.tasks.findMany({
            where: {
              organisationId: f.organisationId,
              kind: "viewing_access",
              dedupeKey: "viewing_access:" + f.tenancyId,
            },
          })
          assert.isEmpty(yield* review)
          yield* reschedule(actor, {
            ...target,
            newStartAt: time(168),
            newEndAt: time(169),
            rescheduleReason: "Agreed time",
          })
          yield* notice
          yield* confirmParty(actor, { ...target, action: "refuse_access", partyId: f.tenant })
          assert.lengthOf(yield* review, 1)
          const other = BranchId.make("br_y_" + f.organisationId)
          yield* db.insert(branches).values({
            id: other,
            organisationId: f.organisationId,
            name: "Other",
            phone: "020 7946 0000",
            email: "other@example.test",
          })
          yield* db.update(tenancies).set({ branchId: other }).where(eq(tenancies.id, f.tenancyId))
          yield* Effect.flip(getViewing(actor, target))
          yield* Effect.flip(
            issueLink(actor, { ...target, role: "tenant", partyId: f.tenant, revoke: true }),
          )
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
