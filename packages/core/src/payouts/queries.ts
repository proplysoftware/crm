import { Effect, Schema } from "effect"
import { LettingsServiceLevel, type StaffActor } from "@proply/contracts/appraisal"
import type { PayoutDesk } from "@proply/contracts/payouts"
import {
  and,
  Database,
  desc,
  eq,
  inArray,
  isNull,
  isNotNull,
  instructions,
  properties,
  parties,
  payoutPayees,
  payoutStatements,
  sql,
  staffMemberships,
  tenancies,
  user,
} from "@proply/db"
import { Transaction } from "../platform"
import { PAYOUTS as C } from "./config"
import { missing } from "./domain"
import { bankKey, loadFile, readProof } from "./files"
import { exportFile } from "./runs"
import { taxReports } from "./tax"
import { managedVacancy, ownersAt, portalMatches, sameContact, verifiedContact } from "./setup"
import { topUpRef, contextFor, decodeSnapshot, invalidStored, type Statement } from "./shared"

const groupBy = <T>(rows: readonly T[], keyOf: (row: T) => string) => {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const key = keyOf(row)
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return groups
}

const present = Effect.fn("Payout.present")(function* (row: Statement) {
  const snapshot = yield* decodeSnapshot(row)
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    cutoff: row.cutoff,
    snapshot,
    sha256: row.sha256,
    settledAt: row.settledAt?.toISOString() ?? null,
  }
})

export const payoutDesk = Effect.fn("Payout.desk")(function* (
  actor: StaffActor,
  requested: string | null,
) {
  const branchId = requested ?? actor.branchIds[0]
  if (!branchId) return yield* missing()
  const ctx = yield* contextFor(actor, branchId)
  const { scope, db } = ctx
  const branches = yield* db.query.branches
    .findMany({
      where: { organisationId: actor.organisationId, id: { in: [...actor.branchIds] } },
      orderBy: { name: "asc" },
    })
    .pipe(Effect.orDie)
  if (!branches.some((b) => b.id === branchId)) return yield* missing()
  const accounts = yield* db
    .select({
      id: staffMemberships.userId,
      role: staffMemberships.role,
      branches: staffMemberships.branchIds,
      name: user.name,
    })
    .from(staffMemberships)
    .leftJoin(user, eq(user.id, staffMemberships.userId))
    .where(eq(staffMemberships.organisationId, actor.organisationId))
    .pipe(Effect.orDie)
  const limits = yield* db.query.payoutLimits.findMany({ where: scope }).pipe(Effect.orDie)
  const staff = accounts
    .filter(
      (s) => s.branches.includes(branchId) && ["admin", "manager", "accounts"].includes(s.role),
    )
    .map((s) => ({
      id: s.id,
      name: s.name ?? s.id,
      limit: limits.find((l) => l.userId === s.id)?.limit ?? 0n,
    }))
  const position = yield* ctx.ledger.bank(actor, { branchId, bank: "client_account" })
  const plans = yield* db.query.payoutSchedules.findMany({ where: scope }).pipe(Effect.orDie)
  const locations = yield* db
    .selectDistinct({
      propertyId: properties.id,
      line1: properties.line1,
      town: properties.town,
      postcode: properties.postcode,
      instructionId: tenancies.instructionId,
      service: tenancies.serviceLevel,
      minimumBalance: tenancies.lettingMinimumBalancePence,
    })
    .from(properties)
    .innerJoin(tenancies, eq(tenancies.propertyId, properties.id))
    .where(
      and(
        eq(properties.branchId, branchId),
        eq(properties.organisationId, actor.organisationId),
        eq(tenancies.branchId, branchId),
        eq(tenancies.organisationId, actor.organisationId),
        isNull(properties.archivedAt),
        isNull(tenancies.archivedAt),
        inArray(tenancies.status, ["active", "ending"]),
      ),
    )
    .orderBy(properties.line1)
    .pipe(Effect.orDie)
  const occupied = new Set(locations.map((t) => t.propertyId))
  const managed = yield* db
    .selectDistinct({
      propertyId: properties.id,
      line1: properties.line1,
      town: properties.town,
      postcode: properties.postcode,
    })
    .from(properties)
    .innerJoin(instructions, eq(instructions.propertyId, properties.id))
    .where(
      and(
        eq(properties.organisationId, scope.organisationId),
        eq(properties.branchId, branchId),
        eq(instructions.organisationId, scope.organisationId),
        eq(instructions.branchId, branchId),
        eq(instructions.kind, "lettings"),
        isNotNull(instructions.signedAt),
        isNull(instructions.revokedAt),
        isNull(properties.archivedAt),
      ),
    )
    .orderBy(properties.line1)
    .pipe(Effect.orDie)
  for (const location of managed) {
    if (occupied.has(location.propertyId)) continue
    const instruction = yield* managedVacancy(ctx, location.propertyId)
    if (instruction)
      locations.push({
        ...location,
        instructionId: instruction.id,
        service: "fully_managed",
        minimumBalance: 0n,
      })
  }
  const propertyPlans = yield* Effect.forEach(locations, (t) =>
    Effect.gen(function* () {
      const plan = plans.find((p) => p.propertyId === t.propertyId)
      const owners = (yield* ownersAt(ctx, t.propertyId)).filter((l) => l.role === "owner")
      const service = yield* Schema.decodeUnknownEffect(LettingsServiceLevel)(t.service).pipe(
        Effect.mapError(invalidStored),
      )
      return {
        propertyId: t.propertyId,
        address: [t.line1, t.town, t.postcode].join(", "),
        instructionId: t.instructionId,
        service,
        owners: owners.map((o) => ({ id: o.party.id, name: o.party.displayName, share: o.share })),
        cadence: plan?.cadence ?? null,
        region: plan?.region ?? ("england-and-wales" as const),
        minimumBalance: plan?.minimumBalance ?? t.minimumBalance,
        threshold: plan?.threshold ?? C.threshold,
        retention: plan?.retention ?? 0n,
        due: plan?.due ?? null,
        completed: plan?.due === null,
        emitZero: plan?.emitZero ?? false,
      }
    }),
  )
  const reviews = yield* db.query.payoutDeductions.findMany({ where: scope }).pipe(Effect.orDie)
  const deductions = yield* db.query.statementItems
    .findMany({ where: { ...scope, kind: "contractor", statementId: { isNull: true } } })
    .pipe(Effect.orDie)
  const invoices = deductions.length
    ? yield* db.query.lettingInvoices
        .findMany({
          where: {
            ...scope,
            id: { in: deductions.flatMap((d) => (d.invoiceId ? [d.invoiceId] : [])) },
          },
        })
        .pipe(Effect.orDie)
    : []
  const recipients = yield* db.query.payoutPayees
    .findMany({ where: scope, orderBy: { name: "asc" } })
    .pipe(Effect.orDie)
  const banks = yield* db.query.payoutBanks
    .findMany({
      where: scope,
      columns: {
        id: true,
        partyId: true,
        lastFour: true,
        status: true,
        cooldownUntil: true,
        maker: true,
        proof: true,
      },
    })
    .pipe(Effect.orDie)
  const bankById = new Map(banks.map((b) => [b.id, b]))
  const owners = new Set(
    (yield* db.query.payoutOwners
      .findMany({ where: scope, columns: { partyId: true } })
      .pipe(Effect.orDie)).map((o) => o.partyId),
  )
  const bankingEnabled = !!(yield* bankKey)
  const candidates = yield* portalMatches(ctx)
  const payees = yield* Effect.forEach(recipients, (r) =>
    Effect.gen(function* () {
      const bank = bankById.get(r.bankId ?? "")
      const proof =
        bankingEnabled &&
        actor.role === "admin" &&
        bank?.status === "verified" &&
        bank.maker !== actor.userId &&
        bank.cooldownUntil > ctx.at &&
        bank.proof
          ? yield* readProof(bank.id, bank.proof)
          : null
      return {
        id: r.partyId,
        name: r.name,
        portalUser: actor.role === "accounts" ? null : r.portalUser,
        portalCandidate: owners.has(r.partyId) ? (candidates.get(r.partyId) ?? null) : null,
        isOwner: owners.has(r.partyId),
        earlyRelease: proof?.match === "exact_match" ? { request: proof.release ?? null } : null,
        bankId: r.bankId,
        status: bank?.status ?? null,
        lastFour: bank?.lastFour ?? null,
        cooldownUntil: bank?.cooldownUntil.toISOString() ?? null,
        maker: bank?.maker ?? null,
      }
    }),
  )
  const batches = yield* db.query.payoutRuns
    .findMany({ where: scope, orderBy: { createdAt: "desc" } })
    .pipe(Effect.orDie)
  const entries = yield* db.query.payoutItems.findMany({ where: scope }).pipe(Effect.orDie)
  const records = yield* db.query.payoutStatements
    .findMany({ where: { ...scope, status: { ne: "deleted" } }, orderBy: { createdAt: "desc" } })
    .pipe(Effect.orDie)
  const payments = yield* db.query.bankPayments
    .findMany({
      where: {
        ...scope,
        kind: { in: ["landlord_payout", "contractor_payout", "agency_fee_transfer"] },
      },
      columns: { journalEntryId: true, reconciliationId: true, kind: true },
    })
    .pipe(Effect.orDie)
  const reconciled = new Set(
    payments
      .filter((p) => p.kind === "landlord_payout" && !!p.reconciliationId)
      .map((p) => p.journalEntryId),
  )
  const byEntry = groupBy(payments, (p) => p.journalEntryId)
  const byRun = groupBy(entries, (i) => i.runId)
  const runs = batches.map((run) => {
    const items = byRun.get(run.id) ?? []
    const movements = items.flatMap((item) =>
      item.entryId ? (byEntry.get(item.entryId) ?? []) : [],
    )
    return {
      movementCount: movements.length,
      reconciledCount: movements.filter((m) => m.reconciliationId !== null).length,
      id: run.id,
      rail: run.rail,
      status: run.status,
      total: run.total,
      maker: run.maker,
      checker: run.checker,
      senior: run.senior,
      automatic: run.maker === C.scheduledMaker,
      sha256: run.sha256,
      createdAt: run.createdAt.toISOString(),
      items: items.map((i) => ({
        name: i.name,
        amount: i.amount,
        reference: i.reference,
        lastFour: bankById.get(i.bankId ?? "")?.lastFour ?? null,
      })),
    }
  })
  const byId = new Map(entries.map((e) => [e.id, e]))
  const statements = yield* Effect.forEach(records, (row) =>
    Effect.gen(function* () {
      const entry = byId.get(row.paymentId ?? "")?.entryId
      return {
        ...(yield* present(row)),
        propertyId: row.propertyId,
        ownerId: row.ownerId,
        revision: row.revision,
        hold: row.hold,
        runId: row.runId,
        paymentId: row.paymentId,
        reconciled: row.status === "paid" && !!entry && reconciled.has(entry),
        sweepId: row.sweepId,
        topUp: row.topUp,
        topUpReference: row.topUp ? topUpRef(row.id) : null,
        carryApproved: !!row.carryProof,
      }
    }),
  )
  const view: PayoutDesk = {
    taxReports: actor.role === "accounts" ? [] : yield* taxReports(ctx),
    actorId: actor.userId,
    role: actor.role,
    branchId,
    branches: branches.map((b) => ({ id: b.id, name: b.name })),
    staff,
    limit: staff.find((s) => s.id === actor.userId)?.limit ?? 0n,
    attestedAt: position.latestFeedAt,
    today: ctx.today,
    bankingEnabled,
    properties: propertyPlans,
    statements,
    runs,
    payees,
    deductions: deductions.flatMap((d) => {
      const supplier = invoices.find((i) => i.id === d.invoiceId)?.contractorId
      return d.propertyId && supplier
        ? [
            {
              itemId: d.id,
              propertyId: d.propertyId,
              contractorId: supplier,
              amount: d.amountPence,
              decision: reviews.find((r) => r.itemId === d.id)?.decision ?? null,
            },
          ]
        : []
    }),
  }
  return view
})

interface Download {
  readonly id: string
  readonly branchId: string
  readonly kind: "statement" | "top_up" | "export" | "nrl6"
}
export const payoutFile = Effect.fn("Payout.file")(function* (actor: StaffActor, input: Download) {
  const ctx = yield* contextFor(actor, input.branchId)
  if (input.kind === "nrl6" && actor.role === "accounts") return yield* missing()
  if (input.kind === "export") return yield* (yield* Transaction).run(exportFile(ctx, input.id))
  const row = yield* ctx.db.query.payoutStatements
    .findFirst({ where: { ...ctx.scope, id: input.id } })
    .pipe(Effect.orDie)
  if (
    !row ||
    row.status === "deleted" ||
    (input.kind === "statement" && !row.finalizedAt) ||
    (input.kind === "top_up" && !row.topUp)
  )
    return yield* missing()
  return yield* loadFile(
    actor.organisationId,
    row.id,
    input.kind,
    input.kind === "statement" ? row.sha256 : undefined,
  )
})

const linked = Effect.fn("Payout.linked")(function* (userId: string, id?: string, topUp = false) {
  const db = yield* Database
  return yield* db
    .select({ statement: payoutStatements })
    .from(payoutStatements)
    .innerJoin(
      payoutPayees,
      and(
        eq(payoutPayees.partyId, payoutStatements.ownerId),
        eq(payoutPayees.organisationId, payoutStatements.organisationId),
        eq(payoutPayees.branchId, payoutStatements.branchId),
      ),
    )
    .innerJoin(parties, sameContact)
    .innerJoin(user, and(eq(user.id, payoutPayees.portalUser), verifiedContact))
    .where(
      and(
        eq(user.id, userId),
        id ? eq(payoutStatements.id, id) : undefined,
        topUp
          ? and(
              eq(payoutStatements.status, "held"),
              eq(payoutStatements.hold, "negative_balance"),
              sql`${payoutStatements.topUp} > 0`,
            )
          : inArray(payoutStatements.status, ["paid", "returned", "settled_zero"]),
      ),
    )
    .orderBy(desc(payoutStatements.finalizedAt))
    .pipe(Effect.orDie)
})
export const myTopUps = Effect.fn("Payout.myTopUps")(function* (userId: string) {
  const rows = yield* linked(userId, undefined, true)
  return yield* Effect.forEach(rows, ({ statement }) =>
    Effect.gen(function* () {
      const snapshot = yield* decodeSnapshot(statement)
      const deficit = -snapshot.breakdown.available
      if (deficit <= 0n || !statement.topUp) return yield* invalidStored()
      return {
        statementId: statement.id,
        amount: deficit < statement.topUp ? deficit : statement.topUp,
        address: snapshot.address,
        reference: topUpRef(statement.id),
      }
    }),
  )
})
export const myStatements = Effect.fn("Payout.myStatements")(function* (userId: string) {
  const rows = yield* linked(userId)
  const db = yield* Database
  const files = rows.length
    ? yield* db.query.payoutFiles
        .findMany({
          where: { kind: "nrl6", id: { in: rows.map((r) => r.statement.id) } },
          columns: { id: true, name: true, organisationId: true },
        })
        .pipe(Effect.orDie)
    : []
  return yield* Effect.forEach(rows, (row) =>
    present(row.statement).pipe(
      Effect.map((statement) => ({
        ...statement,
        taxCertificate:
          files.find(
            (f) => f.id === statement.id && f.organisationId === row.statement.organisationId,
          )?.name ?? null,
      })),
    ),
  )
})
export const myStatementPdf = Effect.fn("Payout.myPdf")(function* (
  userId: string,
  statementId: string,
  kind: "statement" | "nrl6" | "top_up" = "statement",
) {
  const [row] = yield* linked(userId, statementId, kind === "top_up")
  if (!row) return yield* missing()
  return yield* loadFile(
    row.statement.organisationId,
    statementId,
    kind,
    kind === "statement" ? row.statement.sha256 : undefined,
  )
})
