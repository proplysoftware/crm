import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import { Effect, Option, Redacted, Schema } from "effect"
import { Forbidden, type StaffActor } from "@proply/contracts/appraisal"
import {
  LockboxCode,
  type RevealLockbox,
  type SetLockbox,
  ViewingError,
} from "@proply/contracts/viewing"
import { and, Database, eq, viewingLockboxes } from "@proply/db"
import { optionalSecret } from "../integrations/env"
import { Audit } from "../platform"
import { blocked } from "./domain"
import {
  checkCurrentAccess,
  ensureOpen,
  loadMarket,
  loadState,
  type Market,
  requireAccess,
  transaction,
} from "./state"
import { VIEWING_CONFIG } from "./viewing.config"

const { keyBytes, nonceBytes, tagBytes } = VIEWING_CONFIG.lockbox
const unavailable = () =>
  new ViewingError({
    status: 503,
    code: "LOCKBOX_UNAVAILABLE",
    message: "Secure lockbox access is unavailable. Contact your administrator.",
    details: [],
  })
const keyMaterial = Effect.gen(function* () {
  const secret = yield* optionalSecret("VIEWING_LOCKBOX_KEY")
  if (Option.isNone(secret)) return yield* unavailable()
  const encoded = Redacted.value(secret.value)
  const key = Buffer.from(encoded, "base64")
  if (key.byteLength !== keyBytes || key.toString("base64") !== encoded) return yield* unavailable()
  return key
})

const scope = ({ organisationId, branchId, propertyId, listingId }: Market) => ({
  organisationId,
  branchId,
  propertyId,
  listingId,
})
const context = (m: Market) => Buffer.from(JSON.stringify(scope(m)))

const seal = (key: Buffer, m: Market, code: typeof LockboxCode.Type) =>
  Effect.try({
    try: () => {
      const nonce = randomBytes(nonceBytes)
      const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: tagBytes })
      cipher.setAAD(context(m))
      const body = Buffer.concat([cipher.update(Redacted.value(code), "utf8"), cipher.final()])
      return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString("base64")
    },
    catch: unavailable,
  })
const open = (key: Buffer, m: Market, sealed: string) =>
  Effect.try({
    try: () => {
      const data = Buffer.from(sealed, "base64")
      const cipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, nonceBytes), {
        authTagLength: tagBytes,
      })
      cipher.setAAD(context(m))
      cipher.setAuthTag(data.subarray(nonceBytes, nonceBytes + tagBytes))
      return Schema.decodeUnknownSync(LockboxCode)(
        Buffer.concat([
          cipher.update(data.subarray(nonceBytes + tagBytes)),
          cipher.final(),
        ]).toString("utf8"),
      )
    },
    catch: unavailable,
  })

export const setLockbox = (actor: StaffActor, input: typeof SetLockbox.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor, "read:viewings")
      yield* requireAccess(actor, "write:keys")
      const m = yield* loadMarket(actor.organisationId, input.listingId, actor)
      const db = yield* Database,
        audit = yield* Audit
      if (input.code === null) {
        yield* db
          .delete(viewingLockboxes)
          .where(
            and(
              eq(viewingLockboxes.listingId, m.listingId),
              eq(viewingLockboxes.organisationId, m.organisationId),
              eq(viewingLockboxes.branchId, m.branchId),
              eq(viewingLockboxes.propertyId, m.propertyId),
            ),
          )
          .pipe(Effect.orDie)
      } else {
        yield* ensureOpen(m)
        const sealedCode = yield* seal(yield* keyMaterial, m, input.code)
        const record = { ...scope(m), sealedCode }
        yield* db
          .insert(viewingLockboxes)
          .values(record)
          .onConflictDoUpdate({ target: viewingLockboxes.listingId, set: record })
          .pipe(Effect.orDie)
      }
      yield* audit.record({
        organisationId: m.organisationId,
        actorUserId: actor.userId,
        entityType: "listing",
        entityId: m.listingId,
        action: input.code === null ? "listing.lockbox_removed" : "listing.lockbox_set",
        restricted: true,
      })
      return true
    }),
  )

export const revealLockbox = (actor: StaffActor, input: typeof RevealLockbox.Type) =>
  transaction(
    Effect.gen(function* () {
      yield* requireAccess(actor, "read:viewings")
      yield* requireAccess(actor, "write:keys")
      const state = yield* loadState(actor, input)
      const { m, v, d, a } = state
      if (actor.userId !== d.assignedUserId && actor.role !== "manager" && actor.role !== "admin")
        return yield* new Forbidden({
          reason: "Only the assigned agent or a manager can view this code.",
        })
      if (
        v.status !== "confirmed" ||
        a.accessMethod !== "lockbox" ||
        d.endAt <= m.at ||
        v.rescheduleRequest
      )
        return yield* blocked(
          "LOCKBOX_RESTRICTED",
          "Select a confirmed lockbox visit that has not ended.",
        )
      yield* checkCurrentAccess(actor, state)
      const db = yield* Database,
        audit = yield* Audit
      const record = yield* db.query.viewingLockboxes
        .findFirst({ where: scope(m) })
        .pipe(Effect.orDie)
      if (!record) return yield* blocked("NO_LOCKBOX_CODE", "No code is stored for this listing.")
      const code = yield* open(yield* keyMaterial, m, record.sealedCode)
      yield* audit.record({
        organisationId: m.organisationId,
        actorUserId: actor.userId,
        entityType: "viewing",
        entityId: v.id,
        action: "viewing.lockbox_revealed",
        restricted: true,
      })
      return code
    }),
  )
