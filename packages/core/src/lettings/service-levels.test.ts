import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { Database, eq, instructions, sql } from "@proply/db"
import { listTenancyInvoices } from "../accounting"
import { addLondonDays, addLondonMonths } from "../appraisal/domain/dates"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { certificates, executeAgreement, services, verifyApplicant, withLetting } from "./fixtures"
import { getTenancy } from "./tenancy"

describe.skipIf(!hasDatabase)("Letting service levels", () =>
  layer(services, { excludeTestServices: true })("signed tenancies", (test) => {
    for (const serviceLevel of ["let_only", "rent_collection"] as const) {
      test.effect(
        serviceLevel + " selects the correct fees, custody, schedule and management authority",
        () =>
          withLetting((f) =>
            Effect.gen(function* () {
              const { act, actor, branchId, date, listingId } = f
              const db = yield* Database
              yield* db
                .update(instructions)
                .set({ terms: sql`jsonb_set(${instructions.terms},'{setupFeePence}','12000')` })
                .where(eq(instructions.id, f.letting.instructionId))
              const collect = serviceLevel === "rent_collection"
              const { id } = yield* act({
                _tag: "createTenancy",
                ...f.proposal,
                ...f.options,
                listingId,
                serviceLevel,
                rentFrequencyUnit: "monthly",
                rentFrequencyCount: 1,
                depositPence: collect ? 0n : 100000n,
                tdpScheme: collect ? "deposit_replacement_scheme" : "none",
              })
              yield* verifyApplicant(f, "tenancy", id, 1)
              yield* certificates(f, id)
              const agreementId = yield* executeAgreement(f, id)
              const activation = {
                _tag: "activate",
                id,
                version: 5,
                agreementId,
                deedId: null,
                licenceCapacity: null,
                writtenTermsProof: "delivered",
                representativeId: null,
                replacementProof: collect ? "voluntary" : null,
                holdingAction: null,
                consent: null,
                vatRegistered: true,
              } as const
              if (collect) yield* Effect.flip(act({ ...activation, replacementProof: null }))
              yield* act(activation)
              const t = yield* getTenancy(actor, id)
              assert.equal(t.depositHeldBy, collect ? "agent" : "landlord")
              assert.equal(t.managementAuthority, "landlord_self_managed")
              assert.isNull(t.nextInspectionDate)
              assert.equal(t.nextRentDueDate, collect ? addLondonMonths(date, 1) : null)
              assert.equal(t.nextStatementDueDate, collect ? date : null)
              const invoices = yield* listTenancyInvoices(actor, { branchId, tenancyId: id })
              assert.lengthOf(invoices, collect ? 2 : 1)
              assert.equal(invoices.find((i) => i.kind === "landlord_invoice")?.totalPence, 12000n)
              assert.equal(
                invoices.find((i) => i.kind === "rent_demand")?.totalPence,
                collect ? 100001n : undefined,
              )
              assert.equal(
                (yield* db.query.billingAccounts.findFirst({ where: { tenancyId: id } }))?.autoBill,
                collect,
              )
              assert.isEmpty(
                yield* db.query.diaryEvents.findMany({ where: { propertyId: f.propertyId } }),
              )
              const listing = yield* db.query.listings.findFirst({ where: { id: listingId } })
              assert.equal(listing?.status, "let")
              assert.equal(listing?.onMarket, false)
            }),
          ),
      )
    }
    test.effect("rejects moving the first due date before the immutable original term", () =>
      withLetting((f) =>
        Effect.gen(function* () {
          const change = { ...f.proposal, ...f.options }
          const { id } = yield* f.act({
            _tag: "createTenancy",
            listingId: f.listingId,
            ...change,
            startDate: addLondonDays(f.date, 1),
          })
          yield* Effect.flip(f.act({ _tag: "updateTenancy", ...change, id, version: 1 }))
          assert.equal((yield* getTenancy(f.actor, id)).startDate, addLondonDays(f.date, 1))
        }),
      ),
    )
    test.effect("rejects invalid room aliases and reserves sibling HMO rooms independently", () =>
      withLetting((f) =>
        Effect.gen(function* () {
          const db = yield* Database
          yield* db
            .update(instructions)
            .set({ hmoLicensed: true })
            .where(eq(instructions.id, f.letting.instructionId))
          const app = {
            _tag: "createApplication",
            listingId: f.listingId,
            ...f.proposal,
            isHmo: true,
            roomId: "room_1",
          } as const
          yield* f.act(app)
          yield* Effect.flip(f.act(app))
          yield* Effect.flip(f.act({ ...app, roomId: null }))
          yield* Effect.flip(f.act({ ...app, roomId: "room_01" }))
          yield* Effect.flip(f.act({ ...app, roomId: "room_4" }))
          yield* f.act({ ...app, roomId: "room_2" })
        }),
      ),
    )
  }),
)
