import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  Delivery,
  type CaseSummary,
  type CaseDetail,
  type ResidentAccount,
  type ListInput,
} from "@proply/contracts/arrears"
import {
  and,
  arrearsCases,
  arrearsResidents,
  bankAccounts,
  Database,
  eq,
  gt,
  inArray,
  isNull,
  ne,
  tenancies,
} from "@proply/db"
import { now, requireBranchAccess, decodeStored } from "../platform"
import { ARREARS_CONFIG as C } from "./arrears-config"
import { days } from "./calendar"
import { repaymentsDue, sumPostings } from "./finance"
import { readPosition, type Review } from "./position"
import { activePlan, blockers, overdue, principal, readiness, tenants } from "./rules"
import { checkStaff, decodeCase, findCase, readPostings, sourceError } from "./store"

const summarise = (review: Review): CaseSummary => {
  const { position: p, account: a, at, today, gate } = review
  const due = overdue(p, today)
  return {
    id: a.id,
    tenancyId: a.tenancyId,
    branchId: a.branchId,
    version: a.version,
    reference: p.reference,
    bankAccountId: p.bankAccountId,
    address: p.address,
    principalPence: principal(due),
    ageDays: due[0] ? days(due[0].dueDate, today) : 0,
    gate,
    blockedBy: blockers(p, a.state, today, at, a.policy.region),
    stage: a.state.stage,
    status: a.state.outcome,
    deadline:
      a.state.insurerReference || a.state.outcome === "cleared" ? null : a.state.rgiDeadline,
    hasPlan: !!activePlan(a.state),
  }
}
export const listArrears = Effect.fn("Arrears.list")(function* (
  actor: StaffActor,
  input: ListInput,
  when?: Date,
) {
  yield* checkStaff(actor)
  if (input.branchId) yield* requireBranchAccess(actor, input.branchId)
  const db = yield* Database
  const ids = input.branchId ? [input.branchId] : [...actor.branchIds]
  const banks = yield* db
    .select({ id: bankAccounts.id })
    .from(bankAccounts)
    .where(
      and(
        eq(bankAccounts.organisationId, actor.organisationId),
        inArray(bankAccounts.branchId, ids),
        eq(bankAccounts.accountType, "client_account"),
      ),
    )
    .limit(1)
    .pipe(Effect.orDie)
  const rows = yield* db
    .select({ row: arrearsCases })
    .from(arrearsCases)
    .innerJoin(
      tenancies,
      and(
        eq(arrearsCases.tenancyId, tenancies.id),
        eq(arrearsCases.organisationId, tenancies.organisationId),
        eq(arrearsCases.branchId, tenancies.branchId),
      ),
    )
    .where(
      and(
        eq(arrearsCases.organisationId, actor.organisationId),
        inArray(arrearsCases.branchId, ids),
        ne(tenancies.serviceLevel, "let_only"),
        isNull(tenancies.archivedAt),
        input.cursor ? gt(arrearsCases.id, input.cursor) : undefined,
        input.tenancyId ? eq(arrearsCases.tenancyId, input.tenancyId) : undefined,
      ),
    )
    .orderBy(arrearsCases.id)
    .limit(C.pageSize + 1)
    .pipe(Effect.orDie)
  const at = when ?? (yield* now)
  const items = yield* Effect.forEach(
    rows.slice(0, C.pageSize),
    ({ row }) =>
      decodeCase(row).pipe(
        Effect.flatMap((account) => readPosition(account, at)),
        Effect.map(summarise),
      ),
    { concurrency: C.listConcurrency },
  )
  return {
    items,
    sourceReady: banks.length > 0,
    nextCursor: rows.length > C.pageSize ? (items.at(-1)?.id ?? null) : null,
  }
})
const interestBalance = Effect.fn("Arrears.interestBalance")(function* (review: Review) {
  const { position: p } = review
  const rows = yield* (yield* Database).query.lettingInvoices
    .findMany({
      where: {
        organisationId: p.organisationId,
        branchId: p.branchId,
        tenancyId: p.tenancyId,
        kind: "late_interest",
        status: { ne: "cancelled" },
      },
    })
    .pipe(Effect.orDie)
  return rows.reduce((n, x) => n + x.balancePence, 0n)
})
export const getArrearsCase = Effect.fn("Arrears.get")(function* (
  actor: StaffActor,
  id: string,
  when?: Date,
) {
  const db = yield* Database
  const row = yield* findCase(actor, id)
  const review = yield* readPosition(yield* decodeCase(row), when ?? (yield* now))
  const { account: a, position: p, at, today } = review
  const postings = yield* readPostings(a)
  const log = yield* db.query.auditEvents
    .findMany({
      where: { organisationId: actor.organisationId, entityType: "arrears", entityId: id },
      orderBy: { createdAt: "desc" },
    })
    .pipe(Effect.orDie)
  const rows = yield* db.query.arrearsDeliveries
    .findMany({ where: { caseId: id }, orderBy: { createdAt: "desc" } })
    .pipe(Effect.orDie)
  const deliveries = yield* decodeStored(Schema.Array(Delivery), {
    table: "arrears_deliveries",
    rowId: id,
  })(rows.map((x) => ({ ...x, createdAt: x.createdAt.toISOString() }))).pipe(
    Effect.mapError(sourceError),
  )
  return {
    summary: summarise(review),
    lifecycleAvailable: review.lifecycleAvailable,
    lifecycle: review.life
      ? { notice: review.life.notice, possession: review.life.possession }
      : null,
    state: a.state,
    policy: a.policy,
    readiness: readiness(p, a.state, today, at, a.policy.region),
    parties: p.parties,
    demands: p.demands,
    rentPence: p.rentPence,
    interestPence: yield* interestBalance(review),
    indemnifiedPence: sumPostings(postings, "rgi_claim_payout"),
    recoveries: yield* repaymentsDue(review),
    deliveries,
    postings,
    abatement: a.state.abatements,
    history: log.map((x) => ({
      action: x.action,
      at: x.createdAt.toISOString(),
      detail: x.detail,
    })),
  } satisfies CaseDetail
})
export const residentRentAccounts = Effect.fn("Arrears.resident")(function* (userId: string) {
  const db = yield* Database
  const user = yield* db.query.user
    .findFirst({ where: { id: userId, emailVerified: true } })
    .pipe(Effect.orDie)
  const accounts: ResidentAccount[] = []
  if (!user) return accounts
  const links = yield* db
    .select({ row: arrearsCases, partyId: arrearsResidents.partyId })
    .from(arrearsResidents)
    .innerJoin(arrearsCases, eq(arrearsCases.id, arrearsResidents.caseId))
    .where(eq(arrearsResidents.userId, userId))
    .pipe(Effect.orDie)
  const at = yield* now
  for (const link of links) {
    const review = yield* readPosition(yield* decodeCase(link.row), at)
    const { position: p, account: a, today } = review
    if (["terminated", "cancelled", "open"].includes(p.status)) continue
    const person = [...tenants(p, today), ...p.parties.filter((x) => x.role === "landlord")].find(
      (x) => x.id === link.partyId,
    )
    if (
      !person ||
      person.email?.toLowerCase() !== user.email.toLowerCase() ||
      (p.deceased && person.role !== "landlord")
    )
      continue
    const plan = activePlan(a.state)
    accounts.push({
      role: person.role === "landlord" ? "landlord" : "tenant",
      reference: p.reference,
      principalPence: principal(overdue(p, today)),
      interestPence: yield* interestBalance(review),
      demands: p.demands.map((d) => ({
        dueDate: d.dueDate,
        totalPence: d.totalPence,
        balancePence: d.balancePence,
      })),
      paidCount: plan?.paidCount ?? 0,
      ...(plan ? { instalments: plan.instalments } : {}),
      landlordAlert: person.role === "landlord" && a.state.stage >= 3 && a.state.outcome === "open",
    })
  }
  return accounts
})
