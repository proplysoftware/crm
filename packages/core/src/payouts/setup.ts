import { Effect, Schema } from "effect"
import { verifyBankAccount } from "uk-account-check"
import { LettingsServiceLevel, LettingsTerms } from "@proply/contracts/appraisal"
import { BankDetails, type Command, type HoldReason } from "@proply/contracts/payouts"
import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  parties,
  propertyOwners,
  payoutBanks,
  payoutDeductions,
  payoutLimits,
  payoutOwners,
  payoutPayees,
  payoutSchedules,
  payoutStatements,
  sql,
  tenancies,
  user,
  verifications,
} from "@proply/db"
import { requireRole } from "../platform"
import { queueMessages } from "../appraisal/services/messages"
import { PAYOUTS as C } from "./config"
import { conflict, failure, invalid, missing, sharesValid } from "./domain"
import { readBank, seal, readProof, saveProof } from "./files"
import { validDue } from "./schedule"
import {
  type Desk,
  type ScheduleRow,
  fingerprint,
  getPlan,
  lockProperties,
  makeId,
  result,
  signal,
  task,
} from "./shared"

export const occupants = Effect.fn("Payout.occupancy")(function* (ctx: Desk, propertyId: string) {
  const rows = yield* ctx.db
    .select()
    .from(tenancies)
    .where(
      and(
        eq(tenancies.organisationId, ctx.actor.organisationId),
        eq(tenancies.branchId, ctx.scope.branchId),
        eq(tenancies.propertyId, propertyId),
        inArray(tenancies.status, ["active", "ending"]),
        isNull(tenancies.archivedAt),
      ),
    )
    .orderBy(asc(tenancies.id))
    .for("update")
    .pipe(Effect.orDie)
  return rows
})

export const managedVacancy = Effect.fn("Payout.managedVacancy")(function* (
  ctx: Desk,
  propertyId: string,
) {
  const signed = yield* ctx.db.query.instructions
    .findMany({
      where: {
        ...ctx.scope,
        propertyId,
        kind: "lettings",
        signedAt: { isNotNull: true },
        revokedAt: { isNull: true },
      },
    })
    .pipe(Effect.orDie)
  const instruction = signed[0]
  if (!instruction || signed.length !== 1) return null
  const terms = yield* Schema.decodeUnknownEffect(LettingsTerms)(instruction.terms).pipe(
    Effect.mapError(() => invalid("Check the signed lettings terms.")),
  )
  return terms.proposedServiceLevel === "fully_managed" ? instruction : null
})

export const setDue = Effect.fn("Payout.setDue")(function* (
  ctx: Desk,
  propertyId: string,
  due: string | null,
  minimumBalance: bigint,
) {
  yield* ctx.db
    .update(tenancies)
    .set({
      nextStatementDueDate: due,
      nextPayLandlordDueDate: due,
      lettingMinimumBalancePence: minimumBalance,
      version: sql`${tenancies.version}+1`,
    })
    .where(
      and(
        eq(tenancies.organisationId, ctx.actor.organisationId),
        eq(tenancies.branchId, ctx.scope.branchId),
        eq(tenancies.propertyId, propertyId),
        inArray(tenancies.status, ["active", "ending"]),
        isNull(tenancies.archivedAt),
      ),
    )
    .pipe(Effect.orDie)
})

export const ownersAt = Effect.fn("Payout.ownersAt")(function* (ctx: Desk, propertyId: string) {
  const links = yield* ctx.db
    .select({ party: parties, share: propertyOwners.sharePercent, role: propertyOwners.role })
    .from(propertyOwners)
    .innerJoin(parties, eq(propertyOwners.partyId, parties.id))
    .where(
      and(
        eq(propertyOwners.propertyId, propertyId),
        eq(parties.organisationId, ctx.scope.organisationId),
      ),
    )
    .orderBy(asc(parties.id))
    .pipe(Effect.orDie)
  return links
})

const basisPoints = (share: number | null, sole: boolean) => {
  if (share === null) return sole ? Number(C.totalBps) : 0
  const [whole, fraction = ""] = String(share).split(".")
  if (!whole || fraction.length > 2 || !/^\d+$/.test(whole)) return 0
  return Number(whole + fraction.padEnd(2, "0"))
}

const registerPayee = Effect.fn("Payout.registerPayee")(function* (ctx: Desk, partyId: string) {
  const party = yield* ctx.db.query.parties
    .findFirst({ where: { id: partyId, organisationId: ctx.scope.organisationId } })
    .pipe(Effect.orDie)
  if (!party) return yield* missing()
  yield* ctx.db
    .insert(payoutPayees)
    .values({
      ...ctx.scope,
      partyId,
      name: party.displayName,
      email: party.email,
      phone: party.phone,
    })
    .onConflictDoNothing()
    .pipe(Effect.orDie)
})
export const configure = Effect.fn("Payout.configure")(function* (
  ctx: Desk,
  input: Command<"configureSchedule" | "changeSchedule">,
) {
  yield* requireRole(ctx.actor, ["manager", "admin"])
  const { propertyId, cadence, region, firstDue, minimumBalance, threshold, emitZero } = input
  const [property] = yield* lockProperties(ctx, [propertyId])
  if (!property || property.archivedAt) return yield* missing()
  const active = yield* occupants(ctx, propertyId)
  const vacancy = !active.length ? yield* managedVacancy(ctx, propertyId) : null
  if (!active.length && !vacancy)
    return yield* conflict("A vacant property requires one signed full management agreement.")
  const service = yield* Schema.decodeUnknownEffect(LettingsServiceLevel)(
    vacancy ? "fully_managed" : active[0]?.serviceLevel,
  ).pipe(Effect.mapError(() => invalid("Invalid service level.")))
  if (active.some((t) => t.serviceLevel !== service))
    return yield* invalid("Room tenancies must share the same service level.")
  if (
    (service === "let_only") !== (cadence === "move_in_only") ||
    (service === "let_only" && minimumBalance !== 0n)
  )
    return yield* invalid("Let only requires a one-off settlement without a float.")
  if (!validDue(firstDue, cadence))
    return yield* invalid("Check the first due date for this cadence.")
  const fields = { cadence, region, firstDue, due: firstDue, minimumBalance, threshold, emitZero }
  const where = { ...ctx.scope, propertyId }
  const existing = yield* ctx.db.query.payoutSchedules.findFirst({ where }).pipe(Effect.orDie)
  if (input["_tag"] === "changeSchedule") {
    if (
      !existing ||
      !existing.due ||
      existing.service !== service ||
      (vacancy && vacancy.id !== existing.instructionId)
    )
      return yield* missing()
    if (existing.lastCutoff && firstDue < existing.lastCutoff)
      return yield* invalid("Choose a date after the last statement.")
    const current = yield* ctx.db.query.payoutCycles
      .findFirst({ where: { ...where, closedAt: { isNull: true } } })
      .pipe(Effect.orDie)
    if (current)
      return yield* conflict("Resolve the open statements before changing the agreement.")
    yield* ctx.db
      .update(payoutSchedules)
      .set({ ...fields, retention: input.retention, createdBy: ctx.actor.userId })
      .where(eq(payoutSchedules.propertyId, propertyId))
      .pipe(Effect.orDie)
    yield* signal(ctx, "accounts.payout_schedule.changed", {
      id: propertyId,
      reason: input.reason,
      amount: minimumBalance,
    })
  } else {
    if (existing) return yield* conflict("This property already has a payout schedule.")
    const instruction = yield* ctx.db.query.instructions
      .findFirst({ where: { ...where, id: input.instructionId, kind: "lettings" } })
      .pipe(Effect.orDie)
    if (
      !instruction ||
      !instruction.signedAt ||
      instruction.revokedAt ||
      (vacancy
        ? vacancy.id !== instruction.id
        : active.some((t) => t.instructionId !== instruction.id))
    )
      return yield* invalid("Check the signed lettings agreement for this property.")
    if (
      service === "let_only" &&
      (!input.depositResolved ||
        active.some(
          (t) => t.depositPence > 0n && t.depositHeldBy === "agent" && !t.depositProtectedAt,
        ))
    )
      return yield* conflict("Resolve move-in deposit custody first.")
    const owners = (yield* ownersAt(ctx, propertyId)).filter((x) => x.role === "owner")
    const rows = owners.map(({ party, share }) => ({
      partyId: party.id,
      shareBps: basisPoints(share, owners.length === 1),
    }))
    if (
      !sharesValid(rows) ||
      rows.length !== input.owners.length ||
      (vacancy &&
        (rows.length !== vacancy.ownerPartyIds.length ||
          rows.some((r) => !vacancy.ownerPartyIds.includes(r.partyId)))) ||
      active.some((t) => !rows.some((r) => r.partyId === t.landlordPartyId))
    )
      return yield* invalid("Verify owners and shares totalling 100% on the property.")
    yield* ctx.db
      .insert(payoutSchedules)
      .values({
        ...fields,
        ...where,
        instructionId: instruction.id,
        service,
        createdBy: ctx.actor.userId,
      })
      .pipe(Effect.orDie)
    for (const row of rows) {
      const terms = input.owners.find((o) => o.partyId === row.partyId)
      if (!terms || (terms.tax === "overseas_exempt" && (!terms.exemption || !terms.exemptFrom)))
        return yield* invalid("Record each owner's tax status and HMRC exemption evidence.")
      yield* registerPayee(ctx, row.partyId)
      yield* ctx.db
        .insert(payoutOwners)
        .values({ ...where, ...terms, shareBps: row.shareBps })
        .pipe(Effect.orDie)
    }
    yield* signal(ctx, "accounts.payout_schedule.created", {
      id: propertyId,
      related: rows.map((r) => r.partyId),
      amount: minimumBalance,
    })
  }
  yield* setDue(ctx, propertyId, firstDue, minimumBalance)
  return result(propertyId)
})

export const payeeFor = Effect.fn("Payout.payee")(function* (ctx: Desk, partyId: string) {
  const row = yield* ctx.db.query.payoutPayees
    .findFirst({ where: { ...ctx.scope, partyId } })
    .pipe(Effect.orDie)
  if (!row) return yield* missing()
  return row
})
export const currentBank = Effect.fn("Payout.bank")(function* (ctx: Desk, partyId: string) {
  const payee = yield* payeeFor(ctx, partyId)
  if (!payee.bankId) return null
  const bank = yield* ctx.db.query.payoutBanks
    .findFirst({ where: { ...ctx.scope, id: payee.bankId, partyId } })
    .pipe(Effect.orDie)
  return bank &&
    bank.status === "verified" &&
    bank.cooldownUntil <= ctx.at &&
    bank.checker &&
    bank.checker !== bank.maker
    ? bank
    : null
})

export const ownerGate = Effect.fn("Payout.ownerGate")(function* (
  ctx: Desk,
  plan: ScheduleRow,
  partyId: string,
) {
  const links = yield* ownersAt(ctx, plan.propertyId)
  const owners = links.filter((l) => l.role === "owner")
  const owner = owners.find((l) => l.party.id === partyId)
  const stored = yield* ctx.db.query.payoutOwners
    .findMany({ where: { ...ctx.scope, propertyId: plan.propertyId } })
    .pipe(Effect.orDie)
  const activeHold = yield* ctx.db.query.complianceHolds
    .findFirst({
      where: {
        organisationId: ctx.scope.organisationId,
        instructionId: plan.instructionId,
        status: "active",
      },
    })
    .pipe(Effect.orDie)
  const instruction = yield* ctx.db.query.instructions
    .findFirst({ where: { ...ctx.scope, id: plan.instructionId, propertyId: plan.propertyId } })
    .pipe(Effect.orDie)
  if (
    !owner ||
    !instruction?.signedAt ||
    instruction.revokedAt ||
    activeHold ||
    stored.length !== owners.length ||
    owners.some(
      (l) =>
        !stored.some(
          (o) =>
            o.partyId === l.party.id && o.shareBps === basisPoints(l.share, owners.length === 1),
        ),
    )
  )
    return "aml_missing" as const
  const required =
    owner.party.kind === "company"
      ? links.filter((x) => x.role === "beneficial_owner" || x.role === "director")
      : [owner]
  if (owner.party.kind === "company" && !required.some((x) => x.role === "beneficial_owner"))
    return "aml_missing" as const
  for (const subject of required) {
    const [check] = yield* ctx.db
      .select()
      .from(verifications)
      .where(
        and(
          eq(verifications.organisationId, ctx.scope.organisationId),
          eq(verifications.partyId, subject.party.id),
          eq(verifications.use, "owner_aml"),
        ),
      )
      .orderBy(sql`${verifications.createdAt} DESC`, sql`${verifications.id} DESC`)
      .limit(1)
      .for("share")
      .pipe(Effect.orDie)
    if (
      !check ||
      check.status !== "passed" ||
      check.identity !== "passed" ||
      check.sanctions !== "clear" ||
      (check.expiresOn !== null && check.expiresOn <= ctx.today)
    )
      return "aml_missing" as const
  }
  const held: HoldReason | null = (yield* currentBank(ctx, partyId)) ? null : "bank_change_cooldown"
  return held
})

export const notify = Effect.fn("Payout.notify")(function* (
  ctx: Desk,
  partyId: string,
  id: string,
  subject: string,
  body: string,
  security = false,
) {
  const payee = yield* payeeFor(ctx, partyId)
  const count = yield* queueMessages([payee], security ? ["email", "sms"] : ["email"], {
    organisationId: ctx.actor.organisationId,
    relatedEntity: "ledger",
    relatedId: id,
    template: "accounts_notice",
    subject,
    body,
  })
  if (count < (security ? 2 : 1))
    yield* task(
      ctx,
      "contact:" + id,
      "Contact the payee through a trusted channel",
      subject + " for " + payee.name + ". Check delivery and contact details.",
    )
})

export const setBank = Effect.fn("Payout.setBank")(function* (
  ctx: Desk,
  input: Command<"upsertBankAccount">,
) {
  const { partyId, holder, accountNumber, sortCode } = input
  const payee = yield* payeeFor(ctx, partyId)
  if (!payee.phone || !payee.email) {
    const contact = yield* ctx.db.query.parties
      .findFirst({ where: { id: partyId, organisationId: ctx.scope.organisationId } })
      .pipe(Effect.orDie)
    if (payee.bankId || !contact?.phone?.trim() || !contact.email?.trim())
      return yield* conflict("Verify a phone number and email on the payee record first.")
    yield* ctx.db
      .update(payoutPayees)
      .set({ email: payee.email ?? contact.email, phone: payee.phone ?? contact.phone })
      .where(and(eq(payoutPayees.branchId, ctx.scope.branchId), eq(payoutPayees.partyId, partyId)))
      .pipe(Effect.orDie)
  }
  const rejected = yield* ctx.db.query.payoutBanks
    .findMany({
      where: {
        ...ctx.scope,
        partyId,
        status: "rejected_by_bank",
        lastFour: accountNumber.slice(-4),
      },
    })
    .pipe(Effect.orDie)
  for (const version of rejected) {
    const old = yield* readBank(version.id, version.sealed)
    if (old.sortCode === sortCode && old.accountNumber === accountNumber)
      return yield* conflict("Use a different account from the one rejected by the bank.")
  }
  const details = { holder, accountNumber, sortCode }
  const validation = verifyBankAccount(details)
  if (!validation.isValid || !validation.summary.checksPerformed)
    return yield* invalid("The bank details did not pass UK modulus checking.")
  const id = makeId()
  const sealed = yield* seal(
    id,
    Buffer.from(Schema.encodeSync(Schema.fromJsonString(BankDetails))(details)),
  )
  const cooldownUntil = new Date(ctx.at.getTime() + C.cooldown)
  if (payee.bankId)
    yield* ctx.db
      .update(payoutBanks)
      .set({ status: "superseded" })
      .where(
        and(
          eq(payoutBanks.id, payee.bankId),
          inArray(payoutBanks.status, ["verified", "pending_verification"]),
        ),
      )
      .pipe(Effect.orDie)
  yield* ctx.db
    .insert(payoutBanks)
    .values({
      ...ctx.scope,
      id,
      partyId,
      sealed,
      lastFour: accountNumber.slice(-4),
      cooldownUntil,
      status: "pending_verification",
      maker: ctx.actor.userId,
    })
    .pipe(Effect.orDie)
  yield* ctx.db
    .update(payoutPayees)
    .set({ bankId: id })
    .where(and(eq(payoutPayees.branchId, ctx.scope.branchId), eq(payoutPayees.partyId, partyId)))
    .pipe(Effect.orDie)
  const held = yield* ctx.db
    .update(payoutStatements)
    .set({ status: "held", hold: "bank_change_cooldown" })
    .where(
      and(
        eq(payoutStatements.branchId, ctx.scope.branchId),
        eq(payoutStatements.ownerId, partyId),
        eq(payoutStatements.status, "draft"),
      ),
    )
    .returning({ id: payoutStatements.id })
    .pipe(Effect.orDie)
  for (const row of held)
    yield* signal(ctx, "accounts.statement.held", {
      id: row.id,
      partyId,
      reason: "bank_change_cooldown",
    })
  yield* signal(ctx, "party.bank_account.cooldown_locked", {
    id,
    partyId,
    reason: cooldownUntil.toISOString(),
  })
  const branch = yield* ctx.db.query.branches
    .findFirst({ where: { id: ctx.scope.branchId, organisationId: ctx.scope.organisationId } })
    .pipe(Effect.orDie)
  yield* notify(
    ctx,
    partyId,
    id,
    "Your payout bank details changed",
    "Payments are on hold. If you did not request this change, call your branch immediately" +
      (branch?.phone ? " on " + branch.phone : "") +
      ".",
    true,
  )
  yield* task(
    ctx,
    "verify:" + id,
    "Verify the new payout account",
    payee.name + " requires an independent callback and Confirmation of Payee.",
  )
  return result(id)
})

const digits = (value: string) => value.replaceAll(/[^0-9]/g, "")
export const verifyBank = Effect.fn("Payout.verifyBank")(function* (
  ctx: Desk,
  input: Command<"verifyBankAccountChange">,
) {
  yield* requireRole(ctx.actor, ["manager", "admin"])
  const bank = yield* ctx.db.query.payoutBanks
    .findFirst({ where: { ...ctx.scope, id: input.bankId } })
    .pipe(Effect.orDie)
  if (!bank) return yield* missing()
  const payee = yield* payeeFor(ctx, bank.partyId)
  if (bank.status !== "pending_verification" || bank.id !== payee.bankId)
    return yield* conflict("Only the current pending account can be verified.")
  if (
    bank.maker === ctx.actor.userId ||
    !payee.phone ||
    !digits(payee.phone) ||
    digits(payee.phone) !== digits(input.callbackPhone) ||
    (input.match !== "exact_match" && (!input.document || ctx.actor.role !== "admin"))
  )
    return yield* failure(
      "APPROVAL_REQUIRED",
      "Use a different approver and the trusted callback number. Name mismatches require an administrator and bank proof.",
    )
  const proof = yield* saveProof(bank.id, input)
  yield* ctx.db
    .update(payoutBanks)
    .set({ status: "verified", checker: ctx.actor.userId, verifiedAt: ctx.at, proof })
    .where(eq(payoutBanks.id, bank.id))
    .pipe(Effect.orDie)
  yield* signal(ctx, "party.bank_account.verified", {
    id: bank.id,
    partyId: bank.partyId,
    reason: input.match,
  })
  return result(bank.id)
})

export const earlyRelease = Effect.fn("Payout.earlyRelease")(function* (
  ctx: Desk,
  input: Command<"requestEarlyRelease" | "approveEarlyRelease">,
) {
  yield* requireRole(ctx.actor, ["admin"])
  const bank = yield* ctx.db.query.payoutBanks
    .findFirst({ where: { ...ctx.scope, id: input.bankId } })
    .pipe(Effect.orDie)
  if (
    !bank ||
    !bank.proof ||
    bank.status !== "verified" ||
    !bank.checker ||
    bank.cooldownUntil <= ctx.at ||
    bank.maker === ctx.actor.userId
  )
    return yield* conflict("Only an independent administrator can review an active verified hold.")
  const current = yield* payeeFor(ctx, bank.partyId)
  if (current.bankId !== bank.id) return yield* missing()
  const proof = yield* readProof(bank.id, bank.proof)
  if (proof.bankId !== bank.id || proof.match !== "exact_match" || proof.approval)
    return yield* conflict("An exact Confirmation of Payee match is required.")
  const { id, partyId } = bank
  if (input["_tag"] === "requestEarlyRelease") {
    if (proof.release) return yield* conflict("An emergency release is already awaiting approval.")
    const release = {
      id: makeId(),
      requester: ctx.actor.userId,
      reason: input.reason,
      until: bank.cooldownUntil.toISOString(),
    }
    const sealed = yield* saveProof(id, { ...proof, release })
    yield* ctx.db
      .update(payoutBanks)
      .set({ proof: sealed })
      .where(eq(payoutBanks.id, id))
      .pipe(Effect.orDie)
    yield* signal(ctx, "party.bank_account.early_release_requested", {
      id,
      partyId,
      related: [release.id],
      reason: input.reason,
    })
    yield* task(
      ctx,
      "emergency:" + id,
      "Review emergency bank hold release",
      "A second independent administrator must review the request for " + current.name + ".",
    )
    return result(release.id)
  }
  const request = proof.release
  if (
    !request ||
    request.id !== input.requestId ||
    request.requester === ctx.actor.userId ||
    request.requester === bank.maker ||
    request.until !== bank.cooldownUntil.toISOString()
  )
    return yield* failure(
      "APPROVAL_REQUIRED",
      "A second administrator must authorise this request.",
    )
  const staff = yield* ctx.db.query.staffMemberships
    .findFirst({
      where: { userId: request.requester, organisationId: ctx.scope.organisationId, role: "admin" },
    })
    .pipe(Effect.orDie)
  if (!staff?.branchIds.includes(ctx.scope.branchId)) return yield* missing()
  const sealed = yield* saveProof(id, {
    ...proof,
    approval: { approver: ctx.actor.userId, reason: input.reason },
  })
  yield* ctx.db
    .update(payoutBanks)
    .set({ cooldownUntil: ctx.at, proof: sealed })
    .where(eq(payoutBanks.id, id))
    .pipe(Effect.orDie)
  yield* signal(ctx, "party.bank_account.early_release_approved", {
    id,
    partyId,
    related: [request.id, request.requester],
    reason: input.reason,
  })
  yield* notify(
    ctx,
    partyId,
    id,
    "Bank change hold released early",
    "Two administrators authorised early release of your account hold. Call your branch immediately if you did not request this.",
    true,
  )
  return result(id)
})

export const setLimit = Effect.fn("Payout.setLimit")(function* (
  ctx: Desk,
  input: Command<"setApprovalLimit">,
) {
  yield* requireRole(ctx.actor, ["admin"])
  const staff = yield* ctx.db.query.staffMemberships
    .findFirst({ where: { organisationId: ctx.actor.organisationId, userId: input.userId } })
    .pipe(Effect.orDie)
  if (
    !staff ||
    !staff.branchIds.includes(ctx.scope.branchId) ||
    !["admin", "manager", "accounts"].includes(staff.role)
  )
    return yield* missing()
  if (input.userId === ctx.actor.userId)
    return yield* conflict("Another administrator must set your approval limit.")
  yield* ctx.db
    .insert(payoutLimits)
    .values({ ...ctx.scope, userId: input.userId, limit: input.limit })
    .onConflictDoUpdate({
      target: [payoutLimits.branchId, payoutLimits.userId],
      set: { limit: input.limit },
    })
    .pipe(Effect.orDie)
  yield* signal(ctx, "accounts.approval_limit.changed", { id: input.userId, amount: input.limit })
  return result(input.userId)
})
export const sameContact = and(
  eq(parties.id, payoutPayees.partyId),
  eq(parties.organisationId, payoutPayees.organisationId),
  sql`lower(${parties.email})=lower(${payoutPayees.email})`,
)
export const verifiedContact = and(
  eq(user.emailVerified, true),
  sql`lower(${user.email})=lower(${payoutPayees.email})`,
)
export const portalMatches = Effect.fn("Payout.portalMatches")(function* (
  ctx: Desk,
  partyId?: string,
) {
  const matches = new Map<string, string | null>()
  if (ctx.actor.role !== "manager" && ctx.actor.role !== "admin") return matches
  const rows = yield* ctx.db
    .select({ partyId: payoutPayees.partyId, userId: user.id })
    .from(payoutPayees)
    .innerJoin(parties, sameContact)
    .innerJoin(user, verifiedContact)
    .where(
      and(
        eq(payoutPayees.organisationId, ctx.scope.organisationId),
        eq(payoutPayees.branchId, ctx.scope.branchId),
        partyId ? eq(payoutPayees.partyId, partyId) : undefined,
      ),
    )
    .pipe(Effect.orDie)
  for (const row of rows) matches.set(row.partyId, matches.has(row.partyId) ? null : row.userId)
  return matches
})

export const grantPortal = Effect.fn("Payout.grantPortal")(function* (
  ctx: Desk,
  input: Command<"grantPortalAccess">,
) {
  yield* requireRole(ctx.actor, ["admin", "manager"])
  const owner = yield* ctx.db.query.payoutOwners
    .findFirst({ where: { ...ctx.scope, partyId: input.partyId } })
    .pipe(Effect.orDie)
  if (!owner) return yield* missing()
  if (
    input.userId &&
    (yield* portalMatches(ctx, input.partyId)).get(input.partyId) !== input.userId
  )
    return yield* invalid("Choose a verified user with the same trusted email as the owner.")
  yield* ctx.db
    .update(payoutPayees)
    .set({ portalUser: input.userId })
    .where(
      and(eq(payoutPayees.branchId, ctx.scope.branchId), eq(payoutPayees.partyId, input.partyId)),
    )
    .pipe(Effect.orDie)
  yield* signal(ctx, "accounts.portal_access.changed", {
    id: input.partyId,
    related: input.userId ? [input.userId] : [],
    reason: input.evidence,
  })
  return result(input.partyId)
})

export const reviewDeduction = Effect.fn("Payout.reviewDeduction")(function* (
  ctx: Desk,
  input: Command<"reviewDeduction">,
) {
  yield* requireRole(ctx.actor, ["admin", "manager"])
  const { propertyId, itemId, decision, evidence, allowable } = input
  yield* lockProperties(ctx, [propertyId])
  const plan = yield* getPlan(ctx, propertyId)
  const items = yield* ctx.ledger.items(ctx.actor, { branchId: ctx.scope.branchId, propertyId })
  const item = items.find(
    (i) => i.id === itemId && i.propertyId === propertyId && i.kind === "contractor",
  )
  if (!item) return yield* missing()
  if (plan.service === "let_only") return yield* invalid("Let-only agreements exclude maintenance.")
  if (item.contractorId && !item.paid) yield* registerPayee(ctx, item.contractorId)
  const values = {
    decision,
    evidence,
    allowable,
    fingerprint: fingerprint(item),
    reviewer: ctx.actor.userId,
  }
  yield* ctx.db
    .insert(payoutDeductions)
    .values({ ...ctx.scope, propertyId, itemId, ...values })
    .onConflictDoUpdate({
      target: [payoutDeductions.propertyId, payoutDeductions.itemId],
      set: values,
    })
    .pipe(Effect.orDie)
  yield* signal(ctx, "accounts.deduction.reviewed", { id: itemId, propertyId, reason: decision })
  return result(itemId)
})
