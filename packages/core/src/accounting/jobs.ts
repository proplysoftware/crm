import { Effect, Result } from "effect"
import {
  and,
  eq,
  inArray,
  isNotNull,
  lte,
  tenancies,
  billingAccounts,
  Database,
  asc,
  sql,
} from "@proply/db"
import { addLondonDays } from "../appraisal/domain/dates"
import { sweepComplaints } from "./complaints"
import { FINANCE, GOVERNANCE, SIGNING } from "./config"
import { raiseScheduled } from "./batch"
import { atomic, scope, tenancy, today } from "./shared"
import { purgeSignatures } from "./privacy"
import { runSigning } from "./signing-jobs"

export const billDueRent = Effect.fn("Accounts.billDueRent")(function* () {
  const db = yield* Database
  const horizon = addLondonDays(yield* today, FINANCE.billingHorizon)
  const rows = yield* db
    .select({ t: tenancies })
    .from(tenancies)
    .innerJoin(
      billingAccounts,
      and(
        eq(billingAccounts.tenancyId, tenancies.id),
        eq(billingAccounts.branchId, tenancies.branchId),
        eq(billingAccounts.organisationId, tenancies.organisationId),
      ),
    )
    .where(
      and(
        eq(billingAccounts.autoBill, true),
        inArray(tenancies.status, ["active", "ending"]),
        inArray(tenancies.serviceLevel, ["rent_collection", "fully_managed"]),
        isNotNull(tenancies.nextRentDueDate),
        sql`not exists (select 1 from accounting_rent_abatements a where a.tenancy_id=${tenancies.id} and (a.end_date is null or a.permanent) and a.start_date<=${horizon}::date)`,
        lte(tenancies.nextRentDueDate, horizon),
      ),
    )
    .orderBy(asc(tenancies.nextRentDueDate))
    .limit(FINANCE.batch)
    .pipe(Effect.orDie)
  let count = 0
  for (const { t } of rows) {
    const ctx = { ...scope(t), userId: null }
    const result = yield* Effect.result(
      atomic(
        Effect.gen(function* () {
          const current = yield* tenancy(ctx, t.id)
          const dueDate = current.nextRentDueDate
          if (
            !dueDate ||
            !["active", "ending"].includes(current.status) ||
            current.rentPence <= 0n ||
            dueDate > horizon ||
            dueDate !== t.nextRentDueDate ||
            (current.vacateDate && dueDate > current.vacateDate)
          )
            return 0
          const setting = yield* db.query.billingAccounts
            .findFirst({ where: { ...scope(ctx), tenancyId: t.id } })
            .pipe(Effect.orDie)
          if (!setting?.autoBill || current.serviceLevel === "let_only") return 0
          yield* raiseScheduled(ctx, t.id, dueDate, current.rentPence)
          return 1
        }),
      ),
    )
    if (Result.isSuccess(result)) count += result.success
    else yield* Effect.logWarning("Rent demand held", t.id, result.failure.code)
  }
  return count
})
export const ACCOUNTING_JOBS = [
  { name: "wf08-demand-generation", intervalMs: FINANCE.interval, run: billDueRent() },
  { name: "wf08-private-signature-purge", intervalMs: SIGNING.retry, run: purgeSignatures() },
  { name: "wf08-envelope-processing", intervalMs: SIGNING.workerInterval, run: runSigning() },
  { name: "wf08-complaint-alerts", intervalMs: GOVERNANCE.interval, run: sweepComplaints() },
] as const
