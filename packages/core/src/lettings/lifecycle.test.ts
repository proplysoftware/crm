import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import type { Action } from "@proply/contracts/lettings"
import { Database, eq, keySets, workflowRequests } from "@proply/db"
import { createCharge, listTenancyInvoices } from "../accounting"
import { addLondonDays } from "../appraisal/domain/dates"
import { hasDatabase } from "../appraisal/services/test-fixtures"
import { listTenancyKeys } from "../viewing"
import { lettingsAddContact } from "./contacts"
import { lettingsAct } from "./commands"
import { certificates, executeAgreement, services, verifyApplicant, withLetting } from "./fixtures"
import { runLettingReminders } from "./reminders"
import { getHolding } from "./holding"
import { getTenancy } from "./tenancy"

describe.skipIf(!hasDatabase)("Letting lifecycle", () =>
  layer(services, { excludeTestServices: true })("activation", (test) => {
    test.effect("applies the signed agreement and guarantor deed together on activation", () =>
      withLetting((f) =>
        Effect.gen(function* () {
          const db = yield* Database
          const { act, tenant, listingId, organisationId, branchId } = f
          const { id } = yield* act({
            _tag: "createTenancy",
            ...f.proposal,
            ...f.options,
            listingId,
            members: [
              ...f.proposal.members,
              { partyId: tenant, role: "guarantor", dateOfBirth: "1985-01-01" },
            ],
          })
          yield* verifyApplicant(f, "tenancy", id, 1)
          const subject = { id, kind: "tenancy", partyId: tenant } as const
          yield* act({
            _tag: "startReferencing",
            ...subject,
            version: 4,
            contactProof: "invitation",
            rerun: false,
          })
          yield* act({
            _tag: "recordReference",
            ...subject,
            version: 5,
            checkedOn: f.date,
            evidence: "report",
            outcome: "passed",
            annualIncomePence: 9000000n,
          })
          yield* certificates(f, id)
          const agreementId = yield* executeAgreement(f, id)
          const deedId = yield* executeAgreement(f, id, "guarantor_deed")
          const activation = {
            _tag: "activate",
            id,
            version: 8,
            agreementId,
            deedId,
            licenceCapacity: null,
            writtenTermsProof: "delivered",
            representativeId: null,
            replacementProof: null,
            holdingAction: null,
            consent: null,
            vatRegistered: true,
          } as const
          const requests = () =>
            db.query.workflowRequests.findMany({
              where: {
                organisationId,
                branchId,
                linkedEntityId: id,
                sourceId: { in: [agreementId, deedId] },
              },
            })
          yield* Effect.flip(act({ ...activation, deedId: agreementId }))
          const pending = yield* requests()
          assert.lengthOf(pending, 2)
          for (const row of pending) assert.isNull(row.acknowledgedAt)
          const key = crypto.randomUUID()
          yield* act(activation, key)
          yield* act(activation, key)
          const applied = yield* requests()
          assert.lengthOf(applied, 2)
          for (const row of applied) {
            assert.instanceOf(row.acknowledgedAt, Date)
            assert.equal(row.resultId, id)
          }
        }),
      ),
    )
    test.effect(
      "requires register and signatures, bills once, tracks first deposit and releases keys only after cleared funds",
      () =>
        withLetting((f) =>
          Effect.gen(function* () {
            const {
              actor,
              act,
              proposal,
              listingId,
              partyId,
              branchId,
              organisationId,
              date,
              propertyId,
              keySetId,
            } = f
            const db = yield* Database
            const { id: app } = yield* act({ _tag: "createApplication", listingId, ...proposal })
            const deposit = {
              _tag: "recordHoldingDeposit",
              id: app,
              version: 1,
              amountPence: 25000n,
              receivedOn: date,
              paymentReference: "holding",
            } as const
            yield* Effect.flip(act({ ...deposit, amountPence: 25001n }))
            yield* act(deposit)
            assert.equal((yield* getHolding(app))?.agreementDeadlineAt, addLondonDays(date, 14))
            yield* verifyApplicant(f, "application", app, 2)
            const key = crypto.randomUUID()
            const accept: Action<"acceptApplication"> = {
              _tag: "acceptApplication",
              id: app,
              version: 5,
            }
            const { id } = yield* act(accept, key)
            assert.equal((yield* act(accept, key)).id, id)
            yield* Effect.flip(act({ ...accept, version: 6 }, key))
            yield* Effect.flip(act(accept))
            const target = { tenancyId: id, branchId }
            const opened = yield* getTenancy(actor, id)
            assert.equal(opened.rentPence, 100001n)
            assert.equal(opened.status, "open")
            yield* act({ _tag: "updateTenancy", id, version: 1, ...proposal, ...f.options })
            const activate: Action<"activate"> = {
              _tag: "activate",
              id,
              version: 2,
              agreementId: "missing",
              deedId: null,
              licenceCapacity: null,
              writtenTermsProof: "delivered",
              representativeId: null,
              replacementProof: null,
              holdingAction: "apply_to_deposit",
              consent: "approval",
              vatRegistered: true,
            }
            yield* Effect.flip(act(activate))
            yield* certificates(f, id)
            yield* Effect.flip(act(activate))
            const agreementId = yield* executeAgreement(f, id)
            yield* runLettingReminders()
            assert.equal((yield* getHolding(app))?.refundDue, addLondonDays(date, 6))
            const live = { ...activate, agreementId, version: 3 }
            const agreement = () =>
              db.query.workflowRequests.findFirst({
                where: {
                  organisationId,
                  branchId,
                  kind: "tenancy_agreement_ast",
                  sourceId: agreementId,
                },
              })
            const pending = yield* agreement()
            assert.ok(pending)
            assert.equal(pending.linkedEntityId, id)
            const relink = (linkedEntityId: string) =>
              db
                .update(workflowRequests)
                .set({ linkedEntityId })
                .where(eq(workflowRequests.id, pending.id))
            yield* relink("other-tenancy")
            yield* Effect.flip(act(live))
            yield* relink(id)
            yield* Effect.flip(act({ ...live, consent: null }))
            assert.isNull((yield* agreement())?.acknowledgedAt)
            assert.isNull((yield* agreement())?.resultId)
            assert.isEmpty(yield* listTenancyInvoices(actor, target))
            assert.equal((yield* getTenancy(actor, id)).version, 3)
            const activateKey = crypto.randomUUID()
            yield* act(live, activateKey)
            yield* act(live, activateKey)
            const applied = yield* agreement()
            assert.instanceOf(applied?.acknowledgedAt, Date)
            assert.equal(applied?.resultId, id)
            assert.lengthOf(
              yield* db.query.outboxEvents.findMany({
                where: { organisationId, entityId: agreementId, topic: "esign.envelope.applied" },
              }),
              1,
            )
            const active = yield* getTenancy(actor, id)
            assert.equal(active.status, "active")
            assert.equal(active.nextRentDueDate, addLondonDays(date, 28))
            assert.equal(active.tdpDeadlineAt, addLondonDays(date, 29))
            assert.equal((yield* getHolding(app))?.status, "applied_to_deposit")
            const invoices = yield* listTenancyInvoices(actor, target)
            assert.equal(invoices.find((i) => i.kind === "rent_demand")?.totalPence, 100001n)
            assert.equal(invoices.find((i) => i.kind === "deposit_invoice")?.balancePence, 75000n)
            yield* Effect.flip(
              createCharge(actor, {
                ...target,
                idempotencyKey: "duplicate",
                kind: "rent_demand",
                description: "Rent demand",
                amountPence: 100001n,
                dueDate: date,
                vat: "exempt",
                inclusive: true,
              }),
            )
            const managementKeyId = "management_" + id
            yield* db
              .insert(keySets)
              .values({ id: managementKeyId, tag: "K101", propertyId, organisationId, branchId })
            const checkIn: Action<"checkIn"> = {
              _tag: "checkIn",
              id,
              version: active.version,
              inspection: {
                date,
                keySetId,
                managementKeyId,
                inventory: "report",
                recipientPartyId: partyId,
                alarmTestProof: "tested",
                readings: [{ utility: "electric", reading: "320.2", photo: "image" }],
                landlordReceipt: null,
                overrideReason: null,
              },
            }
            yield* Effect.flip(act(checkIn))
            yield* Effect.flip(
              lettingsAct(
                { ...actor, role: "negotiator" },
                {
                  requestId: crypto.randomUUID(),
                  action: {
                    ...checkIn,
                    inspection: { ...checkIn.inspection, overrideReason: "manager" },
                  },
                },
              ),
            )
            assert.isEmpty(yield* listTenancyKeys(actor, id))
            const version = Effect.map(getTenancy(actor, id), (t) => t.version)
            const contact = {
              requestId: crypto.randomUUID(),
              listingId,
              activeTenancyId: id,
              kind: "person",
              displayName: "Deposit payer",
              email: "payer@example.test",
              phone: null,
            } as const
            yield* Effect.flip(lettingsAddContact(actor, { ...contact, activeTenancyId: "other" }))
            yield* Effect.flip(lettingsAddContact({ ...actor, role: "negotiator" }, contact))
            const payer = yield* lettingsAddContact(actor, contact)
            const funds = {
              _tag: "recordFunds",
              id,
              paidOn: date,
              paymentReference: "paid",
              payerPartyId: partyId,
            } as const
            yield* act({
              ...funds,
              kind: "deposit",
              amountPence: 75000n,
              version: yield* version,
              payerPartyId: payer.id,
            })
            yield* act({ ...funds, kind: "rent", amountPence: 100001n, version: yield* version })
            yield* act({
              _tag: "protectDeposit",
              id,
              tdpReference: "DPS001",
              version: yield* version,
              evidence: "certificate",
            })
            const serve = {
              _tag: "servePI",
              id,
              version: yield* version,
              evidence: "pack",
              recipients: [partyId],
            } as const
            yield* Effect.flip(act(serve))
            yield* act({ ...serve, recipients: [partyId, payer.id] })
            yield* act({ ...checkIn, version: yield* version })
            assert.equal((yield* listTenancyKeys(actor, id))[0]?.keySetId, keySetId)
            assert.lengthOf(yield* db.query.diaryEvents.findMany({ where: { propertyId } }), 2)
            assert.isNotNull((yield* getTenancy(actor, id)).prescribedInfoServedAt)
            yield* Effect.flip(act({ ...checkIn, version: yield* version }))
          }),
        ),
    )
  }),
)
