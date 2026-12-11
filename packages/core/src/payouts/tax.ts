import { Effect } from "effect"
import type { Command, TaxReport } from "@proply/contracts/payouts"
import { and, eq, journalEntries, journalLines, payoutStatements } from "@proply/db"
import { requireRole } from "../platform"
import { publicLinks } from "../appraisal/services/messages"
import { PAYOUTS as C } from "./config"
import { conflict, missing, pounds, sum } from "./domain"
import { renderPdf, saveFile } from "./files"
import { payeeFor, notify } from "./setup"
import { type Desk, findStatement, invalidStored, result, signal } from "./shared"

export function nrlPeriod(day: string) {
  const year = Number(day.slice(0, 4))
  const monthDay = day.slice(5)
  const end = monthDay <= C.quarterEnds[0] ? year : year + 1
  const quarter = C.quarterEnds.find((d) => monthDay <= d)
  return { yearEnd: end + "-03-31", due: end + "-07-05", quarter: year + "-" + quarter }
}

export const taxReports = Effect.fn("Payout.taxReports")(function* (ctx: Desk) {
  const postings = yield* ctx.db
    .select({
      id: payoutStatements.id,
      ownerId: payoutStatements.ownerId,
      entryId: journalEntries.id,
      day: journalEntries.entryDate,
      tax: journalLines.creditPence,
    })
    .from(payoutStatements)
    .innerJoin(
      journalEntries,
      and(
        eq(journalEntries.id, payoutStatements.taxEntryId),
        eq(journalEntries.sourceId, payoutStatements.id),
        eq(journalEntries.sourceType, "nrl_withholding"),
        eq(journalEntries.organisationId, payoutStatements.organisationId),
        eq(journalEntries.branchId, payoutStatements.branchId),
      ),
    )
    .innerJoin(
      journalLines,
      and(
        eq(journalLines.journalEntryId, journalEntries.id),
        eq(journalLines.account, "suspense"),
        eq(journalLines.tag, "hmrc_nrl_payable"),
        eq(journalLines.partyId, payoutStatements.ownerId),
      ),
    )
    .where(
      and(
        eq(payoutStatements.branchId, ctx.scope.branchId),
        eq(payoutStatements.organisationId, ctx.scope.organisationId),
      ),
    )
    .orderBy(journalEntries.entryDate, payoutStatements.id)
    .pipe(Effect.orDie)
  if (!postings.length) return []
  const reversals = yield* ctx.db.query.journalEntries
    .findMany({
      where: { ...ctx.scope, reversesEntryId: { in: postings.map((p) => p.entryId) } },
      columns: { reversesEntryId: true },
    })
    .pipe(Effect.orDie)
  const reversed = new Set(reversals.map((r) => r.reversesEntryId))
  const issued = yield* ctx.db.query.payoutFiles
    .findMany({ where: { ...ctx.scope, kind: "nrl6" }, columns: { id: true } })
    .pipe(Effect.orDie)
  const issuedIds = new Set(issued.map((i) => i.id))
  const groups = new Map<string, typeof postings>()
  for (const row of postings) {
    if (reversed.has(row.entryId)) continue
    const key = row.ownerId + "/" + nrlPeriod(row.day).yearEnd
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  const reports: TaxReport[] = []
  for (const rows of groups.values()) {
    const first = rows[0]
    if (!first) return yield* invalidStored()
    const { yearEnd, due } = nrlPeriod(first.day)
    const byQuarter = new Map<string, bigint>()
    for (const row of rows) {
      const { quarter } = nrlPeriod(row.day)
      byQuarter.set(quarter, (byQuarter.get(quarter) ?? 0n) + row.tax)
    }
    reports.push({
      statementId: first.id,
      ownerId: first.ownerId,
      yearEnd,
      due,
      issued: issuedIds.has(first.id),
      tax: sum(rows.map((r) => r.tax)),
      quarters: Array.from(byQuarter, ([end, tax]) => ({ end, tax })),
    })
  }
  return reports
})

export const issueTaxCertificate = Effect.fn("Payout.issueTaxCertificate")(function* (
  ctx: Desk,
  input: Command<"issueTaxCertificate">,
) {
  yield* requireRole(ctx.actor, ["admin", "manager"])
  const statement = yield* findStatement(ctx, input.statementId)
  const report = (yield* taxReports(ctx)).find((r) => r.statementId === statement.id)
  if (!report) return yield* missing()
  if (
    report.issued ||
    report.yearEnd >= ctx.today ||
    report.yearEnd !== input.yearEnd ||
    report.tax !== input.tax ||
    !input.declaration
  )
    return yield* conflict(
      "Verify the completed year and the total against the quarterly returns before issuing a certificate.",
    )
  const other = yield* ctx.db.query.payoutStatements
    .findFirst({
      where: {
        organisationId: ctx.scope.organisationId,
        ownerId: statement.ownerId,
        branchId: { ne: ctx.scope.branchId },
        taxEntryId: { isNotNull: true },
      },
      columns: { id: true },
    })
    .pipe(Effect.orDie)
  if (other)
    return yield* conflict(
      "This landlord has deductions at another branch. Reconcile the agency-wide return before issuing a combined certificate.",
    )
  const organisation = yield* ctx.db.query.organisations
    .findFirst({ where: { id: ctx.scope.organisationId } })
    .pipe(Effect.orDie)
  if (!organisation) return yield* missing()
  const issuer = yield* ctx.db.query.user
    .findFirst({ where: { id: ctx.actor.userId }, columns: { name: true } })
    .pipe(Effect.orDie)
  const owner = yield* payeeFor(ctx, statement.ownerId)
  const ref = "NRL6-" + report.yearEnd.slice(0, 4) + "-" + statement.number
  const bytes = yield* renderPdf(ref, ({ row, wrap }) => {
    row("Non-resident Landlords Scheme", "Certificate of tax liability", true)
    row("Year ended", report.yearEnd)
    row("Reference", ref)
    row("Non-resident landlord", "", true)
    wrap(owner.name)
    wrap(input.ownerAddress)
    row("Letting agent", "", true)
    wrap(organisation.name)
    wrap(input.agencyAddress)
    row("Tax liability by quarter", "", true)
    for (const quarter of report.quarters)
      row("Quarter ended " + quarter.end, "£" + pounds(quarter.tax))
    row("Annual tax liability", "£" + pounds(report.tax), true)
    wrap("I declare that the particulars given in this certificate are correct and complete.")
    wrap(
      "Declared by " +
        (issuer?.name ?? ctx.actor.userId) +
        " on behalf of " +
        organisation.name +
        " on " +
        ctx.today +
        ".",
    )
  })
  const sha256 = yield* saveFile(ctx, statement.id, "nrl6", ref + ".pdf", bytes)
  yield* signal(ctx, "accounts.nrl.certificate_issued", {
    id: statement.id,
    partyId: statement.ownerId,
    amount: report.tax,
    sha256,
    reason: report.yearEnd,
  })
  const links = yield* publicLinks
  yield* notify(
    ctx,
    statement.ownerId,
    statement.id,
    "Annual tax certificate",
    "Your tax certificate for the year ended " +
      report.yearEnd +
      " is available in the landlord portal. " +
      links.residentUrl +
      "/#landlord-statements",
  )
  return result(statement.id)
})
