import { Context, Effect, Layer, Schema as S } from "effect"
import type { Charge, Release } from "@proply/contracts/accounting"
import { getTenancyBalances, createCharge, outstandingRent, releaseDeposit } from "../accounting"
import { intakeMaintenance, countPendingRecharges } from "../maintenance"
import { PayoutLedger, getClosingStatus } from "../payouts"
import type { MaintenanceIntake } from "@proply/contracts/maintenance"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { LifecycleError, Source, State } from "@proply/contracts/tenancy"
import type { Database } from "@proply/db"
import type { Audit, Ids, Outbox, References, Tasks, Transaction } from "../platform"
import { failure } from "./rules"

type Services = Database | Audit | Outbox | Ids | Tasks | Transaction | References
type Call<I, A> = (actor: StaffActor, input: I) => Effect.Effect<A, LifecycleError, Services>
type Scope = Pick<Source, "branchId" | "tenancyId">
type PropertyScope = Scope & Pick<Source, "propertyId">
export type DepositPosting = typeof Release.Type
interface RentStatus extends Scope {
  organisationId: string
  version: number
  status: "active" | "notice_served" | "ending" | "holdover_possession" | "terminated"
  vacateDate: string | null
}
const posted = S.Struct({ id: S.NonEmptyString })
const balances = S.Struct({
  tenantPence: S.BigInt,
  landlordPence: S.BigInt,
  depositPence: S.BigInt,
  suspensePence: S.BigInt,
})
const closing = S.Struct({ unstatedPence: S.BigInt, floatPence: S.BigInt, draftStatements: S.Int })
const unpaid = S.Array(
  S.Struct({
    id: S.NonEmptyString,
    tenancyId: S.String,
    propertyId: S.String,
    balancePence: S.BigInt,
  }),
)
const issue = S.Struct({ issueId: S.NonEmptyString })
export interface LifecyclePorts {
  getTenancyBalances: Call<Scope, typeof balances.Type>
  getClosingStatus: Call<PropertyScope, typeof closing.Type>
  countPendingRecharges: Call<Scope, number>
  releaseDeposit: Call<DepositPosting, typeof posted.Type>
  outstandingRent: Call<Scope, typeof unpaid.Type>
  createCharge: Call<Charge, typeof posted.Type>
  syncRentReviewLifecycle: Call<RentStatus, unknown>
  intakeMaintenance: Call<MaintenanceIntake, typeof issue.Type>
}

type Workflow = "rent-increases"
type Handler<I> = (actor: StaffActor, input: I) => Effect.Effect<unknown, unknown, Services>
function bind<I, A>(area: Workflow, name: keyof LifecyclePorts, result: S.Decoder<A>): Call<I, A> {
  const modulePath = "@proply/core/" + area
  const unavailable = () =>
    failure("UNAVAILABLE", area + " is unavailable. No action has been confirmed.")
  const method = S.declare<Handler<I>>((f): f is Handler<I> => typeof f === "function")
  return (actor, input) =>
    Effect.gen(function* () {
      const mod: unknown = yield* Effect.tryPromise({
        try: () => import(modulePath),
        catch: unavailable,
      })
      if (!mod || typeof mod !== "object") return yield* unavailable()
      const run = yield* S.decodeUnknownEffect(method)(Reflect.get(mod, name)).pipe(
        Effect.mapError(unavailable),
      )
      const value = yield* run(actor, input).pipe(
        Effect.mapError(() =>
          failure(
            "ACCOUNTING_FAILED",
            name + " was declined. Check permissions and the source records.",
          ),
        ),
      )
      return yield* S.decodeUnknownEffect(result)(value).pipe(Effect.mapError(unavailable))
    })
}

export class LifecycleDependencies extends Context.Service<LifecycleDependencies, LifecyclePorts>()(
  "@proply/core/tenancy/dependencies",
) {
  static readonly live = Layer.effect(
    LifecycleDependencies,
    Effect.gen(function* () {
      const ledger = yield* PayoutLedger
      const refused = (e: { message: string }) => failure("ACCOUNTING_FAILED", e.message)
      return LifecycleDependencies.of({
        getTenancyBalances: (actor, scope) =>
          getTenancyBalances(actor, scope).pipe(
            Effect.mapError((e) => failure("ACCOUNTING_FAILED", e.message)),
          ),
        getClosingStatus: (actor, input) =>
          getClosingStatus(actor, input).pipe(
            Effect.provideService(PayoutLedger, ledger),
            Effect.mapError(() =>
              failure("UNAVAILABLE", "Closing statement checks are unavailable."),
            ),
          ),
        countPendingRecharges: (actor, input) =>
          countPendingRecharges(actor, input).pipe(
            Effect.mapError(() => failure("UNAVAILABLE", "Pending recharges cannot be verified.")),
          ),
        releaseDeposit: (actor, input) =>
          releaseDeposit(actor, input).pipe(Effect.mapError(refused)),
        outstandingRent: (actor, input) =>
          outstandingRent(actor, input).pipe(Effect.mapError(refused)),
        createCharge: (actor, input) => createCharge(actor, input).pipe(Effect.mapError(refused)),
        syncRentReviewLifecycle: bind("rent-increases", "syncRentReviewLifecycle", S.Unknown),
        intakeMaintenance: (actor, input) =>
          intakeMaintenance(actor, input).pipe(
            Effect.mapError(() => failure("UNAVAILABLE", "Maintenance handoff is pending.")),
          ),
      })
    }),
  ).pipe(Layer.provide(PayoutLedger.layer))
}

export const scopeOf = (s: Source): Scope => ({ branchId: s.branchId, tenancyId: s.tenancyId })
export const readBalances = Effect.fn("Tenancy.balances")(function* (actor: StaffActor, s: Source) {
  const ports = yield* LifecycleDependencies
  const scope = scopeOf(s)
  const ledger = yield* ports.getTenancyBalances(actor, scope)
  const status = yield* ports.getClosingStatus(actor, { ...scope, propertyId: s.propertyId })
  const pendingRecharges = yield* ports.countPendingRecharges(actor, scope)
  return { ...ledger, ...status, pendingRecharges }
})
export const unpaidRent = Effect.fn("Tenancy.unpaidRent")(function* (actor: StaffActor, s: Source) {
  const deps = yield* LifecycleDependencies
  const items = yield* deps.outstandingRent(actor, scopeOf(s))
  return items.filter(
    (i) => i.tenancyId === s.tenancyId && i.propertyId === s.propertyId && i.balancePence > 0n,
  )
})
export const syncRent = Effect.fn("Tenancy.syncRent")(function* (
  actor: StaffActor,
  s: Source,
  state: State,
) {
  const deps = yield* LifecycleDependencies
  const stage = state.stage
  const status =
    stage === "check_out_completed" || stage === "deposit_settlement"
      ? "ending"
      : stage === "notice_served" ||
          stage === "ending" ||
          stage === "holdover_possession" ||
          stage === "terminated"
        ? stage
        : "active"
  yield* deps.syncRentReviewLifecycle(actor, {
    ...scopeOf(s),
    organisationId: s.organisationId,
    version: s.version + 1,
    status,
    vacateDate: state.checkout?.vacatedAt ?? state.moveOut?.on ?? state.notice?.expiresOn ?? null,
  })
})
export const notifyRepairs = Effect.fn("Tenancy.notifyRepairs")(function* (
  actor: StaffActor,
  s: Source,
  state: State,
) {
  const c = state.checkout
  if (!c) return
  const deps = yield* LifecycleDependencies
  const common = {
    branchId: s.branchId,
    source: "inspection",
    propertyId: s.propertyId,
    blockId: null,
  } as const
  for (const key of c.keys.filter((k) => k.status === "lost")) {
    yield* deps.intakeMaintenance(actor, {
      ...common,
      sourceId: "checkout:" + s.tenancyId + ":lostkeys:" + key.id,
      title: "Lost key set",
      description: "Assess lock security for " + key.id,
      priority: "urgent",
      hazard: "structural_security",
    })
  }
  for (const d of c.defects.filter((item) => item.repair)) {
    yield* deps.intakeMaintenance(actor, {
      ...common,
      sourceId: "inspection:" + s.tenancyId + ":" + d.id,
      title: "Check-out repair",
      description: d.room + " — " + d.after,
      priority: "routine_normal",
      hazard: "none",
    })
  }
})
