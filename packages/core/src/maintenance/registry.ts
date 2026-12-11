import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  REPAIR_LIMITS,
  Supplier,
  TargetTerms,
  date,
  type StaffCommand,
  type Target,
  type WorkOrder,
} from "@proply/contracts/maintenance"
import {
  and,
  Database,
  eq,
  maintenanceLimits,
  maintenanceSuppliers,
  maintenanceTargets,
  parties,
} from "@proply/db"
import { Ids, now } from "../platform"
import { recipientsFor } from "../compliance/readiness"
import { listActiveOccupiers } from "../lettings"
import { londonDate } from "../appraisal/domain/dates"
import { conflict, fail, forbidden, missing, preferred } from "./domain"
import {
  audit,
  decode,
  lock,
  manager,
  publish,
  receipt,
  scopeOf,
  staffScope,
  type Principal,
  type Scope,
} from "./store"
import { REPAIRS as C } from "./config"

export const getSupplier = Effect.fn("Repair.supplier")(function* (s: Scope, id: string) {
  const db = yield* Database
  const t = maintenanceSuppliers
  const [row] = yield* db
    .select()
    .from(t)
    .where(and(eq(t.id, id), eq(t.organisationId, s.organisationId), eq(t.branchId, s.branchId)))
    .for("share")
    .pipe(Effect.orDie)
  if (!row) return yield* missing()
  const data = yield* decode(Supplier, row.state)
  if (data.id !== id || data.version !== row.version) return yield* conflict()
  return data
})
export const suppliersFor = Effect.fn("Repair.suppliers")(function* (s: Scope) {
  const db = yield* Database
  const rows = yield* db.query.maintenanceSuppliers
    .findMany({ where: scopeOf(s), orderBy: { id: "asc" } })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, (r) => decode(Supplier, r.state))
})

type TargetRow = typeof maintenanceTargets.$inferSelect
export const fromTarget = Effect.fn("Repair.target")(function* (row: TargetRow) {
  const terms = yield* decode(TargetTerms, row.state)
  return {
    id: row.id,
    propertyId: row.propertyId,
    blockId: row.blockId,
    label: row.label,
    terms,
    version: row.version,
  } satisfies Target
})
export const targetFor = Effect.fn("Repair.targetFor")(function* (s: Scope, id: string) {
  const db = yield* Database
  const t = maintenanceTargets
  const [row] = yield* db
    .select()
    .from(t)
    .where(and(eq(t.id, id), eq(t.organisationId, s.organisationId), eq(t.branchId, s.branchId)))
    .for("share")
    .pipe(Effect.orDie)
  if (!row) return yield* missing()
  return yield* fromTarget(row)
})
export const propertyFor = Effect.fn("Repair.property")(function* (s: Scope, id: string) {
  const db = yield* Database
  const row = yield* db.query.properties
    .findFirst({ where: { ...scopeOf(s), id, archivedAt: { isNull: true } } })
    .pipe(Effect.orDie)
  if (!row) return yield* missing()
  return row
})
export const resolveTerms = Effect.fn("Repair.terms")(function* (
  actor: StaffActor,
  s: Scope,
  propertyId: string | null,
  t: TargetTerms,
) {
  const db = yield* Database
  if (!propertyId) {
    if (t.service !== "block" || t.tenancyId)
      return yield* fail("Communal work needs block authority.")
    return t
  }
  yield* propertyFor(s, propertyId)
  const occupied = yield* listActiveOccupiers(actor, { ...scopeOf(s), propertyId }).pipe(
    Effect.mapError(missing),
  )
  const occupancy = t.tenancyId
    ? occupied.find((row) => row.tenancyId === t.tenancyId)
    : occupied.length === 1
      ? occupied[0]
      : undefined
  if (!occupancy) {
    if (occupied.length || t.tenancyId)
      return yield* fail("Choose the active tenancy for this property.")
    if (t.service !== "void" && t.service !== "unverified")
      return yield* fail("Only a verified void instruction can authorise work here.")
    if (t.landlordId) {
      const owner = yield* db.query.propertyOwners
        .findFirst({ where: { propertyId, partyId: t.landlordId } })
        .pipe(Effect.orDie)
      if (!owner) return yield* missing()
    }
    return { ...t, tenancyId: null, occupiers: [], blockWal: null }
  }
  const lease = yield* db.query.tenancies
    .findFirst({ where: { ...scopeOf(s), id: occupancy.tenancyId, propertyId } })
    .pipe(Effect.orDie)
  if (!lease) return yield* missing()
  if (
    lease.branchId !== s.branchId ||
    lease.propertyId !== propertyId ||
    !occupancy.partyIds.length
  )
    return yield* fail("Check the active tenancy and adult occupiers.")
  const limit = lease.landlordWalPence
  if (limit !== null && limit > BigInt(REPAIR_LIMITS.maximumPence))
    return yield* fail("Review the tenancy spend limit.")
  const self = lease.managementAuthority === "landlord_self_managed"
  return {
    ...t,
    tenancyId: lease.id,
    occupiers: [...occupancy.partyIds].toSorted(),
    landlordId: lease.landlordPartyId,
    service: self ? ("let_only" as const) : lease.serviceLevel,
    addendum: !self && lease.serviceLevel === "rent_collection",
    blockWal: null,
    landlordWal: limit === null ? t.landlordWal : Number(limit),
  }
})

export const currentOccupiers = Effect.fn("Repair.occupiers")(function* (
  s: Scope,
  target: Pick<Target, "propertyId" | "blockId">,
  tenancyId: string | null,
) {
  const day = londonDate(yield* now)
  const recipients = yield* recipientsFor(
    { ...scopeOf(s), propertyId: target.propertyId, blockId: target.blockId },
    day,
  )
  return [
    ...new Set(
      recipients
        .filter(
          (r) =>
            r.status !== "open" && r.startDate <= day && (!tenancyId || r.tenancyId === tenancyId),
        )
        .map((r) => r.partyId),
    ),
  ].toSorted()
})
export const verifyCurrent = Effect.fn("Repair.verifyCurrent")(function* (
  s: Scope,
  target: Target,
) {
  const current = yield* targetFor(s, target.id)
  if (current.version !== target.version)
    return yield* fail("The management instruction changed. Review the repair authority.")
  const t = target.terms
  const active = yield* currentOccupiers(s, target, t.tenancyId)
  if (active.join(",") !== [...t.occupiers].toSorted().join(","))
    return yield* fail("Occupancy changed. Review the repair.")
  if (!target.propertyId) return
  const db = yield* Database
  yield* propertyFor(s, target.propertyId)
  const sql = db.$client
  const today = londonDate(yield* now)
  const rows =
    yield* sql`SELECT id FROM tenancies WHERE organisation_id=${s.organisationId} AND start_date<=${today} AND property_id=${target.propertyId} AND status IN ('active','ending') AND archived_at IS NULL AND (vacate_date IS NULL OR vacate_date>=${today}) FOR SHARE`.pipe(
      Effect.orDie,
    )
  if (!t.tenancyId) {
    if (rows.length) return yield* fail("The property is now occupied. Review tenant access.")
    return
  }
  const lease = yield* db.query.tenancies
    .findFirst({ where: { ...scopeOf(s), id: t.tenancyId, propertyId: target.propertyId } })
    .pipe(Effect.orDie)
  if (
    !lease ||
    lease.archivedAt ||
    lease.startDate > today ||
    !["active", "ending"].includes(lease.status) ||
    (lease.vacateDate && lease.vacateDate < today) ||
    lease.landlordPartyId !== t.landlordId ||
    (lease.managementAuthority === "landlord_self_managed" ? "let_only" : lease.serviceLevel) !==
      t.service ||
    (lease.landlordWalPence !== null && lease.landlordWalPence !== BigInt(t.landlordWal ?? -1))
  )
    return yield* fail("Tenancy authority changed. Review the repair.")
})

export const defaultTerms: TargetTerms = {
  service: "unverified",
  addendum: false,
  emergencyAuthority: false,
  agencyWal: null,
  landlordWal: null,
  blockWal: null,
  minPliPence: C.minPliPence,
  accredited: false,
  markupBps: 0,
  requiresQuote: false,
  keySets: [],
  assetSupplier: null,
  propertySupplier: null,
  blockSupplier: null,
  landlordSupplier: null,
  asset: null,
  warranty: null,
  tenancyId: null,
  landlordId: null,
  occupiers: [],
  evidence: "Awaiting instruction",
}
export const sourceTarget = Effect.fn("Repair.sourceTarget")(function* (
  actor: StaffActor,
  s: Scope,
  propertyId: string | null,
  blockId: string | null,
) {
  const db = yield* Database
  if ((propertyId === null) === (blockId === null)) return yield* missing()
  yield* lock("target:" + (propertyId ?? blockId))
  const row = yield* db.query.maintenanceTargets
    .findFirst({
      where: { ...scopeOf(s), ...(propertyId ? { propertyId } : { blockId: blockId ?? "" }) },
    })
    .pipe(Effect.orDie)
  if (row) {
    const target = yield* fromTarget(row)
    yield* verifyCurrent(s, target)
    return target
  }
  const property = propertyId ? yield* propertyFor(s, propertyId) : null
  const block = blockId
    ? yield* db.query.complianceBlocks
        .findFirst({ where: { ...scopeOf(s), id: blockId } })
        .pipe(Effect.orDie)
    : null
  if (!property && !block) return yield* missing()
  const terms = property
    ? yield* resolveTerms(actor, s, propertyId, defaultTerms)
    : { ...defaultTerms, occupiers: yield* currentOccupiers(s, { blockId, propertyId }, null) }
  const id = yield* (yield* Ids).make("repair")
  const label = property ? property.line1 + ", " + property.postcode : (block?.label ?? "")
  const [created] = yield* db
    .insert(maintenanceTargets)
    .values({ ...scopeOf(s), id, propertyId, blockId, label, state: terms })
    .returning()
    .pipe(Effect.orDie)
  if (!created) return yield* conflict()
  return yield* fromTarget(created)
})

type Setup = Exclude<StaffCommand, { _tag: "change" | "create" | "revoke" | "reviewRenewal" }>
export const setup = Effect.fn("Repair.setup")(function* (
  actor: StaffActor,
  p: Principal,
  c: Setup,
) {
  if (!manager(p)) return yield* forbidden()
  const db = yield* Database
  const ids = yield* Ids
  const scope = scopeOf(p)
  let id: string
  switch (c["_tag"]) {
    case "limit": {
      if (actor.role !== "admin") return yield* forbidden()
      const membership = yield* db.query.staffMemberships
        .findFirst({ where: { organisationId: p.organisationId, userId: c.userId } })
        .pipe(Effect.orDie)
      if (!membership?.branchIds.includes(p.branchId)) return yield* missing()
      const t = maintenanceLimits
      yield* db
        .insert(t)
        .values({ ...scope, userId: c.userId, pence: c.pence })
        .onConflictDoUpdate({
          target: [t.organisationId, t.branchId, t.userId],
          set: { pence: c.pence },
        })
        .pipe(Effect.orDie)
      id = c.userId
      break
    }
    case "supplier": {
      const t = maintenanceSuppliers
      id = c.existingId ?? (yield* ids.make("party"))
      if (
        !c.supplier.trades.length ||
        new Set(c.supplier.certificates.map((v) => v.kind)).size !== c.supplier.certificates.length
      )
        return yield* fail("Select trades and one current record per credential.")
      const state = { ...c.supplier, id, version: c.version + 1 }
      if (c.existingId) {
        const rows = yield* db
          .update(t)
          .set({ state, version: state.version })
          .where(
            and(
              eq(t.id, id),
              eq(t.organisationId, p.organisationId),
              eq(t.branchId, p.branchId),
              eq(t.version, c.version),
            ),
          )
          .returning()
          .pipe(Effect.orDie)
        if (!rows.length) return yield* conflict()
        yield* db
          .update(parties)
          .set({ displayName: state.name, email: state.email })
          .where(and(eq(parties.id, id), eq(parties.organisationId, p.organisationId)))
          .pipe(Effect.orDie)
      } else {
        if (c.version !== 0) return yield* conflict()
        yield* db
          .insert(parties)
          .values({
            id,
            organisationId: p.organisationId,
            displayName: state.name,
            email: state.email,
            kind: "company",
          })
          .pipe(Effect.orDie)
        yield* db
          .insert(t)
          .values({ ...scope, id, state })
          .pipe(Effect.orDie)
      }
      break
    }
    case "target": {
      if ((c.propertyId === null) === (c.blockId === null))
        return yield* fail("Select one property or block.")
      id = c.existingId ?? (yield* ids.make("repair"))
      yield* lock("target:" + (c.propertyId ?? c.blockId ?? id))
      const existing = c.existingId
        ? yield* db.query.maintenanceTargets
            .findFirst({ where: { ...scope, id } })
            .pipe(Effect.orDie)
        : null
      if (
        c.existingId &&
        (!existing || existing.propertyId !== c.propertyId || existing.blockId !== c.blockId)
      )
        return yield* missing()
      if ((existing?.version ?? 0) !== c.version) return yield* conflict()
      const property = c.propertyId ? yield* propertyFor(scope, c.propertyId) : null
      const blockId = c.blockId
      const block = blockId
        ? yield* db.query.complianceBlocks
            .findFirst({ where: { ...scope, id: blockId } })
            .pipe(Effect.orDie)
        : null
      if (!property && !block) return yield* missing()
      const label = property ? property.line1 + ", " + property.postcode : (block?.label ?? "")
      const terms = yield* resolveTerms(
        actor,
        scope,
        c.propertyId,
        blockId
          ? { ...c.terms, landlordId: null, occupiers: yield* currentOccupiers(scope, c, null) }
          : c.terms,
      )
      for (const partyId of [...terms.occupiers, terms.landlordId]) {
        if (
          partyId &&
          !(yield* db.query.parties
            .findFirst({ where: { organisationId: p.organisationId, id: partyId } })
            .pipe(Effect.orDie))
        )
          return yield* missing()
      }
      for (const supplier of [
        terms.warranty?.contractorId,
        terms.landlordSupplier,
        terms.assetSupplier,
        terms.blockSupplier,
        terms.propertySupplier,
      ])
        if (supplier) yield* getSupplier(scope, supplier)
      const t = maintenanceTargets
      const values = {
        ...scope,
        id,
        label,
        propertyId: c.propertyId,
        blockId,
        state: terms,
        version: c.version + 1,
      }
      const rows = existing
        ? yield* db
            .update(t)
            .set(values)
            .where(and(eq(t.id, id), eq(t.version, c.version)))
            .returning()
            .pipe(Effect.orDie)
        : yield* db.insert(t).values(values).onConflictDoNothing().returning().pipe(Effect.orDie)
      if (!rows.length) return yield* conflict()
      break
    }
  }
  yield* audit(p, id, "maintenance." + c["_tag"], JSON.stringify(c))
  yield* publish(p, id, "maintenance.configuration_changed")
  return receipt(id)
})
interface Registration {
  branchId: string
  contractorId: string
  kind: Supplier["certificates"][number]["kind"]
  asOf: string
}
export const getContractorRegistration = Effect.fn("Repair.registration")(function* (
  actor: StaffActor,
  input: Registration,
) {
  const s = yield* staffScope(actor, input.branchId)
  const day = yield* decode(date, input.asOf)
  const supplier = yield* getSupplier(s, input.contractorId)
  const c = supplier.certificates.find((x) => x.kind === input.kind)
  return c
    ? {
        verified: supplier.active && c.verified && c.expiryDate >= day,
        reference: c.reference,
        expiryDate: c.expiryDate,
      }
    : null
})
interface Preference {
  branchId: string
  propertyId: string | null
  blockId: string | null
  trade: WorkOrder["trade"]
}
export const getPreferredContractor = Effect.fn("Repair.preferred")(function* (
  actor: StaffActor,
  input: Preference,
) {
  const s = yield* staffScope(actor, input.branchId)
  const db = yield* Database
  if ((input.propertyId === null) === (input.blockId === null)) return yield* missing()
  const row = yield* db.query.maintenanceTargets
    .findFirst({
      where: {
        ...s,
        ...(input.propertyId ? { propertyId: input.propertyId } : { blockId: input.blockId ?? "" }),
      },
    })
    .pipe(Effect.orDie)
  return row
    ? preferred(yield* fromTarget(row), yield* suppliersFor(s), input.trade, londonDate(yield* now))
    : null
})
