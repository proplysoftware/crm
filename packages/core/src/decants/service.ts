import { Effect, Schema } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import { Change, Create } from "@proply/contracts/decants"
import { and, Database, eq, tenancies } from "@proply/db"
import { Ids, References, now } from "../platform"
import { openCase, changeCase } from "./case"
import { executeEffects, lockTenancy, validateSources } from "./gates"
import { choices, fail, managerActions, senior, terminal } from "./rules"
import {
  atomic,
  byId,
  conflict,
  decide,
  denied,
  describeAction,
  persist,
  replay,
  writeFor,
} from "./store"

export const createCase = (actor: StaffActor, input: Create) =>
  atomic(
    Effect.gen(function* () {
      if (actor.role === "accounts" || actor.role === "valuer") return yield* denied()
      const write = writeFor(
        "staff:" + actor.userId,
        input.idempotencyKey,
        "createCase",
        Schema.encodeSync(Create)(input),
      )
      const prior = yield* replay(actor.organisationId, write)
      if (prior) {
        yield* byId(prior.id, false, actor)
        return prior
      }
      const tenancy = yield* lockTenancy(actor, input.intake.tenancyId)
      const id = yield* (yield* Ids).make("decant")
      const reference = yield* (yield* References).next(actor.organisationId, "DCT")
      const at = yield* now
      const item = yield* decide(() => openCase(tenancy, input.intake, id, reference, at))
      yield* validateSources(actor, item)
      return yield* persist(null, item, write, ["decant.case.created"])
    }),
  )
export const execute = (actor: StaffActor, input: Change) =>
  atomic(
    Effect.gen(function* () {
      const action = input.action
      const write = writeFor(
        "staff:" + actor.userId,
        input.idempotencyKey,
        action._tag,
        Schema.encodeSync(Change)(input),
        describeAction(action),
      )
      const prior = yield* replay(actor.organisationId, write)
      const before = yield* byId(input.id, true, actor)
      if (prior) return prior
      if (input.expectedVersion !== before.version) return yield* conflict()
      if (!choices(before, actor.role).includes(action._tag)) {
        if (managerActions.has(action._tag) && !senior(actor)) return yield* denied()
        return yield* fail(
          "INVALID_TRANSITION",
          terminal(before)
            ? "This case is archived."
            : "This action is unavailable at the current stage or requires management authority.",
        )
      }
      if (action._tag === "cancelCase" && action.disengagement && !senior(actor))
        return yield* denied()
      const db = yield* Database
      const [current] = yield* db
        .select({
          status: tenancies.status,
          archivedAt: tenancies.archivedAt,
          serviceLevel: tenancies.serviceLevel,
          landlordPartyId: tenancies.landlordPartyId,
          leadTenantId: tenancies.leadTenantId,
        })
        .from(tenancies)
        .where(
          and(
            eq(tenancies.id, before.tenancyId),
            eq(tenancies.propertyId, before.propertyId),
            eq(tenancies.branchId, before.branchId),
            eq(tenancies.organisationId, actor.organisationId),
          ),
        )
        .for("update")
        .pipe(Effect.orDie)
      if (!current) return yield* denied()
      if (
        !["ReturnedToProperty", "SurrenderAndNewTenancy", "CostReconciliation"].includes(
          before.status,
        ) &&
        !["cancelCase", "returnKeys"].includes(action._tag)
      ) {
        if (
          current.status !== "active" ||
          current.archivedAt ||
          current.serviceLevel !== before.tenancy.serviceLevel ||
          current.landlordPartyId !== before.tenancy.landlordPartyId ||
          current.leadTenantId !== before.tenancy.adultPartyIds[0]
        )
          return yield* fail(
            "EVIDENCE_REQUIRED",
            "The tenancy or management authority changed. Review before proceeding.",
          )
      }
      const at = yield* now
      const { item, topics, postings } = yield* decide(() => changeCase(before, action, at))
      yield* executeEffects(actor, item, action, postings, before)
      return yield* persist(before, item, write, topics)
    }),
  )
