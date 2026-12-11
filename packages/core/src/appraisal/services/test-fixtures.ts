import { Deferred, Effect, Fiber, Layer, Schema } from "effect"

import {
  BranchId,
  Conflict,
  PreconditionFailed,
  TokenInactive,
  type IsoDateTime,
  OrganisationId,
  type StaffActor,
  UserId,
} from "@proply/contracts/appraisal"
import {
  branches,
  brands,
  Database,
  DatabaseLive,
  organisations,
  packTemplates,
  staffMemberships,
  valuerProfiles,
} from "@proply/db"

import {
  AskingMarket,
  Connectivity,
  EpcRegister,
  type Geocoder,
  MarketData,
  OutboundMessaging,
  PlanningConstraints,
  PricePaidImporter,
} from "../../integrations"
import { PlatformLive } from "../../platform"
import { toIso } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { SECOND_MS } from "../../units"
import { DEFAULT_BLOCK_ORDER, DEFAULT_TEMPLATE_COPY } from "./workspace"

export const hasDatabase = (process.env["DATABASE_URL"] ?? "").length > 0

const disabledGeocoder: Geocoder["Service"] = {
  provider: "postcodes.io",
  enabled: false,
  lookup: () => Effect.succeed(null),
  lookupMany: () => Effect.succeed(new Map()),
}

const MarketDataTest = Layer.succeed(
  MarketData,
  MarketData.of({
    capabilities: [],
    geocoder: disabledGeocoder,
    planning: PlanningConstraints.disabled,
    epc: EpcRegister.disabled,
    connectivity: Connectivity.disabled,
    askingMarket: AskingMarket.disabled,
    pricePaid: PricePaidImporter.disabled,
  }),
)

const MessagingTest = Layer.succeed(OutboundMessaging, OutboundMessaging.logging)

export const ServicesTest = Layer.mergeAll(PlatformLive, MarketDataTest, MessagingTest).pipe(
  Layer.provideMerge(DatabaseLive),
)

export interface TestOrganisation {
  readonly organisationId: string
  readonly branchId: string
  readonly brandId: string
  readonly valuerId: string
  readonly actor: StaffActor
}

const HOUR = 60 * 60 * 1000

export const slotFrom = (offsetHours: number, valuerId: string) => {
  const start = new Date(Date.now() + offsetHours * HOUR)
  return {
    startAt: toIso(start) satisfies IsoDateTime,
    endAt: toIso(new Date(start.getTime() + HOUR)),
    valuerUserIds: [UserId.make(valuerId)],
  }
}

const createOrganisation = (autoSendPack: boolean) =>
  Effect.gen(function* () {
    const db = yield* Database
    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
    const organisationId = `org_t${suffix}`
    const branchId = `br_t${suffix}`
    const brandId = `brd_t${suffix}`
    const adminId = `usr_admin_${suffix}`
    const valuerId = `usr_valuer_${suffix}`
    yield* db
      .insert(organisations)
      .values({ id: organisationId, name: "Test Estates" })
      .pipe(Effect.orDie)
    yield* db
      .insert(branches)
      .values({
        id: branchId,
        organisationId,
        name: "Test Branch",
        phone: "020 7946 0000",
        email: "branch@example.test",
        autoSendPreValuationPack: autoSendPack,
      })
      .pipe(Effect.orDie)
    yield* db
      .insert(brands)
      .values({ id: brandId, organisationId, name: "Test Estates" })
      .pipe(Effect.orDie)
    yield* db
      .insert(staffMemberships)
      .values([
        {
          userId: adminId,
          organisationId,
          role: "admin",
          branchIds: [branchId],
          permissions: ["approve_proposals"],
        },
        {
          userId: valuerId,
          organisationId,
          role: "valuer",
          branchIds: [branchId],
          permissions: [],
        },
      ])
      .pipe(Effect.orDie)
    yield* db
      .insert(valuerProfiles)
      .values({ userId: valuerId, organisationId, displayName: "Val Uer", bio: "Local valuer." })
      .pipe(Effect.orDie)
    yield* db
      .insert(packTemplates)
      .values(
        (["sales", "lettings", "sales_and_lettings"] as const).map((valuationType) => ({
          id: `tpl_t${suffix}_${valuationType}`,
          organisationId,
          brandId,
          valuationType,
          blockOrder: [...DEFAULT_BLOCK_ORDER],
          disabledBlocks: [],
          showIndicativeRange: false,
          ...DEFAULT_TEMPLATE_COPY[valuationType],
        })),
      )
      .pipe(Effect.orDie)
    return {
      organisationId,
      branchId,
      brandId,
      valuerId,
      actor: {
        userId: UserId.make(adminId),
        organisationId: OrganisationId.make(organisationId),
        role: "admin",
        branchIds: [BranchId.make(branchId)],
        permissions: ["approve_proposals"],
      },
    } satisfies TestOrganisation
  })

const ORGANISATION_TABLES = [
  "outbox_events",
  "audit_events",
  "tasks",
  "outbound_messages",
  "pre_valuation_packs",
  "valuation_report_versions",
  "instructions",
  "listings",
  "verifications",
  "compliance_holds",
  "file_notes",
  "property_media",
  "property_change_log",
  "market_transactions",
  "testimonials",
  "valuer_profiles",
  "pack_templates",
  "staff_memberships",
  "reference_sequences",
] as const

const cleanupOrganisation = (organisationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database
    const sql = db.$client
    const valuationIds = sql`SELECT id FROM valuations WHERE organisation_id = ${organisationId}`
    const propertyIds = sql`SELECT id FROM properties WHERE organisation_id = ${organisationId}`
    yield* sql`DELETE FROM valuation_owners WHERE valuation_id IN (${valuationIds})`
    yield* sql`DELETE FROM valuation_appointments WHERE valuation_id IN (${valuationIds})`
    yield* sql`DELETE FROM valuation_legs WHERE valuation_id IN (${valuationIds})`
    yield* sql`DELETE FROM comparable_evidence WHERE valuation_id IN (${valuationIds})`
    yield* sql`DELETE FROM valuation_visits WHERE valuation_id IN (${valuationIds})`
    yield* sql`DELETE FROM property_owners WHERE property_id IN (${propertyIds})`
    yield* sql`DELETE FROM property_intelligence WHERE property_id IN (${propertyIds})`
    for (const table of ORGANISATION_TABLES) {
      yield* sql`DELETE FROM ${sql(table)} WHERE organisation_id = ${organisationId}`
    }
    yield* sql`DELETE FROM valuations WHERE organisation_id = ${organisationId}`
    yield* sql`DELETE FROM properties WHERE organisation_id = ${organisationId}`
    yield* sql`DELETE FROM parties WHERE organisation_id = ${organisationId}`
    yield* sql`DELETE FROM brands WHERE organisation_id = ${organisationId}`
    yield* sql`DELETE FROM branches WHERE organisation_id = ${organisationId}`
    yield* sql`DELETE FROM organisations WHERE id = ${organisationId}`
  }).pipe(Effect.orDie)

export const withOrganisation = <A, E, R>(
  use: (organisation: TestOrganisation) => Effect.Effect<A, E, R>,
  options: { readonly autoSendPack?: boolean } = {},
) =>
  Effect.acquireUseRelease(createOrganisation(options.autoSendPack ?? false), use, (organisation) =>
    cleanupOrganisation(organisation.organisationId),
  )

export const conflictOf = (error: unknown): Conflict | null =>
  error instanceof Conflict ? error : null

export const preconditionOf = (error: unknown): PreconditionFailed | null =>
  error instanceof PreconditionFailed ? error : null

export const tokenInactiveOf = (error: unknown): TokenInactive | null =>
  error instanceof TokenInactive ? error : null

const LOCK_WAIT = {
  pollMs: 10,
  timeoutMs: 2 * SECOND_MS,
} as const

const BackendPids = Schema.Array(Schema.Struct({ pid: Schema.Number }))

const backendPid = Effect.gen(function* () {
  const db = yield* Database
  const rows = yield* db.$client`SELECT pg_backend_pid() AS pid`.pipe(Effect.orDie)
  const [row] = yield* Schema.decodeUnknownEffect(BackendPids)(rows).pipe(Effect.orDie)
  if (row === undefined) return yield* Effect.die("pg_backend_pid returned no row")
  return row.pid
})

const awaitBlockedBy = (pid: number) =>
  Effect.gen(function* () {
    const db = yield* Database
    const sql = db.$client
    for (let waited = 0; waited < LOCK_WAIT.timeoutMs; waited += LOCK_WAIT.pollMs) {
      const waiting =
        yield* sql`SELECT pid FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`.pipe(
          Effect.orDie,
        )
      if (waiting.length > 0) return
      yield* Effect.sleep(LOCK_WAIT.pollMs)
    }
    return yield* Effect.die(`Nothing waited on a lock held by backend ${pid}`)
  })

export const contendWithLock = <H, EH, RH, W, EW, RW, C, EC, RC>(options: {
  readonly hold: Effect.Effect<H, EH, RH>
  readonly whileHeld: Effect.Effect<W, EW, RW>
  readonly contender: Effect.Effect<C, EC, RC>
}) =>
  Effect.gen(function* () {
    const transaction = yield* Transaction
    const locked = yield* Deferred.make<number, EH | EW>()
    const release = yield* Deferred.make<void>()
    const holder = yield* Effect.forkScoped(
      transaction
        .run(
          Effect.gen(function* () {
            yield* options.hold
            yield* Deferred.succeed(locked, yield* backendPid)
            yield* Deferred.await(release)
            return yield* options.whileHeld
          }),
        )
        .pipe(Effect.tapCause((cause) => Deferred.failCause(locked, cause))),
    )
    const pid = yield* Deferred.await(locked)
    const contender = yield* Effect.forkScoped(options.contender)
    yield* awaitBlockedBy(pid)
    yield* Deferred.succeed(release, undefined)
    const held = yield* Fiber.join(holder)
    const contended = yield* Fiber.join(contender)
    return { held, contended }
  }).pipe(Effect.scoped)
