import { createHash } from "node:crypto"
import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import {
  LinkKind,
  DecantAbatement,
  DecantCase,
  DecantError,
  Summary,
  type Action,
  type CaseFilter,
  type Due,
} from "@proply/contracts/decants"
import {
  and,
  Database,
  decantCases,
  documents,
  esignEnvelopes,
  decantChanges,
  decantHandoffs,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  listings,
  lt,
  or,
  properties,
  tasks,
  tenancies,
} from "@proply/db"
import { Audit, decodeStored, Ids, now, Outbox, Tasks, Transaction } from "../platform"
import { queueMessages } from "../appraisal/services/messages"
import { activeLink, senior, canAccess, choices, fail, limits, terminal } from "./rules"

export const atomic = <A, E, R>(program: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Effect.service(Transaction), (tx) => tx.run(program))
export const decide = <A>(run: () => A) =>
  Effect.try({
    try: run,
    catch: (err) =>
      err instanceof DecantError
        ? err
        : fail("INVALID_INPUT", "Check the case values and try again."),
  })
export const hash = (value: string) => createHash("sha256").update(value).digest("hex")
export const absent = () => fail("NOT_FOUND", "No matching decant was found.")
export const denied = () => fail("ACCESS_DENIED", "You do not have access to this action.")
export const conflict = () =>
  fail("VERSION_CONFLICT", "The case has changed. Refresh it before continuing.")
export const decodeCase = (row: typeof decantCases.$inferSelect) =>
  decodeStored(DecantCase, { table: "decant_cases", rowId: row.id })(row.state).pipe(
    Effect.mapError(() => fail("INVALID_INPUT", "Stored case data failed validation.")),
    Effect.flatMap((item) =>
      item.id === row.id &&
      item.version === row.version &&
      item.tenancy.organisationId === row.organisationId &&
      item.branchId === row.branchId &&
      item.tenancyId === row.tenancyId &&
      item.propertyId === row.propertyId
        ? Effect.succeed(item)
        : Effect.fail(absent()),
    ),
  )
export const byId = Effect.fn("Decants.byId")(function* (
  id: string,
  lock: boolean,
  actor?: StaffActor,
) {
  const db = yield* Database
  const query = db
    .select()
    .from(decantCases)
    .where(
      and(
        eq(decantCases.id, id),
        actor ? eq(decantCases.organisationId, actor.organisationId) : undefined,
        actor ? inArray(decantCases.branchId, [...actor.branchIds]) : undefined,
      ),
    )
  const [row] = yield* (lock ? query.for("update") : query).pipe(Effect.orDie)
  if (!row) return yield* absent()
  const item = yield* decodeCase(row)
  if (actor && !canAccess(actor, item)) return yield* denied()
  return item
})
const pattern = (text: string) =>
  "%" + text.replaceAll("\\", "\\\\").replaceAll("_", "\\_").replaceAll("%", "\\%") + "%"
export const listCases = Effect.fn("Decants.list")(function* (
  actor: StaffActor,
  filter: CaseFilter,
) {
  if (
    actor.role === "valuer" ||
    (filter.branchId && !actor.branchIds.some((id) => id === filter.branchId))
  )
    return yield* denied()
  const db = yield* Database
  const rows = yield* db
    .select()
    .from(decantCases)
    .where(
      and(
        eq(decantCases.organisationId, actor.organisationId),
        inArray(decantCases.branchId, [...actor.branchIds]),
        filter.branchId ? eq(decantCases.branchId, filter.branchId) : undefined,
        filter.active === undefined ? undefined : eq(decantCases.active, filter.active),
        filter.query ? ilike(decantCases.searchText, pattern(filter.query)) : undefined,
        filter.cursor ? lt(decantCases.reference, filter.cursor) : undefined,
      ),
    )
    .orderBy(desc(decantCases.reference))
    .limit(limits.pageSize + 1)
    .pipe(Effect.orDie)
  const items = yield* Effect.forEach(rows.slice(0, limits.pageSize), (row) =>
    decodeStored(Summary, { table: "decant_cases", rowId: row.id })(row.state).pipe(
      Effect.mapError(() => fail("INVALID_INPUT", "Check the stored case summary.")),
    ),
  )
  return {
    items,
    nextCursor: rows.length > limits.pageSize ? (items.at(-1)?.reference ?? null) : null,
  }
})
export const searchTenancies = Effect.fn("Decants.tenancies")(function* (
  actor: StaffActor,
  query: string,
  branchId?: string,
) {
  if (
    actor.role === "valuer" ||
    actor.role === "accounts" ||
    (branchId && !actor.branchIds.some((b) => b === branchId))
  )
    return yield* denied()
  const db = yield* Database
  const term = pattern(query.trim())
  return yield* db
    .select({
      id: tenancies.id,
      reference: tenancies.reference,
      branchId: tenancies.branchId,
      address: properties.line1,
      postcode: properties.postcode,
      serviceLevel: tenancies.serviceLevel,
    })
    .from(tenancies)
    .innerJoin(properties, eq(properties.id, tenancies.propertyId))
    .where(
      and(
        eq(tenancies.organisationId, actor.organisationId),
        eq(properties.organisationId, actor.organisationId),
        eq(properties.branchId, tenancies.branchId),
        inArray(tenancies.branchId, [...actor.branchIds]),
        branchId ? eq(tenancies.branchId, branchId) : undefined,
        isNull(tenancies.archivedAt),
        isNull(properties.archivedAt),
        eq(tenancies.status, "active"),
        or(
          ilike(tenancies.reference, term),
          ilike(properties.line1, term),
          ilike(properties.postcode, term),
        ),
      ),
    )
    .orderBy(desc(tenancies.reference))
    .limit(limits.searchLimit)
    .pipe(Effect.orDie)
})
export const getCase = Effect.fn("Decants.get")(function* (actor: StaffActor, id: string) {
  const db = yield* Database
  const item = yield* byId(id, false, actor)
  const rows = yield* db.query.decantChanges
    .findMany({
      where: { caseId: id, organisationId: actor.organisationId, version: { lte: item.version } },
      orderBy: { version: "desc" },
    })
    .pipe(Effect.orDie)
  const files = yield* db
    .select({
      id: documents.id,
      title: documents.title,
      category: documents.category,
      createdAt: documents.createdAt,
      envelopeId: esignEnvelopes.id,
      status: esignEnvelopes.status,
    })
    .from(documents)
    .leftJoin(
      esignEnvelopes,
      and(
        eq(esignEnvelopes.documentId, documents.id),
        eq(esignEnvelopes.organisationId, actor.organisationId),
        eq(esignEnvelopes.branchId, item.branchId),
      ),
    )
    .where(
      and(
        eq(documents.linkedEntityId, id),
        eq(documents.branchId, item.branchId),
        eq(documents.organisationId, actor.organisationId),
        inArray(documents.category, [
          "decant_receipt",
          "decant_evidence",
          "decant_agreement",
          "mutual_surrender",
          "loss_adjuster_pack",
        ]),
      ),
    )
    .orderBy(desc(documents.createdAt))
    .pipe(Effect.orDie)
  return {
    item,
    links: senior(actor) ? LinkKind.literals.filter((kind) => activeLink(item, kind)) : [],
    files: files.map((file) => ({ ...file, createdAt: file.createdAt.toISOString() })),
    allowed: choices(item, actor.role),
    history: rows.map((r) => ({
      version: r.version,
      action: r.action,
      at: r.createdAt.toISOString(),
      by: r.actor,
      detail: r.detail,
    })),
  }
})
export interface Write {
  actor: string
  key: string
  digest: string
  name: string
  data: Schema.Json
  detail: string | null
}
export const replay = Effect.fn("Decants.replay")(function* (organisationId: string, write: Write) {
  const db = yield* Database
  const identity = { organisationId, actor: write.actor, idempotencyKey: write.key }
  yield* db.$client`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(identity)},0))`.pipe(
    Effect.orDie,
  )
  const existing = yield* db.query.decantChanges.findFirst({ where: identity }).pipe(Effect.orDie)
  if (!existing) return null
  if (existing.digest !== write.digest || existing.action !== write.name)
    return yield* fail(
      "IDEMPOTENCY_CONFLICT",
      "This request ID was already used for different data.",
    )
  return { id: existing.caseId, version: existing.version }
})
export const writeFor = (
  actor: string,
  key: string,
  name: string,
  data: Schema.Json,
  detail: string | null = null,
): Write => ({ actor, key, name, data, digest: hash(JSON.stringify(data)), detail })
export const describeAction = (action: Action) =>
  "reason" in action
    ? action.reason
    : "emergencyOverrideReason" in action
      ? action.emergencyOverrideReason
      : "approvalRef" in action
        ? action.approvalRef
        : "bookingRef" in action
          ? action.bookingRef
          : null
const taskKey = (item: DecantCase, task: Due) => [item.id, task.kind, task.dueAt].join(":")
const projectTasks = Effect.fn("Decants.projectTasks")(function* (
  previous: DecantCase | null,
  item: DecantCase,
) {
  const db = yield* Database
  const queue = yield* Tasks
  const at = yield* now
  const scope = { organisationId: item.tenancy.organisationId, branchId: item.branchId }
  const existing = previous?.tasks ?? []
  for (const task of existing) {
    if (!item.tasks.some((t) => taskKey(item, t) === taskKey(item, task)))
      yield* db
        .update(tasks)
        .set({ status: "done", completedAt: at })
        .where(
          and(
            eq(tasks.organisationId, scope.organisationId),
            eq(tasks.status, "open"),
            eq(tasks.dedupeKey, taskKey(item, task)),
          ),
        )
        .pipe(Effect.orDie)
  }
  for (const task of item.tasks) {
    const dedupeKey = taskKey(item, task)
    if (existing.some((t) => taskKey(item, t) === dedupeKey)) {
      if (task.alerted)
        yield* db
          .update(tasks)
          .set({ urgent: true })
          .where(and(eq(tasks.dedupeKey, dedupeKey), eq(tasks.status, "open")))
          .pipe(Effect.orDie)
      continue
    }
    yield* queue.create({
      ...scope,
      kind: "decant",
      title: `${item.reference} ${task.title}`,
      detail: item.address,
      dueAt: new Date(task.dueAt),
      urgent: task.dueAt <= at.toISOString() || item.decantType === "EmergencyTemporaryDecant",
      assigneeUserId: null,
      valuationId: null,
      instructionId: null,
      legKind: null,
      dedupeKey,
    })
  }
})
const market = Effect.fn("Decants.market")(function* (item: DecantCase) {
  const db = yield* Database
  const bus = yield* Outbox
  const { propertyId, branchId } = item
  const organisationId = item.tenancy.organisationId
  const scope = { organisationId, branchId }
  yield* db.$client`SELECT id FROM properties WHERE id=${propertyId} AND organisation_id=${organisationId} FOR UPDATE`.pipe(
    Effect.orDie,
  )
  const hold = yield* db.query.decantCases
    .findFirst({ where: { organisationId, propertyId, marketingHold: true } })
    .pipe(Effect.orDie)
  yield* db
    .update(properties)
    .set({ decantHold: !!hold })
    .where(and(eq(properties.organisationId, organisationId), eq(properties.id, propertyId)))
    .pipe(Effect.orDie)
  yield* bus.enqueue({
    ...scope,
    entity: "property",
    entityId: propertyId,
    topic: "property.decant_hold.changed",
  })
  if (!hold) return
  const rows = yield* db
    .update(listings)
    .set({ onMarket: false, status: "suspended" })
    .where(
      and(
        eq(listings.organisationId, organisationId),
        eq(listings.propertyId, propertyId),
        or(eq(listings.onMarket, true), eq(listings.status, "available")),
      ),
    )
    .returning({ id: listings.id })
    .pipe(Effect.orDie)
  for (const row of rows)
    yield* bus.enqueue({
      ...scope,
      entity: "listing",
      entityId: row.id,
      topic: "listing.suspended",
    })
})
export const dueAt = (item: DecantCase) => {
  const next = item.tasks
    .filter((t) => !t.alerted)
    .toSorted((a, b) => a.dueAt.localeCompare(b.dueAt))[0]
  return next ? new Date(next.dueAt) : null
}
export const persist = Effect.fn("Decants.persist")(function* (
  previous: DecantCase | null,
  item: DecantCase,
  write: Write,
  topics: readonly string[],
) {
  const db = yield* Database
  const audit = yield* Audit
  const bus = yield* Outbox
  const ids = yield* Ids
  const stamp = new Date(item.updatedAt)
  const scope = { organisationId: item.tenancy.organisationId, branchId: item.branchId }
  const values = {
    ...scope,
    id: item.id,
    propertyId: item.propertyId,
    tenancyId: item.tenancyId,
    reference: item.reference,
    active: !terminal(item),
    marketingHold: item.marketingHold,
    searchText: [item.reference, item.address, item.tenancyReference].join(" "),
    version: item.version,
    state: yield* Schema.encodeEffect(DecantCase)(item).pipe(
      Effect.mapError(() => fail("INVALID_INPUT", "The change did not produce a valid decant.")),
    ),
    updatedAt: stamp,
    nextCheckAt: dueAt(item),
  }
  if (!previous) {
    const rows = yield* db
      .insert(decantCases)
      .values(values)
      .onConflictDoNothing()
      .returning({ id: decantCases.id })
      .pipe(Effect.orDie)
    if (!rows.length) return yield* fail("OPEN_CASE", "This tenancy already has an active case.")
  } else {
    const rows = yield* db
      .update(decantCases)
      .set(values)
      .where(
        and(
          eq(decantCases.id, item.id),
          eq(decantCases.version, previous.version),
          eq(decantCases.organisationId, scope.organisationId),
        ),
      )
      .returning({ id: decantCases.id })
      .pipe(Effect.orDie)
    if (!rows.length) return yield* conflict()
  }
  yield* db
    .insert(decantChanges)
    .values({
      organisationId: scope.organisationId,
      caseId: item.id,
      version: item.version,
      actor: write.actor,
      action: write.name,
      body: write.data,
      digest: write.digest,
      idempotencyKey: write.key,
      detail: write.detail,
      createdAt: stamp,
    })
    .pipe(Effect.orDie)
  yield* audit.record({
    organisationId: scope.organisationId,
    entityType: "decant",
    entityId: item.id,
    actorUserId: write.actor.startsWith("staff:") ? write.actor.slice(6) : null,
    action: "decant." + write.name,
    detail: write.detail,
  })
  if (!previous || item.marketingHold !== previous.marketingHold) yield* market(item)
  yield* projectTasks(previous, item)
  for (const topic of topics) {
    const entity = topic.startsWith("tenancy.") ? "tenancy" : "decant"
    yield* bus.enqueue({
      ...scope,
      entity,
      entityId: entity === "decant" ? item.id : item.tenancyId,
      topic,
    })
    if (item.abatement && topic.startsWith("decant.rent_abatement.")) {
      const handoff = topic.replace("decant.", "tenancy.")
      const payload = Schema.encodeSync(DecantAbatement)(item.abatement)
      yield* db
        .insert(decantHandoffs)
        .values({
          id: yield* ids.make("outbox"),
          caseId: item.id,
          version: item.version,
          topic: handoff,
          payload,
          nextAttemptAt: stamp,
        })
        .pipe(Effect.orDie)
      yield* bus.enqueue(
        { ...scope, entity: "tenancy", entityId: item.tenancyId, topic: handoff },
        { schema: DecantAbatement, value: item.abatement },
      )
    }
  }
  if (previous?.arrearsHeld !== item.arrearsHeld)
    yield* bus.enqueue({
      ...scope,
      entity: "tenancy",
      entityId: item.tenancyId,
      topic: item.arrearsHeld ? "tenancy.decant_hold.started" : "tenancy.decant_hold.review",
    })
  if (!previous || previous.status !== item.status || write.name === "alert") {
    const contacts = [...item.tenancy.adultEmails, item.tenancy.landlordEmail]
    if (item.extension && item.policy) contacts.push(item.policy.lossAdjusterEmail)
    yield* queueMessages(
      contacts.map((email) => ({ email, phone: null })),
      ["email"],
      {
        organisationId: scope.organisationId,
        relatedEntity: "decant",
        relatedId: item.id,
        template: "decant_notice",
        subject: `${item.reference} accommodation update`,
        body: `Your accommodation case ${item.reference} has an update. ${item.returnDate ? "Return date " + item.returnDate + ". " : ""}${item.extension ? "We are arranging an extension. " : ""}Contact your property manager for details.`,
      },
    )
  }
  return { id: item.id, version: item.version }
})
