import { OutboundMessaging } from "../integrations"
import { dispatchOne } from "./delivery"
import { claimPack, letterPdf } from "./reports"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { Charge } from "@proply/contracts/accounting"
import { OrganisationId, type StaffActor } from "@proply/contracts/appraisal"
import { CaseDetail, Demand, type Action } from "@proply/contracts/arrears"
import {
  arrearsCommands,
  arrearsDeliveries,
  arrearsBankChecks,
  bankAccounts,
  Database,
  eq,
  tenancyParties,
  tenancies,
  user,
  parties,
} from "@proply/db"
import { withBooks } from "../accounting/fixtures"
import {
  configureBilling,
  cancelCharge,
  createCharge,
  recordReceipt,
  reverseReceipt,
  setRentAbatement,
  getTenancyBalances,
} from "../accounting"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { ScenarioServices, withScenarioOrganisation } from "../appraisal/services/test-scenarios"
import { sources } from "./position"
import { defaultPolicy } from "./rules"
import {
  applyArrearsAbatement,
  confirmMorningBankFeed,
  executeArrears,
  reviewTenancy,
  recordRate,
} from "./service"
import { getArrearsCase, listArrears, residentRentAccounts } from "./queries"
import type { TenantScope } from "./store"

interface Failure {
  readonly _tag: string
}
const failureTag = ({ _tag: name }: Failure) => name
const date = (day: string, hour = "10") => new Date(day + "T" + hour + ":00:00Z")
const due = "2026-06-01"
const first = "2026-06-04"
interface Books extends TenantScope {
  actor: StaffActor
  lead: string
}
const setup = Effect.fn(function* (b: Books, delay = 2) {
  const db = yield* Database
  const { actor, tenancyId, branchId, organisationId } = b
  const common = { branchId, tenancyId }
  yield* db
    .update(tenancyParties)
    .set({ dateOfBirth: "1990-01-01" })
    .where(eq(tenancyParties.tenancyId, tenancyId))
    .pipe(Effect.orDie)
  yield* configureBilling(actor, {
    ...common,
    idempotencyKey: "billing",
    feeBps: 0,
    vatRegistered: false,
    autoBill: true,
  })
  const terms = {
    ...common,
    idempotencyKey: "rent",
    kind: "rent_demand",
    dueDate: due,
    description: "June rent",
    amountPence: 100001n,
    vat: "exempt",
    inclusive: true,
    showInArrearsAfterDays: delay,
  } as const
  assert.isTrue(Schema.is(Charge)(terms))
  yield* createCharge(actor, terms)
  const extra = yield* createCharge(actor, {
    ...terms,
    idempotencyKey: "extra",
    kind: "tenant_invoice",
    amountPence: 3000n,
    excludeFromArrears: true,
  })
  const bank = yield* db.query.bankAccounts
    .findFirst({ where: { organisationId, branchId, accountType: "client_account" } })
    .pipe(Effect.orDie)
  if (!bank) return yield* Effect.die("Missing bank")
  const check = (day: string) =>
    confirmMorningBankFeed(
      actor,
      { branchId, bankAccountId: bank.id, evidence: "Reconciled", idempotencyKey: "check-" + day },
      date(day),
    )
  const run = (day: string, hour = "10") => reviewTenancy(b, date(day, hour))
  const id = yield* run(first)
  const get = (day = first) => getArrearsCase(actor, id, date(day))
  const execute = (action: Action, key: string, day = first, as = actor) =>
    Effect.gen(function* () {
      const details = yield* get(day)
      const input = { id, version: details.summary.version, action, idempotencyKey: key }
      yield* executeArrears(as, input, date(day))
      return input
    })
  const pay = (amountPence: bigint, paymentDate: string, idempotencyKey: string) =>
    recordReceipt(actor, {
      ...common,
      kind: "rent_receipt",
      paymentDate,
      reference: tenancyId,
      amountPence,
      idempotencyKey,
    })
  const post = (day: string) =>
    Effect.gen(function* () {
      const details = yield* get(day)
      for (const delivery of details.deliveries.filter((d) => d.status === "pending"))
        yield* execute(
          { kind: "post", deliveryId: delivery.id, evidence: "Royal Mail proof" },
          "posted-" + delivery.id,
          day,
        )
    })
  return { id, get, run, check, execute, pay, post, extra }
})
describe.skipIf(!hasDatabase)("arrears on the tenancy master and ledger", () =>
  layer(ScenarioServices(), { excludeTestServices: true })("collections", (test) => {
    test.effect("keeps a pending rent letter when an unrelated recharge is paid and reversed", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const x = yield* setup(b)
          yield* x.check(first)
          yield* x.run(first)
          const before = yield* x.get()
          assert.equal(before.deliveries[0]?.status, "pending")
          const payment = yield* recordReceipt(b.actor, {
            branchId: b.branchId,
            tenancyId: b.tenancyId,
            kind: "rent_receipt",
            paymentDate: first,
            reference: "Replacement key",
            amountPence: 3000n,
            idempotencyKey: "recharge",
            allocations: [{ invoiceId: x.extra.id, amountPence: 3000n }],
          })
          assert.deepEqual((yield* x.get()).deliveries, before.deliveries)
          yield* reverseReceipt(b.actor, {
            branchId: b.branchId,
            paymentId: payment.id,
            reason: "Bounced",
            idempotencyKey: "bounce",
          })
          assert.deepEqual((yield* x.get()).deliveries, before.deliveries)
        }),
      ),
    )
    test.effect("rejects fixed rent collection charges through residential billing", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const x = yield* setup(b)
          const charge = {
            branchId: b.branchId,
            tenancyId: b.tenancyId,
            kind: "tenant_invoice",
            dueDate: due,
            amountPence: 2500n,
            vat: "exempt",
            inclusive: true,
          } as const
          for (const [index, description] of [
            "Late rent admin fee",
            "Reminder letter fee",
            "Arrears chase fee",
            "Late-payment penalty",
            "Collection fee for rent arrears",
            "Rent arrears interest",
          ].entries()) {
            const error = yield* Effect.flip(
              createCharge(b.actor, { ...charge, description, idempotencyKey: "penalty-" + index }),
            )
            assert.equal(error.code, "TFA_PROHIBITED_LATE_FEE")
            assert.equal(error.status, 422)
          }
          assert.equal((yield* x.get()).summary.principalPence, 100001n)
          yield* createCharge(b.actor, {
            ...charge,
            description: "Replacement key",
            idempotencyKey: "key",
          })
          yield* (yield* Database)
            .update(tenancies)
            .set({ tenancyType: "company_let" })
            .where(eq(tenancies.id, b.tenancyId))
            .pipe(Effect.orDie)
          yield* createCharge(b.actor, {
            ...charge,
            description: "Contractual late payment fee",
            idempotencyKey: "commercial",
          })
        }),
      ),
    )
    test.effect(
      "honours an active non-credit decant hold, including branch scope and resumption",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const q = (yield* Database).$client
            const x = yield* setup(b)
            if (!(yield* sources).decantCases)
              yield* q`create temporary table decant_cases(id text,tenancy_id text,organisation_id text,branch_id text,property_id text,state jsonb,active boolean,reference text,search_text text,marketing_hold boolean,version integer,updated_at timestamptz) on commit drop`.pipe(
                Effect.orDie,
              )
            yield* q`insert into decant_cases (id,tenancy_id,organisation_id,branch_id,property_id,state,active,reference,search_text,marketing_hold,version,updated_at) values (${x.id},${b.tenancyId},${b.organisationId},'outside',${b.propertyId},'{"arrearsHeld":true,"abatement":null}'::jsonb,true,'t','t',false,1,now())`.pipe(
              Effect.orDie,
            )
            assert.notInclude((yield* x.get()).summary.blockedBy, "decant_review")
            yield* q`update decant_cases set branch_id=${b.branchId} where id=${x.id}`.pipe(
              Effect.orDie,
            )
            yield* x.check(first)
            yield* x.run(first)
            const held = yield* x.get()
            assert.include(held.summary.blockedBy, "decant_review")
            assert.equal(held.deliveries.length, 0)
            assert.equal(held.summary.principalPence, 100001n)
            assert.isFalse(held.readiness.ground10)
            assert.equal(held.state.abatements.length, 0)
            yield* q`update decant_cases set active=false where id=${x.id}`.pipe(Effect.orDie)
            yield* x.run(first)
            assert.equal((yield* x.get()).summary.stage, 1)
          }),
        ),
    )
    test.effect("replaces pending joint letters when a sharer leaves before posting", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const x = yield* setup(b)
          const db = yield* Database
          const sharer = b.lead + "_sharer"
          yield* db
            .insert(parties)
            .values({
              id: sharer,
              organisationId: b.organisationId,
              kind: "person",
              displayName: "Former sharer",
            })
            .pipe(Effect.orDie)
          yield* db
            .insert(tenancyParties)
            .values({
              tenancyId: b.tenancyId,
              partyId: sharer,
              role: "tenant",
              dateOfBirth: "1999-11-01",
            })
            .pipe(Effect.orDie)
          yield* x.check(first)
          yield* x.run(first)
          const before = (yield* x.get()).deliveries
          assert.equal(before.length, 2)
          assert.isTrue(before.every((d) => d.body.includes("Former sharer")))
          yield* db
            .update(tenancyParties)
            .set({ movedOutDate: first })
            .where(eq(tenancyParties.partyId, sharer))
            .pipe(Effect.orDie)
          yield* x.run(first)
          yield* x.run(first)
          const after = (yield* x.get()).deliveries
          assert.equal(after.filter((d) => d.status === "cancelled").length, 2)
          const replacements = after.filter((d) => d.status === "pending")
          assert.equal(replacements.length, 1)
          assert.equal(replacements[0]?.partyId, b.lead)
          assert.isFalse(replacements[0]?.body.includes("Former sharer"))
          yield* db
            .update(parties)
            .set({ displayName: "Current name" })
            .where(eq(parties.id, b.lead))
            .pipe(Effect.orDie)
          yield* x.run(first)
          const latest = (yield* x.get()).deliveries.filter((d) => d.status === "pending")
          assert.equal(latest.length, 1)
          assert.isTrue(latest[0]?.body.includes("Current name"))
          yield* x.post(first)
        }),
      ),
    )
    test.effect("requires the fallback letter when a tenant has no mobile number", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const x = yield* setup(b)
          const db = yield* Database
          yield* db
            .update(parties)
            .set({ email: "tenant@example.test", phone: null })
            .where(eq(parties.id, b.lead))
            .pipe(Effect.orDie)
          const mail = OutboundMessaging.of({
            ...OutboundMessaging.disabled,
            mode: "smtp",
            isEmailEnabled: true,
          })
          yield* x.check(first)
          yield* x.run(first).pipe(Effect.provideService(OutboundMessaging, mail))
          const email = (yield* x.get()).deliveries.find((d) => d.channel === "email")
          if (!email) return yield* Effect.die("Missing email")
          yield* db
            .update(arrearsDeliveries)
            .set({ status: "sent", deliveredAt: date(first), receipt: "received" })
            .where(eq(arrearsDeliveries.id, email.id))
            .pipe(Effect.orDie)
          const next = "2026-06-10"
          yield* x.check(next)
          yield* x.run(next)
          const after = yield* x.get(next)
          assert.equal(after.summary.stage, 1)
          assert.equal(
            after.deliveries.filter((d) => d.status === "pending" && d.channel === "post").length,
            1,
          )
          yield* x.post(next)
        }),
      ),
    )
    for (const outcome of ["sent", "missing", "payment", "interrupted"] as const)
      test.effect("handles email " + outcome + " without duplicate dispatch", () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const db = yield* Database
            const x = yield* setup(b)
            yield* db
              .update(parties)
              .set({ email: "tenant@example.test", phone: "+447555555555" })
              .where(eq(parties.id, b.lead))
              .pipe(Effect.orDie)
            let calls = 0
            const mail = OutboundMessaging.of({
              ...OutboundMessaging.disabled,
              mode: "smtp",
              isEmailEnabled: true,
              sendEmail: () =>
                Effect.sync(() => {
                  calls++
                  return {
                    provider: "smtp",
                    messageId: outcome === "missing" ? null : "confirmed-1",
                  }
                }),
            })
            yield* x.check(first)
            yield* x.run(first).pipe(Effect.provideService(OutboundMessaging, mail))
            const msg = (yield* x.get()).deliveries.find((d) => d.channel === "email")
            if (!msg) return yield* Effect.die("Missing email")
            if (outcome === "payment") yield* x.pay(100001n, due, "paid")
            if (outcome === "interrupted")
              yield* db
                .update(arrearsDeliveries)
                .set({ status: "sending", nextAttemptAt: date(first, "09") })
                .where(eq(arrearsDeliveries.id, msg.id))
                .pipe(Effect.orDie)
            const attempt = dispatchOne(msg.id, date(first)).pipe(
              Effect.provideService(OutboundMessaging, mail),
            )
            yield* attempt
            yield* attempt
            const after = yield* x.get()
            const expected =
              outcome === "sent" ? "sent" : outcome === "payment" ? "cancelled" : "failed"
            assert.equal(after.deliveries.find((d) => d.id === msg.id)?.status, expected)
            assert.equal(calls, outcome === "sent" || outcome === "missing" ? 1 : 0)
            if (expected === "failed")
              assert.equal(
                after.deliveries.filter((d) => d.channel === "post" && d.status === "pending")
                  .length,
                1,
              )
          }),
        ),
      )
    test.effect(
      "suppresses collections on an accounting abatement before the workflow message arrives",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            const input = {
              organisationId: b.organisationId,
              branchId: b.branchId,
              tenancyId: b.tenancyId,
              decantId: "ledger-abatement",
              startDate: first,
              endDate: null,
              percentBps: 2500,
              permanent: false,
            }
            yield* setRentAbatement(b.actor, input)
            yield* x.check(first)
            yield* x.run(first)
            const held = yield* x.get()
            assert.include(held.summary.blockedBy, "decant_rent_abatement")
            assert.equal(held.deliveries.length, 0)
            yield* applyArrearsAbatement({ ...input, resumeAfter: null })
            yield* setRentAbatement(b.actor, { ...input, endDate: "2026-06-05" })
            yield* applyArrearsAbatement({
              ...input,
              endDate: "2026-06-05",
              resumeAfter: "2026-06-10T10:00:00.000Z",
            })
            const day = "2026-06-10"
            yield* x.check(day)
            yield* x.execute(
              { kind: "release", reason: "decant_rent_abatement", note: "Review complete" },
              "release",
              day,
            )
            yield* x.run(day)
            assert.equal((yield* x.get(day)).summary.stage, 1)
          }),
        ),
    )
    for (const kind of ["write_off", "transfer"] as const)
      test.effect(
        kind + " rolls back on residual debt, clears the rent once and moves no cash",
        () =>
          withBooks((b) =>
            Effect.gen(function* () {
              const db = yield* Database
              const q = db.$client
              const x = yield* setup(b)
              const day = "2026-06-22"
              for (const d of [first, "2026-06-08", "2026-06-15", day]) {
                yield* x.check(d)
                yield* x.run(d)
                yield* x.post(d)
              }
              const action = {
                kind,
                authorisation: "written authority",
                reason: "Vacated and reviewed",
              } as const
              assert.isTrue(yield* Effect.isFailure(x.execute(action, "early", day)))
              if (!(yield* sources).lifecycle)
                yield* q`create temporary table tenancy_lifecycles(tenancy_id text,organisation_id text,branch_id text,state jsonb,updated_at timestamptz) on commit drop`.pipe(
                  Effect.orDie,
                )
              const state = {
                stage: "deposit_settlement",
                settlement: { stage: "released" },
                notice: null,
                dispute: null,
                deceased: null,
                possession: null,
              }
              yield* q`insert into tenancy_lifecycles(tenancy_id,organisation_id,branch_id,state,updated_at) values(${b.tenancyId},${b.organisationId},${b.branchId},${JSON.stringify(state)}::jsonb,now())`.pipe(
                Effect.orDie,
              )
              assert.isTrue(yield* Effect.isFailure(x.execute(action, "residual", day)))
              assert.equal((yield* x.get(day)).summary.principalPence, 100001n)
              yield* cancelCharge(b.actor, {
                branchId: b.branchId,
                idempotencyKey: "cancel",
                invoiceId: x.extra.id,
                reason: "Correction",
              })
              const input = yield* x.execute(action, "settle", day)
              assert.isTrue((yield* executeArrears(b.actor, input, date(day))).replayed)
              assert.equal((yield* getTenancyBalances(b.actor, b)).tenantPence, 0n)
              const closed = yield* x.get(day)
              assert.equal(
                closed.summary.status,
                kind === "transfer" ? "debt_recovery" : "written_off",
              )
              assert.equal(
                closed.postings[0]?.kind,
                kind === "transfer" ? "former_tenant_transfer" : "bad_debt_write_off",
              )
              assert.equal(
                (yield* db.query.bankPayments
                  .findMany({ where: { tenancyId: b.tenancyId } })
                  .pipe(Effect.orDie)).length,
                0,
              )
            }),
          ),
      )
    test.effect(
      "requires a matching lifecycle notice and possession record and pauses for a sharer swap",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const db = yield* Database
            const q = db.$client
            const x = yield* setup(b)
            if (!(yield* sources).lifecycle)
              yield* q`create temporary table tenancy_lifecycles(tenancy_id text,organisation_id text,branch_id text,state jsonb,updated_at timestamptz) on commit drop`.pipe(
                Effect.orDie,
              )
            const init = {
              stage: "sharer_swap_in_progress",
              notice: null,
              possession: null,
              deceased: null,
              settlement: null,
            }
            yield* q`insert into tenancy_lifecycles(tenancy_id,organisation_id,branch_id,state,updated_at) values(${b.tenancyId},${b.organisationId},${b.branchId},${JSON.stringify(init)}::jsonb,now())`.pipe(
              Effect.orDie,
            )
            assert.include((yield* x.get()).summary.blockedBy, "sharer_swap_in_progress")
            const update = (stage: string, notice: unknown = null, possession: unknown = null) =>
              q`update tenancy_lifecycles set state=${JSON.stringify({ ...init, stage, notice, possession })}::jsonb where tenancy_id=${b.tenancyId}`.pipe(
                Effect.orDie,
              )
            yield* update("active")
            const day = "2026-06-22"
            for (const d of [first, "2026-06-08", "2026-06-15", day]) {
              yield* x.check(d)
              yield* x.run(d)
              yield* x.post(d)
            }
            const expiryDate = "2026-07-20"
            const notice = {
              kind: "notice",
              notice: {
                ground: 10,
                landlordInstruction: "approval",
                certificate: "certificate",
                serviceDate: day,
                expiryDate,
                servedPartyIds: [b.lead],
              },
            } as const
            assert.isTrue(yield* Effect.isFailure(x.execute(notice, "missing", day)))
            const recorded = {
              kind: "section_8",
              deemedOn: day,
              servedOn: day,
              expiresOn: expiryDate,
              grounds: ["10"],
              method: "hand",
              evidence: "certificate",
              arrearsSchedule: "rent",
              excludedBenefitsPence: "0",
              agreement: null,
            }
            yield* update("notice_served", recorded)
            assert.isTrue(
              yield* Effect.isFailure(
                x.execute(
                  { ...notice, notice: { ...notice.notice, certificate: "wrong" } },
                  "mismatch",
                  day,
                ),
              ),
            )
            yield* x.execute(notice, "served", day)
            const after = "2026-07-21"
            const action = {
              kind: "possession",
              proceedings: {
                claim: "N5",
                solicitor: "Legal team",
                hearingDate: "2026-09-01",
                occupationConfirmed: true,
              },
            } as const
            yield* x.check(after)
            assert.isTrue(yield* Effect.isFailure(x.execute(action, "no-claim", after)))
            yield* update("holdover_possession", recorded, {
              claim: "N5",
              hearing: "2026-09-01",
              issuedOn: after,
              order: null,
              warrant: null,
              eviction: null,
            })
            yield* x.execute(action, "possess", after)
            assert.equal((yield* x.get(after)).state.proceedings?.claim, "N5")
          }),
        ),
    )
    for (const payment of [50000n, 100001n, 125000n])
      test.effect(
        "matches allocated tenancy and exact normalised bank reference once for " +
          payment +
          " pence",
        () =>
          withBooks((b) =>
            Effect.gen(function* () {
              const db = yield* Database
              const x = yield* setup(b)
              yield* db
                .update(tenancies)
                .set({ tenantBankReference: "RNT-123" })
                .where(eq(tenancies.id, b.tenancyId))
                .pipe(Effect.orDie)
              const paid = yield* recordReceipt(b.actor, {
                branchId: b.branchId,
                tenancyId: b.tenancyId,
                kind: "rent_receipt",
                paymentDate: due,
                amountPence: payment,
                reference: "rnt 123",
                idempotencyKey: "import",
                allocations: [],
              })
              yield* x.check(first)
              yield* x.run(first)
              yield* x.run(first)
              const after = yield* x.get()
              const balance = payment > 100001n ? 0n : 100001n - payment
              assert.equal(after.summary.principalPence, balance)
              assert.equal(after.demands[0]?.allocations.length, 1)
              assert.equal(
                (yield* getTenancyBalances(b.actor, b)).suspensePence,
                payment > 100001n ? payment - 100001n : 0n,
              )
              if (payment === 100001n) {
                yield* reverseReceipt(b.actor, {
                  branchId: b.branchId,
                  paymentId: paid.id,
                  reason: "Reversal",
                  idempotencyKey: "contra",
                })
                yield* x.run(first)
                assert.equal((yield* x.get()).summary.principalPence, 100001n)
              }
            }),
          ),
      )
    test.effect(
      "creates private, scoped PDFs and blocks printing when rent is paid before dispatch",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            yield* x.execute(
              {
                kind: "configure",
                policy: {
                  ...defaultPolicy,
                  rgi: { policyNumber: "Insured", notifyWithinDays: 20, expires: "2026-12-31" },
                },
              },
              "policy",
            )
            yield* x.check(first)
            yield* x.run(first)
            const letter = (yield* x.get()).deliveries[0]
            if (!letter) return yield* Effect.die("Missing letter")
            for (const bytes of [
              yield* letterPdf(b.actor, x.id, letter.id, date(first)),
              yield* claimPack(b.actor, x.id, date(first)),
            ])
              assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), "%PDF-")
            assert.isTrue(
              yield* Effect.isFailure(claimPack({ ...b.actor, branchIds: [] }, x.id, date(first))),
            )
            yield* x.pay(100001n, first, "on-time")
            assert.isTrue(yield* Effect.isFailure(letterPdf(b.actor, x.id, letter.id, date(first))))
          }),
        ),
    )
    test.effect("serialises simultaneous independent confirmations for the same bank and day", () =>
      withScenarioOrganisation((b) =>
        Effect.gen(function* () {
          const db = yield* Database
          const { branchId, organisationId } = b
          const bankAccountId = "bank_" + organisationId
          yield* db
            .insert(bankAccounts)
            .values({ id: bankAccountId, organisationId, branchId, accountType: "client_account" })
            .pipe(Effect.orDie)
          const request = confirmMorningBankFeed(
            b.actor,
            { branchId, bankAccountId, idempotencyKey: "bank", evidence: "Verified statement" },
            date(first),
          )
          const results = yield* Effect.all([request, request], { concurrency: 2 }).pipe(
            Effect.ensuring(
              Effect.gen(function* () {
                yield* db
                  .delete(arrearsCommands)
                  .where(eq(arrearsCommands.organisationId, organisationId))
                  .pipe(Effect.orDie)
                yield* db
                  .delete(arrearsBankChecks)
                  .where(eq(arrearsBankChecks.organisationId, organisationId))
                  .pipe(Effect.orDie)
                yield* db
                  .delete(bankAccounts)
                  .where(eq(bankAccounts.id, bankAccountId))
                  .pipe(Effect.orDie)
              }),
            ),
          )
          assert.equal(results.filter((r) => r.replayed).length, 1)
        }),
      ),
    )
    test.effect("restores one unsent notice after a hold and does not resend confirmed post", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const x = yield* setup(b)
          yield* x.check(first)
          yield* x.run(first)
          const pause = {
            kind: "hold",
            hold: { reason: "court_stay", reviewDate: "2026-06-10", note: "Order" },
            benefit: null,
          } as const
          const resume = { kind: "release", reason: "court_stay", note: "Lifted" } as const
          yield* x.execute(pause, "stay")
          yield* x.execute(resume, "lift")
          yield* x.run(first)
          yield* x.run(first)
          assert.equal((yield* x.get()).deliveries.filter((d) => d.status === "pending").length, 1)
          yield* x.post(first)
          yield* x.execute(pause, "stay2")
          yield* x.execute(resume, "lift2")
          yield* x.run(first)
          assert.equal((yield* x.get()).deliveries.filter((d) => d.status === "pending").length, 0)
        }),
      ),
    )
    test.effect(
      "honours the decant start and return day, grace instant, branch and manager release",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            const input = {
              organisationId: b.organisationId,
              branchId: b.branchId,
              tenancyId: b.tenancyId,
              decantId: "boundary",
              startDate: first,
              endDate: null,
              percentBps: 2500,
              resumeAfter: null,
              permanent: false,
            }
            assert.equal(
              failureTag(
                yield* Effect.flip(applyArrearsAbatement({ ...input, branchId: "other" })),
              ),
              "ArrearsError",
            )
            yield* applyArrearsAbatement(input)
            yield* x.check(first)
            yield* x.run(first)
            assert.include((yield* x.get()).summary.blockedBy, "decant_rent_abatement")
            const endDate = "2026-06-05"
            const release = {
              kind: "release",
              reason: "decant_rent_abatement",
              note: "Manager review",
            } as const
            yield* applyArrearsAbatement({
              ...input,
              endDate,
              resumeAfter: "2026-06-10T10:00:00.000Z",
              permanent: false,
            })
            assert.equal(
              failureTag(yield* Effect.flip(x.execute(release, "early", endDate))),
              "ArrearsError",
            )
            assert.equal(
              failureTag(yield* Effect.flip(x.execute(release, "early", "2026-06-09"))),
              "ArrearsError",
            )
            const day = "2026-06-10"
            yield* x.check(day)
            yield* x.run(day)
            assert.equal((yield* x.get(day)).deliveries.length, 0)
            yield* x.execute(release, "release", day)
            yield* x.run(day)
            assert.equal((yield* x.get(day)).summary.stage, 1)
          }),
        ),
    )
    test.effect(
      "enforces the bank cutoff, serial replay, exact amounts, exclusions and branch access",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            const wait = yield* x.get()
            assert.equal(wait.summary.gate, "waiting")
            assert.equal(wait.summary.status, "current")
            assert.equal(wait.summary.principalPence, 100001n)
            assert.equal(wait.demands.length, 1)
            assert.isTrue(Schema.is(Demand)(wait.demands[0]))
            assert.equal(Schema.encodeSync(CaseDetail)(wait).rentPence, "100001")
            const pm = { ...b.actor, role: "property_manager" as const }
            assert.equal((yield* listArrears(pm, {}, date(first))).items.length, 1)
            assert.equal(
              failureTag(yield* Effect.flip(getArrearsCase({ ...pm, branchIds: [] }, x.id))),
              "Forbidden",
            )
            assert.equal(
              failureTag(
                yield* Effect.flip(
                  getArrearsCase({ ...pm, organisationId: OrganisationId.make("elsewhere") }, x.id),
                ),
              ),
              "NotFound",
            )
            assert.equal(
              failureTag(yield* Effect.flip(getArrearsCase({ ...pm, role: "valuer" }, x.id))),
              "Forbidden",
            )
            assert.equal(failureTag(yield* Effect.flip(getArrearsCase(pm, "missing"))), "NotFound")
            yield* x.check(first)
            yield* x.run(first)
            yield* x.run(first)
            const ready = yield* x.get()
            assert.equal(ready.summary.stage, 1)
            assert.equal(ready.deliveries.length, 1)
            assert.equal(ready.deliveries[0]?.channel, "post")
            const hold = {
              kind: "hold",
              hold: {
                reason: "bank_error_investigation",
                reviewDate: "2026-06-09",
                note: "Bank error",
              },
              benefit: null,
            } as const
            assert.equal(
              failureTag(yield* Effect.flip(x.execute(hold, "stop", first, pm))),
              "Forbidden",
            )
            const input = yield* x.execute(hold, "stop")
            assert.isTrue((yield* executeArrears(b.actor, input, date(first))).replayed)
            assert.equal(
              failureTag(
                yield* Effect.flip(
                  executeArrears(b.actor, { ...input, action: { kind: "sweep" } }, date(first)),
                ),
              ),
              "ArrearsError",
            )
            assert.equal((yield* x.get()).deliveries[0]?.status, "cancelled")
            yield* x.run("2026-06-05", "14")
            assert.equal((yield* x.get("2026-06-05")).summary.gate, "aborted")
            assert.equal(failureTag(yield* Effect.flip(x.check("2026-06-05"))), "ArrearsError")
          }),
        ),
    )
    for (const n of [365, 366])
      test.effect("reads WF08 grace " + n, () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b, n)
            yield* x.check(first)
            yield* x.run(first)
            assert.equal((yield* x.get()).demands[0]?.showInArrearsAfterDays, n)
            assert.equal((yield* x.get()).summary.stage, 0)
          }),
        ),
      )
    test.effect(
      "records real receipts, corrects a wrong reference and reopens at the original date",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            yield* x.check(first)
            yield* x.run(first)
            yield* x.post(first)
            yield* x.pay(20000n, due, "part")
            yield* x.run(first)
            const part = yield* x.get()
            assert.equal(part.summary.principalPence, 80001n)
            assert.equal(part.state.oldestDue, due)
            const receipt = yield* x.pay(80001n, due, "clear")
            assert.equal((yield* x.get()).state.outcome, "cleared")
            yield* x.run(first)
            const clear = yield* x.get()
            assert.equal(clear.state.outcome, "cleared")
            assert.equal(clear.state.lateCount, 0)
            assert.isTrue(clear.history.some((h) => h.action === "arrears.chase.retracted"))
            yield* reverseReceipt(b.actor, {
              branchId: b.branchId,
              paymentId: receipt.id,
              reason: "Bounced",
              idempotencyKey: "reverse",
            })
            assert.equal((yield* x.get()).state.outcome, "open")
            yield* x.run(first)
            assert.equal((yield* x.get()).state.oldestDue, due)
            assert.equal((yield* x.get()).state.outcome, "open")
          }),
        ),
    )
    test.effect(
      "keeps insurer indemnity off the rent ledger and reserves a tenant recovery once",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            yield* x.check(first)
            yield* x.run(first)
            yield* x.execute(
              {
                kind: "configure",
                policy: {
                  ...defaultPolicy,
                  evidence: ["AST-1"],
                  rgi: { policyNumber: "ABC", notifyWithinDays: 14, expires: "2026-12-01" },
                },
              },
              "rgi",
            )
            assert.equal((yield* x.get()).state.rgiDeadline, "2026-06-15")
            yield* x.execute({ kind: "notify", reference: "INS-123", notifiedOn: first }, "notify")
            yield* x.execute({ kind: "claim", reference: "CLAIM-123" }, "claim")
            const payload = yield* x.execute(
              { kind: "payout", reference: "BANK-1", amountPence: 100001n },
              "payout",
            )
            assert.isTrue((yield* executeArrears(b.actor, payload, date(first))).replayed)
            assert.equal((yield* getTenancyBalances(b.actor, b)).tenantPence, 103001n)
            const payment = yield* x.pay(50000n, first, "partial")
            assert.equal((yield* getTenancyBalances(b.actor, b)).suspensePence, 50000n)
            yield* x.run(first)
            yield* x.run(first)
            const after = yield* x.get()
            assert.equal(after.summary.principalPence, 50001n)
            assert.equal(after.postings.length, 2)
            assert.equal((yield* getTenancyBalances(b.actor, b)).suspensePence, 50000n)
            yield* reverseReceipt(b.actor, {
              branchId: b.branchId,
              idempotencyKey: "undo",
              paymentId: payment.id,
              reason: "Payment bounced",
            })
            assert.equal((yield* getTenancyBalances(b.actor, b)).suspensePence, 0n)
            assert.isTrue(
              yield* Effect.isFailure(
                x.execute(
                  { kind: "reimburse", amountPence: 50000n, reference: "BACS-1" },
                  "invalid-refund",
                ),
              ),
            )
            yield* x.pay(50000n, first, "replacement")
            assert.equal((yield* getTenancyBalances(b.actor, b)).suspensePence, 50000n)
            yield* x.execute(
              { kind: "reimburse", amountPence: 50000n, reference: "BACS-1" },
              "reimburse",
            )
            assert.equal((yield* getTenancyBalances(b.actor, b)).suspensePence, 0n)
            const cycleId = after.state.cycleId
            const lastPayment = yield* x.pay(50001n, first, "settled")
            assert.equal((yield* x.get()).state.outcome, "cleared")
            yield* createCharge(b.actor, {
              branchId: b.branchId,
              tenancyId: b.tenancyId,
              kind: "rent_demand",
              dueDate: "2026-06-29",
              description: "Next four weeks",
              amountPence: 100001n,
              vat: "exempt",
              inclusive: true,
              idempotencyKey: "next-rent",
            })
            const next = "2026-07-02"
            yield* x.check(next)
            yield* x.run(next)
            const current = yield* x.get(next)
            assert.notEqual(current.state.cycleId, cycleId)
            assert.deepEqual(current.recoveries, [
              { cycleId, claimReference: "CLAIM-123", availablePence: 50001n },
            ])
            assert.isTrue(
              yield* Effect.isFailure(
                x.execute(
                  { kind: "reimburse", cycleId: "other", reference: "BACS-2", amountPence: 50001n },
                  "wrong-case",
                  next,
                ),
              ),
            )
            yield* reverseReceipt(b.actor, {
              branchId: b.branchId,
              paymentId: lastPayment.id,
              reason: "Returned receipt",
              idempotencyKey: "return-previous",
            })
            assert.equal((yield* getTenancyBalances(b.actor, b)).suspensePence, 0n)
            assert.deepEqual((yield* x.get(next)).recoveries, [])
            yield* x.pay(50001n, next, "repaid")
            yield* x.execute(
              { kind: "reimburse", cycleId, amountPence: 50001n, reference: "BACS-2" },
              "historic-repayment",
              next,
            )
            assert.equal((yield* getTenancyBalances(b.actor, b)).suspensePence, 0n)
            const latest = yield* x.get(next)
            assert.deepEqual(latest.recoveries, [])
            assert.equal(latest.summary.principalPence, 100001n)
            assert.equal(latest.state.claimReference, null)
            assert.equal(latest.indemnifiedPence, 0n)
          }),
        ),
    )
    test.effect(
      "blocks automatic decant release, retains a second hold and refuses replayed activation",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            const input = {
              organisationId: b.organisationId,
              branchId: b.branchId,
              tenancyId: b.tenancyId,
              decantId: "dec",
              startDate: due,
              endDate: null,
              percentBps: 10000,
              resumeAfter: null,
              permanent: false,
            }
            yield* applyArrearsAbatement(input)
            yield* applyArrearsAbatement(input)
            yield* x.check(first)
            yield* x.run(first)
            const release = {
              kind: "release",
              reason: "decant_rent_abatement",
              note: "Reviewed",
            } as const
            assert.equal(
              failureTag(yield* Effect.flip(x.execute(release, "release"))),
              "ArrearsError",
            )
            yield* applyArrearsAbatement({
              ...input,
              endDate: first,
              resumeAfter: "2026-06-09T10:00:00.000Z",
            })
            yield* applyArrearsAbatement(input)
            yield* x.execute(
              {
                kind: "hold",
                hold: { reason: "breathing_space", note: "Proof", reviewDate: "2026-07-20" },
                benefit: null,
              },
              "protect",
            )
            yield* x.execute(release, "release", "2026-06-09")
            yield* x.run(first)
            const row = yield* x.get()
            assert.deepEqual(row.summary.blockedBy, ["breathing_space"])
            assert.equal(row.deliveries.length, 0)
            assert.equal(row.state.abatements.length, 1)
          }),
        ),
    )
    test.effect("binds a verified user to the actual party and revokes access on move out", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const db = yield* Database
          const x = yield* setup(b)
          const email = b.lead + "@example.test"
          yield* db
            .insert(user)
            .values({ id: b.lead, name: "Tenant", email, emailVerified: true })
            .pipe(Effect.orDie)
          yield* db.update(parties).set({ email }).where(eq(parties.id, b.lead)).pipe(Effect.orDie)
          yield* x.execute(
            { kind: "link", partyId: b.lead, userId: b.lead, evidence: "Authenticated tenant" },
            "link",
          )
          assert.equal((yield* residentRentAccounts(b.lead)).length, 1)
          assert.equal((yield* residentRentAccounts("other")).length, 0)
          yield* db
            .update(tenancyParties)
            .set({ movedOutDate: first })
            .where(eq(tenancyParties.partyId, b.lead))
            .pipe(Effect.orDie)
          assert.equal((yield* residentRentAccounts(b.lead)).length, 0)
        }),
      ),
    )
    test.effect(
      "escalates only after evidence, posts capped interest once and reverses it on timely allocation",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            yield* x.execute(
              {
                kind: "configure",
                policy: {
                  ...defaultPolicy,
                  interestBasis: "from_due_date",
                  clauseEvidence: "AST section 3",
                },
              },
              "clause",
            )
            yield* recordRate(
              b.actor,
              {
                branchId: b.branchId,
                idempotencyKey: "bank-rate",
                rate: { effectiveDate: due, verifiedThrough: "2026-06-16", baseRateBps: 475 },
              },
              date("2026-06-16"),
            )
            yield* x.check(first)
            yield* x.run(first)
            yield* x.check("2026-06-08")
            yield* x.run("2026-06-08")
            assert.equal((yield* x.get()).state.stage, 1)
            yield* x.post("2026-06-08")
            for (const day of ["2026-06-11", "2026-06-15", "2026-06-16"]) {
              yield* x.check(day)
              yield* x.run(day)
              yield* x.post(day)
            }
            yield* x.run("2026-06-16")
            const accrued = yield* x.get("2026-06-16")
            assert.equal(accrued.state.stage, 3)
            assert.equal(accrued.interestPence, 294n)
            assert.equal(accrued.postings.length, 1)
            yield* x.pay(100001n, due, "matched")
            yield* x.run("2026-06-16")
            const cleared = yield* x.get("2026-06-16")
            assert.equal(cleared.interestPence, 0n)
            assert.equal(cleared.postings.length, 2)
          }),
        ),
    )
    test.effect("breaches once after two working days and never charges a fixed late fee", () =>
      withBooks((b) =>
        Effect.gen(function* () {
          const x = yield* setup(b)
          yield* x.check(first)
          yield* x.run(first)
          const pm = { ...b.actor, role: "property_manager" as const }
          const plan = {
            kind: "plan",
            replaceId: null,
            plan: {
              approval: "Landlord email",
              approvedOn: first,
              waiveInterest: true,
              instalments: [
                { dueDate: "2026-06-05", ongoingRentPence: 100001n, arrearsPence: 100001n },
              ],
            },
          } as const
          yield* x.execute(plan, "plan", first, pm)
          yield* x.check("2026-06-09")
          yield* x.run("2026-06-09")
          assert.isTrue((yield* x.get()).summary.hasPlan)
          yield* x.check("2026-06-10")
          yield* x.run("2026-06-10")
          yield* x.run("2026-06-10")
          const after = yield* x.get("2026-06-10")
          assert.equal(after.state.stage, 2)
          assert.equal(after.state.plans[0]?.status, "breached")
          assert.equal(after.history.filter((h) => h.action === "payment_plan.breached").length, 1)
          assert.equal(
            failureTag(
              yield* Effect.flip(
                createCharge(b.actor, {
                  tenancyId: b.tenancyId,
                  branchId: b.branchId,
                  idempotencyKey: "fee",
                  kind: "late_interest",
                  amountPence: 1000n,
                  dueDate: due,
                  description: "Reminder fee",
                  vat: "exempt",
                  inclusive: true,
                }),
              ),
            ),
            "AccountingError",
          )
        }),
      ),
    )
    test.effect(
      "matches suspicious unallocated funds and never advances when the feed is stale",
      () =>
        withBooks((b) =>
          Effect.gen(function* () {
            const x = yield* setup(b)
            yield* x.check(first)
            yield* recordReceipt(b.actor, {
              branchId: b.branchId,
              tenancyId: b.tenancyId,
              kind: "rent_receipt",
              amountPence: 100001n,
              paymentDate: due,
              reference: "Wrong reference",
              allocations: [],
              idempotencyKey: "suspense",
            })
            yield* x.run(first)
            const held = yield* x.get()
            assert.equal(held.deliveries.length, 0)
            assert.include(held.summary.blockedBy, "pending_suspense_match")
            assert.isNotNull(held.state.suspenseUntil)
          }),
        ),
    )
  }),
)
