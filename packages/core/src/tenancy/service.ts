import { signedDocuments } from "./agreements"
import { reconcileRent } from "./billing"
import { Effect, Result, Schema as S } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  Command,
  Request,
  State,
  type LifecycleView,
  type Receipt,
  type Source,
} from "@proply/contracts/tenancy"
import {
  and,
  Database,
  depositReviewLinks,
  eq,
  isNull,
  tenancyLifecycleEvents,
  tenancyLifecycles,
} from "@proply/db"
import { availableActions } from "./actions"
import { londonDate, addLondonDays } from "../appraisal/domain/dates"
import { publicLinks } from "../appraisal/services/messages"
import { Audit, Ids, now, Outbox, Transaction } from "../platform"
import { TENANCY_LIFECYCLE_CONFIG as C } from "./lifecycle-config"
import { notifyRepairs, unpaidRent, readBalances, syncRent } from "./ports"
import { depositCap, claimable, failure } from "./rules"
import { issuedKeys } from "./move"
import { piRoster } from "./parties"
import { nextAction } from "./schedule"
import { amountDue, releasePlan } from "./settlement"
import { cancelPrompts, digest, load, prompt, scope, updateMaster } from "./store"
import { editable, financial, manager, transition, type Step } from "./transitions"

export const atomic = <A, E, R>(work: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Transaction, (tx) => tx.run(work))

export const loadLifecycle = Effect.fn("Tenancy.get")(function* (actor: StaffActor, id: string) {
  const { source, state } = yield* load(actor, id, true)
  const db = yield* Database
  const history = yield* db.query.tenancyLifecycleEvents
    .findMany({ where: scope(source), orderBy: { version: "desc" }, limit: C.historyLimit })
    .pipe(Effect.orDie)
  const balances =
    financial(actor) &&
    state.stage === "deposit_settlement" &&
    state.settlement?.stage === "released"
      ? yield* Effect.result(readBalances(actor, source))
      : null
  const today = londonDate(yield* now)
  const release = releasePlan(source, state.settlement)
  const checked = balances && Result.isSuccess(balances) ? balances.success : null
  const invoices =
    manager(actor) &&
    state.stage === "check_out_completed" &&
    source.depositHeldBy === "agent" &&
    source.depositPence > 0n
      ? yield* unpaidRent(actor, source)
      : []
  return {
    source,
    state,
    keys: yield* issuedKeys(actor, id),
    piRecipients: yield* piRoster(source, state),
    agreements: manager(actor) && !state.checkout ? yield* signedDocuments(source, true) : [],
    history: history.map((e) => ({
      version: e.version,
      actor: e.actor,
      topic: e.topic,
      at: e.createdAt.toISOString(),
      detail: e.topic.replaceAll("_", " ").split(".").at(-1) ?? e.topic,
    })),
    today,
    nextTermStart: source.endDate ? addLondonDays(source.endDate, 1) : null,
    unpaidRent: invoices.map(({ id: invoiceId, invoiceNumber, dueDate, balancePence }) => ({
      id: invoiceId,
      invoiceNumber,
      dueDate,
      balancePence,
    })),
    claims:
      state.checkout?.defects.map((item) => ({ id: item.id, amountPence: claimable(item) })) ?? [],
    actions: availableActions(source, state, today, manager(actor), editable(actor), checked),
    depositCapPence: depositCap(source),
    canManage: manager(actor),
    canPost: manager(actor),
    canEdit: editable(actor),
    balances: checked,
    balanceError: balances && Result.isFailure(balances) ? balances.failure.message : null,
    release:
      release && amountDue(release)
        ? {
            refundPence: release.refundPence,
            deductionsPence: release.deductionsPence,
            reservePence: release.reservePence,
          }
        : null,
  } satisfies LifecycleView
}, atomic)

export interface EventInput {
  actor: string
  userId: string | null
  idempotencyKey: string
  fingerprint: string
  command: S.Json
}
export const replay = Effect.fn("Tenancy.replay")(function* (s: Source, input: EventInput) {
  const db = yield* Database
  const existing = yield* db.query.tenancyLifecycleEvents
    .findFirst({ where: { ...scope(s), idempotencyKey: input.idempotencyKey } })
    .pipe(Effect.orDie)
  if (!existing) return null
  if (existing.actor !== input.actor || existing.fingerprint !== input.fingerprint)
    return yield* failure(
      "IDEMPOTENCY_CONFLICT",
      "Request key already used for a different operation.",
    )
  return { topic: existing.topic, version: existing.version, reviewUrl: null } satisfies Receipt
})

export const persist = Effect.fn("Tenancy.persist")(function* (
  s: Source,
  step: Step,
  input: EventInput,
  at: Date,
  actor?: StaffActor,
) {
  const db = yield* Database
  const audit = yield* Audit
  const outbox = yield* Outbox
  const { topic } = step
  yield* updateMaster(s, step.state, at)
  if (actor) yield* reconcileRent(s, step, input.userId ? actor : null)
  if (step.state.rentSyncDue && actor) yield* syncRent(actor, s, step.state)
  const state = actor && step.state.rentSyncDue ? { ...step.state, rentSyncDue: false } : step.state
  const version = s.version + 1
  const encoded = yield* S.encodeEffect(State)(state).pipe(
    Effect.mapError(() => failure("INVALID_INPUT", "The resulting lifecycle state is invalid.")),
  )
  const values = {
    state: encoded,
    updatedAt: at,
    nextActionOn: nextAction(
      step.termEnd === undefined ? s : { ...s, endDate: step.termEnd },
      state,
      londonDate(at),
    ),
  }
  yield* db
    .insert(tenancyLifecycles)
    .values({ ...scope(s), ...values })
    .onConflictDoUpdate({
      target: [tenancyLifecycles.organisationId, tenancyLifecycles.tenancyId],
      set: values,
    })
    .pipe(Effect.orDie)
  yield* db
    .insert(tenancyLifecycleEvents)
    .values({
      ...scope(s),
      version,
      topic,
      actor: input.actor,
      idempotencyKey: input.idempotencyKey,
      fingerprint: input.fingerprint,
      command: input.command,
      createdAt: at,
    })
    .pipe(Effect.orDie)
  yield* audit.record({
    organisationId: s.organisationId,
    actorUserId: input.userId,
    entityType: "tenancy",
    entityId: s.tenancyId,
    action: topic,
    detail: input.actor + " / " + version,
  })
  for (const event of [topic, ...step.extra])
    yield* outbox.enqueue({
      organisationId: s.organisationId,
      branchId: s.branchId,
      topic: event,
      entity: "tenancy",
      entityId: s.tenancyId,
    })
  if (
    topic === "deposit.dispute_opened" ||
    topic === "deposit.agreed" ||
    topic === "deposit.link_issued" ||
    topic === "tenancy.terminated"
  ) {
    yield* db
      .update(depositReviewLinks)
      .set({ consumedAt: at })
      .where(
        and(
          eq(depositReviewLinks.tenancyId, s.tenancyId),
          eq(depositReviewLinks.organisationId, s.organisationId),
          isNull(depositReviewLinks.consumedAt),
        ),
      )
      .pipe(Effect.orDie)
    if (topic === "deposit.dispute_opened" || topic === "deposit.agreed") {
      yield* cancelPrompts(s, ["response"])
      if (topic === "deposit.dispute_opened")
        yield* prompt(
          s,
          "dispute",
          "File the disputed lines with the deposit scheme",
          londonDate(at),
          true,
        )
      if (state.settlement?.dueOn)
        yield* prompt(
          s,
          "release",
          topic === "deposit.agreed"
            ? "Release the agreed deposit"
            : "Release the undisputed amount and confirm any required scheme transfer",
          londonDate(at),
          true,
        )
    }
  }
  let reviewUrl: string | null = null
  if (
    !state.deceased &&
    (topic === "deposit.link_issued" ||
      (topic === "deposit.settlement_proposed" && state.settlement?.stage === "proposed"))
  ) {
    const token = yield* (yield* Ids).token
    yield* db
      .insert(depositReviewLinks)
      .values({
        ...scope(s),
        tokenHash: digest(token),
        partyId: s.leadTenantId,
        expiresAt: new Date(at.getTime() + C.reviewLinkMs),
      })
      .pipe(Effect.orDie)
    reviewUrl = (yield* publicLinks).residentUrl + "/deposit/" + token
  }
  return { topic, version, reviewUrl } satisfies Receipt
})

const accepted = <A, E extends { code: string }, R>(effect: Effect.Effect<A, E, R>) =>
  atomic(effect).pipe(
    Effect.as(true),
    Effect.catchIf(
      (e) => e.code === "UNAVAILABLE",
      () => Effect.succeed(false),
    ),
  )
export const handOff = Effect.fn("Tenancy.handoff")(function* (
  actor: StaffActor,
  s: Source,
  state: State,
) {
  const maintenanceDue = state.maintenanceDue && !(yield* accepted(notifyRepairs(actor, s, state)))
  return { ...state, maintenanceDue }
})

export const executeLifecycle = Effect.fn("Tenancy.execute")(function* (
  actor: StaffActor,
  input: Request,
) {
  if (!S.is(S.toType(Request))(input))
    return yield* failure("INVALID_INPUT", "Check the dates, amounts and evidence.")
  const { source: s, state } = yield* load(actor, input.tenancyId, true)
  const encoded = yield* S.encodeEffect(Command)(input.command).pipe(
    Effect.mapError(() => failure("INVALID_INPUT", "Check the request.")),
  )
  const event = {
    actor: actor.userId,
    userId: actor.userId,
    idempotencyKey: input.idempotencyKey,
    command: encoded,
    fingerprint: digest(JSON.stringify([input.version, encoded])),
  }
  const prior = yield* replay(s, event)
  if (prior) return prior
  if (s.version !== input.version)
    return yield* failure(
      "STALE_VERSION",
      "This tenancy changed. Reload and review before submitting.",
    )
  const at = yield* now
  const step = yield* transition(actor, s, state, input.command, at)
  const next = yield* handOff(actor, s, step.state)
  if (state.maintenanceDue && !next.maintenanceDue) yield* cancelPrompts(s, ["repair"])
  if (next.maintenanceDue && !state.maintenanceDue)
    yield* prompt(s, "repair", "Send lost keys and repairs to maintenance", londonDate(at), true)
  return yield* persist(s, { ...step, state: next }, event, at, actor)
}, atomic)
