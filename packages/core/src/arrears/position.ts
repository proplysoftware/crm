import { Effect, Schema } from "effect"
import {
  DecantMessages,
  DecantReviewRows,
  LifecycleRows,
  RentPosition,
  SourceTables,
} from "@proply/contracts/arrears"
import {
  and,
  bankAccounts,
  bankPayments,
  Database,
  eq,
  gt,
  inArray,
  lettingInvoices,
  ne,
  parties,
  paymentAllocations,
  sql,
} from "@proply/db"
import { londonDate } from "../appraisal/domain/dates"
import { bankGate } from "./calendar"
import { type Account, mergeAbatement, scope, sourceError } from "./store"

export const sources = Effect.gen(function* () {
  const q = (yield* Database).$client
  const [result] =
    yield* q`select to_regclass('tenancy_lifecycles') is not null as lifecycle, to_regclass('decant_handoffs') is not null as decants,to_regclass('decant_cases') is not null as "decantCases"`.pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(SourceTables)),
      Effect.mapError(sourceError),
    )
  if (!result) return yield* sourceError()
  return result
})
export const readPosition = Effect.fn("Arrears.readPosition")(function* (
  account: Account,
  at: Date,
  locking = false,
) {
  const db = yield* Database
  const ctx = scope(account)
  const { tenancyId } = account
  const today = londonDate(at)
  const t = yield* db.query.tenancies
    .findFirst({ where: { ...ctx, id: tenancyId, archivedAt: { isNull: true } } })
    .pipe(Effect.orDie)
  if (!t || t.serviceLevel === "let_only") return yield* sourceError()
  const property = yield* db.query.properties
    .findFirst({ where: { ...ctx, id: t.propertyId } })
    .pipe(Effect.orDie)
  const roster = yield* db.query.tenancyParties
    .findMany({ where: { tenancyId } })
    .pipe(Effect.orDie)
  const people = yield* db
    .select()
    .from(parties)
    .where(
      and(
        eq(parties.organisationId, ctx.organisationId),
        inArray(parties.id, [t.landlordPartyId, ...roster.map((x) => x.partyId)]),
      ),
    )
    .pipe(Effect.orDie)
  const landlord = people.find((x) => x.id === t.landlordPartyId)
  if (
    !property ||
    !landlord ||
    !roster.some((x) => x.partyId === t.leadTenantId && x.role === "lead_tenant")
  )
    return yield* sourceError()
  const recipients = [
    {
      id: landlord.id,
      name: landlord.displayName,
      role: "landlord",
      email: landlord.email,
      phone: landlord.phone,
      birthDate: null,
      movedOutDate: null,
    },
    ...roster
      .filter((member) => !member.movedInDate || member.movedInDate <= today)
      .map((member) => {
        const person = people.find((x) => x.id === member.partyId)
        return {
          id: member.partyId,
          name: person?.displayName,
          email: person?.email,
          phone: person?.phone,
          role:
            person?.kind === "company" && member.role === "lead_tenant" ? "company" : member.role,
          birthDate: member.dateOfBirth,
          movedOutDate: member.movedOutDate,
        }
      }),
  ]
  const tables = yield* sources
  const q = db.$client
  const [lifecycle] = tables.lifecycle
    ? yield* q`SELECT state FROM tenancy_lifecycles WHERE organisation_id=${ctx.organisationId} AND branch_id=${ctx.branchId} AND tenancy_id=${tenancyId}`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(LifecycleRows)),
        Effect.mapError(sourceError),
      )
    : []
  const [review] = tables.decantCases
    ? yield* q`select exists(select 1 from decant_cases where organisation_id=${ctx.organisationId} and branch_id=${ctx.branchId} and tenancy_id=${tenancyId} and property_id=${t.propertyId} and active and state->>'arrearsHeld'='true' and state->'abatement'='null'::jsonb) as held`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(DecantReviewRows)),
        Effect.mapError(sourceError),
      )
    : []
  const edges = tables.decants
    ? yield* q`SELECT payload FROM decant_handoffs WHERE topic IN ('tenancy.rent_abatement.activated','tenancy.rent_abatement.ended') AND payload->>'organisationId'=${ctx.organisationId} AND payload->>'branchId'=${ctx.branchId} AND payload->>'tenancyId'=${tenancyId} ORDER BY version`.pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(DecantMessages)),
        Effect.mapError(sourceError),
      )
    : []
  const windows = yield* db.query.rentAbatements
    .findMany({ where: { ...ctx, tenancyId } })
    .pipe(Effect.orDie)
  const state = edges.reduce((s, e) => mergeAbatement(s, e.payload), account.state)
  const bills = db
    .select()
    .from(lettingInvoices)
    .where(
      and(
        eq(lettingInvoices.organisationId, ctx.organisationId),
        eq(lettingInvoices.branchId, ctx.branchId),
        eq(lettingInvoices.tenancyId, tenancyId),
        eq(lettingInvoices.propertyId, t.propertyId),
        eq(lettingInvoices.kind, "rent_demand"),
        ne(lettingInvoices.status, "cancelled"),
      ),
    )
    .orderBy(lettingInvoices.dueDate, lettingInvoices.invoiceNumber)
  const invoices = yield* (locking ? bills.for("update") : bills).pipe(Effect.orDie)
  const payments =
    invoices.length === 0
      ? []
      : yield* db
          .select({
            id: paymentAllocations.id,
            invoiceId: paymentAllocations.invoiceId,
            paymentDate: bankPayments.paymentDate,
            amountPence: paymentAllocations.amountPence,
            reversed: sql<boolean>`EXISTS(SELECT 1 FROM journal_entries r WHERE r.reverses_entry_id = ${paymentAllocations.journalEntryId}) OR EXISTS(SELECT 1 FROM bank_payments c WHERE c.original_receipt_id=${bankPayments.id})`,
          })
          .from(paymentAllocations)
          .innerJoin(bankPayments, eq(bankPayments.id, paymentAllocations.bankPaymentId))
          .where(
            and(
              eq(bankPayments.organisationId, ctx.organisationId),
              eq(bankPayments.branchId, ctx.branchId),
              inArray(
                paymentAllocations.invoiceId,
                invoices.map((i) => i.id),
              ),
            ),
          )
          .pipe(Effect.orDie)
  const banks = db
    .select()
    .from(bankAccounts)
    .where(
      and(
        eq(bankAccounts.organisationId, ctx.organisationId),
        eq(bankAccounts.branchId, ctx.branchId),
        eq(bankAccounts.accountType, "client_account"),
      ),
    )
  const [bank] = yield* (locking ? banks.for("update") : banks).pipe(Effect.orDie)
  if (!bank) return yield* sourceError()
  const suspense = yield* db
    .select({
      id: bankPayments.id,
      paymentDate: bankPayments.paymentDate,
      amountPence: bankPayments.unallocatedPence,
      narrative: bankPayments.reference,
    })
    .from(bankPayments)
    .where(
      and(
        eq(bankPayments.bankAccountId, bank.id),
        eq(bankPayments.organisationId, ctx.organisationId),
        eq(bankPayments.branchId, ctx.branchId),
        eq(bankPayments.direction, "in"),
        gt(bankPayments.unallocatedPence, 0n),
        sql`NOT EXISTS(SELECT 1 FROM bank_payments c WHERE c.original_receipt_id=${bankPayments.id})`,
      ),
    )
    .pipe(Effect.orDie)
  const life = lifecycle?.state
  const status = ["terminated", "cancelled", "open"].includes(t.status)
    ? t.status
    : (life?.stage ?? t.status)
  const position = yield* Schema.decodeUnknownEffect(Schema.toType(RentPosition))({
    ...ctx,
    tenancyId,
    propertyId: t.propertyId,
    bankAccountId: bank.id,
    reference: t.reference,
    paymentReference: t.tenantBankReference ?? t.reference,
    address: [property.line1, property.line2, property.town, property.postcode]
      .filter(Boolean)
      .join(", "),
    postcode: property.postcode,
    status,
    serviceLevel: t.serviceLevel,
    tenancyType: t.tenancyType,
    jurisdiction: t.jurisdiction,
    rentPence: t.rentPence,
    rentFrequencyCount: t.rentFrequencyCount,
    rentFrequencyUnit: t.rentFrequencyUnit,
    parties: recipients,
    demands: invoices.map((i) => ({
      ...i,
      allocations: payments.filter((a) => a.invoiceId === i.id),
    })),
    suspense,
    deceased: life?.deceased != null,
    decantReview: review?.held ?? false,
    accountingHold: windows.some(
      (w) =>
        w.startDate <= today &&
        (!w.endDate ||
          w.permanent ||
          w.endDate > today ||
          !state.decantReleases.includes(w.decantId)),
    ),
    depositSettled: t.depositPence === 0n || life?.settlement?.stage === "released",
    feedImportedAt: bank.latestFeedAt?.toISOString() ?? null,
    feedSucceeded: bank.latestFeedAt !== null,
  }).pipe(Effect.mapError(sourceError))
  const check = yield* db.query.arrearsBankChecks
    .findFirst({ where: { ...ctx, bankAccountId: bank.id, day: today } })
    .pipe(Effect.orDie)
  const branchPolicy = yield* db.query.accountingPolicies
    .findFirst({ where: { branchId: ctx.branchId } })
    .pipe(Effect.orDie)
  const policy = account.policy
  const region = branchPolicy?.region ?? policy.region
  if (region !== "england_wales" && region !== "scotland" && region !== "northern_ireland")
    return yield* sourceError()
  const gate = bankGate(
    at,
    region,
    bank.latestFeedAt,
    check?.confirmedAt ?? null,
    check?.aborted ?? false,
  )
  const current: Account = { ...account, state, policy: { ...policy, region } }
  return { account: current, position, gate, today, at, life, lifecycleAvailable: tables.lifecycle }
})
export type Review = Effect.Success<ReturnType<typeof readPosition>>
