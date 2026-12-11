import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { Database, eq, tenancies, tenancyParties } from "@proply/db"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices } from "../appraisal/services/test-scenarios"
import { addLondonDays, londonDate, londonDayStart } from "../appraisal/domain"
import { HOUR_MS } from "../units"
import { attendance, confirmParty } from "./access"
import { book, reschedule } from "./booking"
import { recordFeedback, runViewingReviews } from "./feedback"
import { withViewings } from "./fixtures"
import { issueLink } from "./links"
import { publicViewingRespond } from "./public"
import { getViewing } from "./queries"

const vacant = {
  occupantType: "vacant",
  accessMethod: "key_holder",
  keySetId: null,
  viewingArrangements: "accompanied",
  occupantNoticeRequiredHours: 24,
} as const
const occupied = { ...vacant, occupantType: "tenants", accessMethod: "meet_tenant" } as const
const hour = (at: number, offset: number) => new Date(at + offset * HOUR_MS).toISOString()
const waive = (token: string) =>
  publicViewingRespond(token, {
    action: "confirm",
    waiveNotice: true,
    occupantAccessMode: "tenant_present",
  })
describe.skipIf(!hasDatabase)("viewing safeguards", () => {
  layer(ScenarioServices(), { excludeTestServices: true })("visit windows", (test) => {
    test.effect(
      "covers the full visit and can reschedule into a new tenancy with fresh notice",
      () =>
        withViewings((f) =>
          Effect.gen(function* () {
            const { actor } = f,
              db = yield* Database
            const date = addLondonDays(londonDate(new Date()), 4),
              midnight = +londonDayStart(date)
            const booking = {
              listingId: f.sale.id,
              applicantPartyId: f.applicantPartyId,
              startAt: hour(midnight, -1),
              endAt: hour(midnight, 1),
              access: vacant,
            }
            yield* f.occupy
            yield* db
              .update(tenancies)
              .set({ startDate: date })
              .where(eq(tenancies.id, f.tenancyId))
            yield* Effect.flip(book(actor, booking))
            const original = yield* book(actor, { ...booking, endAt: hour(midnight, 0) })
            const target = {
              viewingId: original.id,
              newStartAt: hour(midnight, 9),
              newEndAt: hour(midnight, 10),
              rescheduleReason: "Move-in confirmed",
              access: occupied,
            }
            const moved = yield* reschedule(actor, target)
            assert.equal(moved.status, "awaiting_tenant_notice")
            assert.equal(moved.tenancyId, f.tenancyId)
            assert.equal(moved.access.accessMethod, "meet_tenant")
          }),
        ),
    )
    test.effect(
      "requires each adult waiver independently and stops use of the previous links on reschedule",
      () =>
        withViewings((f) =>
          Effect.gen(function* () {
            const { actor } = f,
              db = yield* Database,
              at = Date.now()
            yield* f.occupy
            yield* db.insert(tenancyParties).values({
              tenancyId: f.tenancyId,
              partyId: f.owner,
              role: "permitted_occupier",
              dateOfBirth: "1989-01-01",
            })
            const v = yield* book(actor, {
              listingId: f.sale.id,
              applicantPartyId: f.applicantPartyId,
              startAt: hour(at, 4),
              endAt: hour(at, 5),
              access: occupied,
            })
            const viewingId = v.id
            yield* confirmParty(actor, {
              viewingId,
              action: "serve_occupant_notice",
              noticeChannel: "post",
              evidence: "Delivery records",
            })
            yield* confirmParty(actor, { viewingId, action: "agent" })
            yield* confirmParty(actor, { viewingId, action: "applicant" })
            const get = getViewing(actor, { viewingId })
            const link = (partyId: string) =>
              issueLink(actor, { viewingId, role: "tenant", partyId }).pipe(
                Effect.map((s) => s.url?.split("/").at(-1) ?? ""),
              )
            const one = yield* link(f.owner),
              two = yield* link(f.tenant)
            yield* waive(one)
            yield* waive(one)
            assert.equal((yield* get).status, "awaiting_confirmation")
            yield* waive(two)
            assert.equal((yield* get).status, "confirmed")
            const updated = yield* reschedule(actor, {
              viewingId,
              newStartAt: hour(at, 6),
              newEndAt: hour(at, 7),
              rescheduleReason: "Later",
            })
            assert.isEmpty(updated.noticeWaiverPartyIds)
            yield* Effect.flip(waive(two))
            yield* Effect.flip(waive(one))
          }),
        ),
    )
    test.effect("deduplicates a price review across feedback and daily jobs", () =>
      withViewings((f) =>
        Effect.gen(function* () {
          const { actor } = f,
            db = yield* Database,
            at = Date.now()
          for (let i = 1; i <= 4; i++) {
            const v = yield* book(actor, {
              listingId: f.sale.id,
              applicant: { displayName: "Viewer " + i, email: "viewer" + i + "@example.test" },
              startAt: hour(at, -2 * i),
              endAt: hour(at, 1 - 2 * i),
              backdated: true,
              access: vacant,
            })
            const viewingId = v.id
            yield* confirmParty(actor, { viewingId, action: "agent" })
            yield* confirmParty(actor, { viewingId, action: "applicant" })
            yield* attendance(actor, { viewingId }, true)
            yield* recordFeedback(actor, {
              viewingId,
              outcome: "not_interested",
              feedback: { pricePerception: i % 2 ? "fair" : "overpriced" },
            })
          }
          yield* runViewingReviews()
          yield* runViewingReviews()
          const reviews = yield* db.query.tasks.findMany({
            where: { organisationId: f.organisationId, kind: "marketing_review", urgent: true },
          })
          assert.lengthOf(reviews, 1)
          assert.equal(reviews[0]?.instructionId, f.sale.instructionId)
        }),
      ),
    )
  })
})
