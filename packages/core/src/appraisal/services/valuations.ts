import { Effect, Schema } from "effect"

import {
  type Address,
  AppointmentStatus,
  Conflict,
  type DeliveryChannel,
  type FeeType,
  type LeadSource,
  type LegKind,
  type LettingsTermsPatch,
  LostDetail,
  type LostReason,
  MaterialInfoPartA,
  type MoveReason,
  type NoShowReason,
  NotFound,
  type OwnerInput,
  type PropertyType,
  type SalesTermsPatch,
  type SlotInput,
  type StaffActor,
  type TaskKind,
  type Tenure,
  type ValuationListFilter,
  type ValuationType,
} from "@proply/contracts/appraisal"
import type { DomainEntity } from "@proply/contracts/events"
import {
  and,
  Database,
  desc,
  eq,
  inArray,
  instructions,
  listings,
  lt,
  or,
  parties,
  properties,
  propertyOwners,
  sql,
  valuationAppointments,
  valuationLegs,
  valuationOwners,
  valuations,
} from "@proply/db"

import { OutboundMessaging } from "../../integrations"
import { Audit } from "../../platform/audit"
import { Ids } from "../../platform/ids"
import { Outbox } from "../../platform/outbox"
import { requireBranchAccess } from "../../platform/policy"
import { References } from "../../platform/references"
import { decodeStored, encodeStored } from "../../platform/stored"
import { Tasks } from "../../platform/tasks"
import { now, toIso } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { LISTS, MONEY, STATUTORY, TASK_TIMING } from "../config"
import {
  addLondonDays,
  addMs,
  annualRentPence,
  checkAppointmentTransition,
  checkLegAction,
  checkNoShow,
  competitorLockInEndsOn,
  deriveOverallOutcome,
  grossYieldBps,
  legStatusAfterTermsUpdate,
  londonDayStart,
  noShowCountsTowardEscalation,
  noShowEscalationDue,
  reapproachDueOn,
} from "../domain"
import { preconditionFailed } from "../domain/failures"
import {
  activePackLink,
  autoSendPack,
  formatSlot,
  type QueuedMessage,
  queueOwnerMessages,
  refreshActivePack,
  revokeActivePack,
  sendQueuedMessages,
} from "./packs"
import {
  findDuplicateParty,
  findDuplicateProperty,
  formatPostcode,
  normaliseEmail,
  normalisePhone,
} from "./properties"
import {
  type AppointmentRow,
  appointmentStatusOf,
  CompetitorListingRecord,
  currentAppointment,
  decodeCompetitorListing,
  decodeLettingsTerms,
  decodeSalesTerms,
  decodeVisitData,
  defaultLettingsTerms,
  defaultSalesTerms,
  encodeLettingsTerms,
  encodeSalesTerms,
  type LegRow,
  legOfKind,
  legStatusOf,
  loadIntelligence,
  loadPropertyRow,
  loadValuation,
  loadValuationSummaries,
  loadVisitRow,
  lockValuationRow,
  type PropertyRow,
  requireValuationRow,
  type ValuationRow,
} from "./read-models"
import { loadInstructionModels } from "./instruction-state"

const LEG_FOLLOW_UP_KINDS = [
  "proposal_follow_up",
  "proposal_unopened",
  "proposal_hot",
  "owner_response",
  "stale_valuation",
  "deferred_follow_up",
  "reapproach",
] as const satisfies ReadonlyArray<TaskKind>

const OWNER_CHANNELS: ReadonlyArray<DeliveryChannel> = ["email", "sms"]

const LEG_KINDS_FOR: { readonly [T in ValuationType]: ReadonlyArray<LegKind> } = {
  sales: ["sales"],
  lettings: ["lettings"],
  sales_and_lettings: ["sales", "lettings"],
}

const invalid = (message: string, details: ReadonlyArray<string>) =>
  preconditionFailed("INVALID_TRANSITION", message, details)

const workdayStart = (date: string): Date => addMs(londonDayStart(date), TASK_TIMING.workdayStartMs)

interface ValuationContext {
  readonly actor: StaffActor
  readonly valuation: ValuationRow
  readonly legs: ReadonlyArray<LegRow>
  readonly appointment: AppointmentRow | undefined
  readonly appointmentStatus: AppointmentStatus | null
  readonly at: Date
}

interface ExtraEvent {
  readonly topic: string
  readonly entity: DomainEntity
  readonly entityId: string
}

interface Change<A> {
  readonly topic: string
  readonly action: string
  readonly detail?: string | null
  readonly messages?: ReadonlyArray<QueuedMessage>
  readonly valuation?: Partial<typeof valuations.$inferInsert>
  readonly events?: ReadonlyArray<ExtraEvent>
  readonly value: A
}

const loadLegs = Effect.fn("Valuations.loadLegs")(function* (valuationId: string) {
  const db = yield* Database
  return yield* db.query.valuationLegs.findMany({ where: { valuationId } }).pipe(Effect.orDie)
})

const loadAppointments = Effect.fn("Valuations.loadAppointments")(function* (valuationId: string) {
  const db = yield* Database
  return yield* db.query.valuationAppointments
    .findMany({ where: { valuationId } })
    .pipe(Effect.orDie)
})

const commitChange = <A, E, R>(
  actor: StaffActor,
  valuationId: string,
  expectedVersion: number | null,
  run: (context: ValuationContext) => Effect.Effect<Change<A>, E, R>,
) =>
  Effect.gen(function* () {
    const transaction = yield* Transaction
    const db = yield* Database
    const outbox = yield* Outbox
    const audit = yield* Audit
    const at = yield* now
    const { value, messages } = yield* transaction.run(
      Effect.gen(function* () {
        const valuation = yield* lockValuationRow(actor.organisationId, valuationId)
        yield* requireBranchAccess(actor, valuation.branchId)
        if (expectedVersion !== null && valuation.version !== expectedVersion) {
          return yield* new Conflict({
            code: "VALUATION_VERSION_CONFLICT",
            message: "This valuation was changed by someone else. Reload and try again.",
            existingId: valuation.id,
          })
        }
        const legs = yield* loadLegs(valuationId)
        const appointment = currentAppointment(yield* loadAppointments(valuationId))
        const change = yield* run({
          actor,
          valuation,
          legs,
          appointment,
          appointmentStatus:
            appointment === undefined ? null : yield* appointmentStatusOf(appointment),
          at,
        })

        const legsAfter = yield* loadLegs(valuationId)
        const latest = currentAppointment(yield* loadAppointments(valuationId))
        const status: AppointmentStatus =
          latest === undefined
            ? yield* decodeStored(AppointmentStatus, {
                table: "valuations",
                column: "appointment_status",
                rowId: valuation.id,
              })(valuation.appointmentStatus).pipe(Effect.orDie)
            : yield* appointmentStatusOf(latest)
        const legStates = yield* Effect.forEach(legsAfter, (leg) =>
          Effect.map(legStatusOf(leg), (legStatus) => ({
            kind: leg.kind === "lettings" ? ("lettings" as const) : ("sales" as const),
            legStatus,
          })),
        )
        yield* db
          .update(valuations)
          .set({
            ...change.valuation,
            appointmentStatus: status,
            overallOutcome: deriveOverallOutcome(status, legStates),
            version: valuation.version + 1,
          })
          .where(eq(valuations.id, valuation.id))
          .pipe(Effect.orDie)
        yield* outbox.enqueue({
          organisationId: actor.organisationId,
          branchId: valuation.branchId,
          topic: change.topic,
          entity: "valuation",
          entityId: valuation.id,
        })
        for (const event of change.events ?? []) {
          yield* outbox.enqueue({
            organisationId: actor.organisationId,
            branchId: valuation.branchId,
            topic: event.topic,
            entity: event.entity,
            entityId: event.entityId,
          })
        }
        yield* audit.record({
          organisationId: actor.organisationId,
          actorUserId: actor.userId,
          entityType: "valuation",
          entityId: valuation.id,
          action: change.action,
          detail: change.detail ?? null,
        })
        return { value: change.value, messages: change.messages ?? [] }
      }),
    )
    yield* sendQueuedMessages(messages)
    return value
  })

const changeValuation = <E, R>(
  actor: StaffActor,
  valuationId: string,
  expectedVersion: number | null,
  run: (context: ValuationContext) => Effect.Effect<Change<void>, E, R>,
) =>
  Effect.andThen(
    commitChange(actor, valuationId, expectedVersion, run),
    loadValuation(actor, valuationId),
  )

const requireAppointment = (context: ValuationContext) =>
  context.appointment === undefined || context.appointmentStatus === null
    ? invalid("This valuation has no appointment.", ["appointment"])
    : Effect.succeed({ row: context.appointment, status: context.appointmentStatus })

const requireLeg = (context: ValuationContext, kind: LegKind) => {
  const leg = legOfKind(context.legs, kind)
  return leg === undefined
    ? Effect.fail(new NotFound({ entity: "valuation_leg", id: `${context.valuation.id}:${kind}` }))
    : Effect.succeed(leg)
}

const checkLeg = (leg: LegRow, action: Parameters<typeof checkLegAction>[1]) =>
  Effect.flatMap(legStatusOf(leg), (status) => checkLegAction(status, action)).pipe(
    Effect.catchTag("Conflict", (error) =>
      Effect.fail(
        new Conflict({
          code: error.code,
          message: error.message,
          existingId: leg.convertedInstructionId ?? error.existingId,
        }),
      ),
    ),
  )

const requireStaff = Effect.fn("Valuations.requireStaff")(function* (
  organisationId: string,
  userIds: ReadonlyArray<string>,
) {
  const wanted = [...new Set(userIds)]
  if (wanted.length === 0) return
  const db = yield* Database
  const members = yield* db.query.staffMemberships
    .findMany({ where: { organisationId, userId: { in: wanted } } })
    .pipe(Effect.orDie)
  const found = new Set(members.map((member) => member.userId))
  const missing = wanted.find((id) => !found.has(id))
  if (missing !== undefined) return yield* new NotFound({ entity: "staff_member", id: missing })
})

const checkSlot = Effect.fn("Valuations.checkSlot")(function* (
  organisationId: string,
  slot: SlotInput,
) {
  if (new Date(slot.startAt).getTime() >= new Date(slot.endAt).getTime()) {
    return yield* invalid("The appointment must end after it starts.", ["slot.endAt"])
  }
  yield* requireStaff(organisationId, slot.valuerUserIds)
})

const assigneeOf = (context: ValuationContext, leg?: LegRow): string =>
  leg?.valuerUserId ?? context.appointment?.valuerUserIds[0] ?? context.valuation.createdByUserId

const createTask = (
  context: ValuationContext,
  task: {
    readonly kind: TaskKind
    readonly title: string
    readonly detail: string | null
    readonly dueAt: Date
    readonly urgent: boolean
    readonly assigneeUserId: string
    readonly legKind: LegKind | null
    readonly dedupeKey: string
  },
) =>
  Effect.gen(function* () {
    const tasks = yield* Tasks
    return yield* tasks.create({
      organisationId: context.valuation.organisationId,
      branchId: context.valuation.branchId,
      valuationId: context.valuation.id,
      instructionId: null,
      ...task,
    })
  })

const cancelLegFollowUps = (context: ValuationContext, kind: LegKind) =>
  Effect.gen(function* () {
    const tasks = yield* Tasks
    return yield* tasks.cancelFor({
      organisationId: context.valuation.organisationId,
      valuationId: context.valuation.id,
      legKind: kind,
      kinds: LEG_FOLLOW_UP_KINDS,
    })
  })

const recomputeYield = Effect.fn("Valuations.recomputeYield")(function* (valuationId: string) {
  const db = yield* Database
  const legs = yield* loadLegs(valuationId)
  const lettings = legOfKind(legs, "lettings")
  if (lettings === undefined) return
  const sales = legOfKind(legs, "sales")
  const rentTerms = yield* decodeLettingsTerms(lettings)
  const salePence =
    sales === undefined || sales.legStatus === "cancelled"
      ? null
      : (yield* decodeSalesTerms(sales)).recommendedAmountPence
  const annual =
    rentTerms.recommendedRentPence === null
      ? null
      : annualRentPence(rentTerms.recommendedRentPence, rentTerms.rentFrequency)
  const yieldBps = grossYieldBps(salePence, annual)
  if (
    lettings.estimatedAnnualRentPence === annual &&
    lettings.estimatedGrossYieldBps === yieldBps
  ) {
    return
  }
  yield* db
    .update(valuationLegs)
    .set({ estimatedAnnualRentPence: annual, estimatedGrossYieldBps: yieldBps })
    .where(eq(valuationLegs.id, lettings.id))
    .pipe(Effect.orDie)
})

const ownerMessage = (
  context: ValuationContext,
  message: { readonly template: string; readonly subject: string; readonly text: string },
) =>
  queueOwnerMessages({
    organisationId: context.valuation.organisationId,
    valuationId: context.valuation.id,
    channels: OWNER_CHANNELS,
    template: message.template,
    subject: message.subject,
    emailText: message.text,
    smsText: message.text,
    relatedEntity: "valuation",
    relatedId: context.valuation.id,
  })

const sendBookingNotice = Effect.fn("Valuations.sendBookingNotice")(function* (
  actor: StaffActor,
  valuationId: string,
) {
  const packSent = yield* autoSendPack(actor.organisationId, valuationId)
  if (packSent) return
  const db = yield* Database
  const valuation = yield* requireValuationRow(actor, valuationId)
  const property = yield* loadPropertyRow(actor.organisationId, valuation.propertyId)
  const appointment = currentAppointment(yield* loadAppointments(valuationId))
  if (appointment === undefined || appointment.status !== "booked") return
  const link = yield* activePackLink(valuationId)
  const brand = yield* db.query.brands
    .findFirst({ where: { id: valuation.brandId } })
    .pipe(Effect.orDie)
  const text = [
    `Your valuation at ${property.line1} is booked for ${formatSlot(appointment.startAt)}.`,
    ...(link === null ? [] : [`See what to expect: ${link}`]),
    brand?.name ?? "",
  ].join("\n\n")
  const queued = yield* queueOwnerMessages({
    organisationId: actor.organisationId,
    valuationId,
    channels: OWNER_CHANNELS,
    template: "valuation_confirmation",
    subject: "Your valuation is booked",
    emailText: text,
    smsText: text,
    relatedEntity: "valuation",
    relatedId: valuationId,
  })
  yield* sendQueuedMessages(queued)
})

export interface ValuationBookInput {
  readonly branchId: string
  readonly brandId: string
  readonly propertyId: string | null
  readonly newProperty: {
    readonly address: Address
    readonly propertyType: PropertyType | null
    readonly bedrooms: number | null
    readonly tenure: Tenure
  } | null
  readonly owners: ReadonlyArray<OwnerInput>
  readonly valuationType: ValuationType
  readonly provisional: boolean
  readonly slot: SlotInput
  readonly lettingsValuerUserId: string | null
  readonly leadSource: LeadSource
  readonly moveReason: MoveReason | null
  readonly desiredMoveTimeframe: string | null
  readonly acknowledgeDuplicates: boolean
}

export const valuationBook = Effect.fn("Valuations.book")(function* (
  actor: StaffActor,
  input: ValuationBookInput,
) {
  yield* requireBranchAccess(actor, input.branchId)
  const db = yield* Database
  const ids = yield* Ids
  const references = yield* References
  const outbox = yield* Outbox
  const audit = yield* Audit
  const transaction = yield* Transaction
  const organisationId = actor.organisationId

  const [branch, brand] = yield* Effect.all([
    db.query.branches.findFirst({ where: { id: input.branchId, organisationId } }),
    db.query.brands.findFirst({ where: { id: input.brandId, organisationId } }),
  ]).pipe(Effect.orDie)
  if (branch === undefined) return yield* new NotFound({ entity: "branch", id: input.branchId })
  if (brand === undefined) return yield* new NotFound({ entity: "brand", id: input.brandId })
  yield* checkSlot(organisationId, input.slot)
  if (input.lettingsValuerUserId !== null) {
    yield* requireStaff(organisationId, [input.lettingsValuerUserId])
  }

  if ((input.propertyId === null) === (input.newProperty === null)) {
    return yield* invalid("Choose an existing property or enter a new one.", ["propertyId"])
  }
  let existingProperty: PropertyRow | undefined
  if (input.propertyId !== null) {
    existingProperty = yield* loadPropertyRow(organisationId, input.propertyId)
    if (existingProperty.archivedAt !== null) {
      return yield* preconditionFailed("PROPERTY_ARCHIVED", "This property is archived.")
    }
  }

  if (!input.acknowledgeDuplicates) {
    if (input.newProperty !== null) {
      const duplicate = yield* findDuplicateProperty(organisationId, input.newProperty.address)
      if (duplicate !== undefined) {
        return yield* new Conflict({
          code: "DUPLICATE_PROPERTY",
          message: "A property with this address already exists.",
          existingId: duplicate.id,
        })
      }
    }
    for (const owner of input.owners) {
      if (owner.existingPartyId !== null) continue
      const duplicate = yield* findDuplicateParty(organisationId, owner)
      if (duplicate !== undefined) {
        return yield* new Conflict({
          code: "DUPLICATE_PARTY",
          message: `${duplicate.displayName} already has the same email or phone number.`,
          existingId: duplicate.id,
        })
      }
    }
  }

  const linkedPartyIds = input.owners.flatMap((owner) =>
    owner.existingPartyId === null ? [] : [owner.existingPartyId],
  )
  if (linkedPartyIds.length > 0) {
    const found = yield* db.query.parties
      .findMany({ where: { organisationId, id: { in: linkedPartyIds } } })
      .pipe(Effect.orDie)
    const foundIds = new Set(found.map((party) => party.id))
    const missing = linkedPartyIds.find((id) => !foundIds.has(id))
    if (missing !== undefined) return yield* new NotFound({ entity: "party", id: missing })
  }
  const inheritedOwners =
    input.owners.length === 0 && existingProperty !== undefined
      ? yield* db.query.propertyOwners
          .findMany({ where: { propertyId: existingProperty.id } })
          .pipe(Effect.orDie)
      : []
  if (input.owners.length === 0 && inheritedOwners.length === 0) {
    return yield* invalid("Add at least one owner.", ["owners"])
  }

  const at = yield* now
  const valuationId = yield* transaction.run(
    Effect.gen(function* () {
      const propertyId = existingProperty?.id ?? (yield* ids.make("property"))
      if (input.newProperty !== null) {
        const { address } = input.newProperty
        yield* db
          .insert(properties)
          .values({
            id: propertyId,
            organisationId,
            branchId: input.branchId,
            line1: address.line1.trim(),
            line2: address.line2,
            town: address.town.trim(),
            county: address.county,
            postcode: formatPostcode(address.postcode),
            uprn: address.uprn,
            propertyType: input.newProperty.propertyType,
            bedrooms: input.newProperty.bedrooms,
            tenure: input.newProperty.tenure,
          })
          .pipe(Effect.orDie)
        yield* outbox.enqueue({
          organisationId,
          branchId: input.branchId,
          topic: "property.created",
          entity: "property",
          entityId: propertyId,
        })
      }

      const owners = yield* Effect.forEach(input.owners, (owner) =>
        Effect.gen(function* () {
          if (owner.existingPartyId !== null) {
            return {
              partyId: owner.existingPartyId,
              sharePercent: owner.sharePercent,
              role: owner.role,
            }
          }
          const partyId = yield* ids.make("party")
          yield* db
            .insert(parties)
            .values({
              id: partyId,
              organisationId,
              kind: owner.kind,
              displayName: owner.displayName.trim(),
              email: normaliseEmail(owner.email),
              phone: normalisePhone(owner.phone),
              marketingConsent: owner.marketingConsent,
            })
            .pipe(Effect.orDie)
          return { partyId, sharePercent: owner.sharePercent, role: owner.role }
        }),
      )
      const ownerLinks =
        owners.length > 0
          ? owners
          : inheritedOwners.map((link) => ({
              partyId: link.partyId,
              sharePercent: link.sharePercent,
              role: link.role,
            }))
      if (owners.length > 0) {
        yield* db
          .insert(propertyOwners)
          .values(owners.map((owner) => ({ propertyId, ...owner })))
          .onConflictDoNothing()
          .pipe(Effect.orDie)
      }

      const id = yield* ids.make("valuation")
      const reference = yield* references.next(organisationId, "VAL")
      const appointmentStatus: AppointmentStatus = input.provisional ? "provisional" : "booked"
      yield* db
        .insert(valuations)
        .values({
          id,
          organisationId,
          reference,
          branchId: input.branchId,
          brandId: input.brandId,
          propertyId,
          valuationType: input.valuationType,
          appointmentStatus,
          overallOutcome: "open",
          leadSource: input.leadSource,
          moveReason: input.moveReason,
          desiredMoveTimeframe: input.desiredMoveTimeframe,
          createdByUserId: actor.userId,
        })
        .pipe(Effect.orDie)
      yield* db
        .insert(valuationOwners)
        .values(
          [...new Set(ownerLinks.map((owner) => owner.partyId))].map((partyId) => ({
            valuationId: id,
            partyId,
          })),
        )
        .pipe(Effect.orDie)

      const primaryValuer = input.slot.valuerUserIds[0] ?? null
      const legs = yield* Effect.forEach(LEG_KINDS_FOR[input.valuationType], (kind) =>
        Effect.gen(function* () {
          const legId = yield* ids.make("leg")
          return {
            id: legId,
            valuationId: id,
            kind,
            valuerUserId:
              kind === "lettings" ? (input.lettingsValuerUserId ?? primaryValuer) : primaryValuer,
            legStatus: "pending",
            terms:
              kind === "sales"
                ? yield* encodeSalesTerms(legId, defaultSalesTerms())
                : yield* encodeLettingsTerms(legId, defaultLettingsTerms()),
          }
        }),
      )
      yield* db.insert(valuationLegs).values(legs).pipe(Effect.orDie)
      yield* db
        .insert(valuationAppointments)
        .values({
          id: yield* ids.make("appointment"),
          valuationId: id,
          startAt: new Date(input.slot.startAt),
          endAt: new Date(input.slot.endAt),
          valuerUserIds: [...input.slot.valuerUserIds],
          status: appointmentStatus,
          recordedByUserId: actor.userId,
        })
        .pipe(Effect.orDie)

      yield* outbox.enqueue({
        organisationId,
        branchId: input.branchId,
        topic: "valuation.booked",
        entity: "valuation",
        entityId: id,
      })
      yield* audit.record({
        organisationId,
        actorUserId: actor.userId,
        entityType: "valuation",
        entityId: id,
        action: "valuation.booked",
        detail: `${reference} ${appointmentStatus} at ${toIso(at)}`,
      })
      return id
    }),
  )

  if (!input.provisional) yield* sendBookingNotice(actor, valuationId)
  return yield* loadValuation(actor, valuationId)
})

export const valuationGet = (actor: StaffActor, valuationId: string) =>
  loadValuation(actor, valuationId)

const CursorText = Schema.String.check(Schema.isPattern(/^\d+\.[A-Za-z0-9_]+$/))

const encodeCursor = (createdAt: Date, id: string): string => `${createdAt.getTime()}.${id}`

const decodeCursor = (cursor: string) =>
  Effect.gen(function* () {
    const text = yield* Schema.decodeUnknownEffect(CursorText)(cursor).pipe(
      Effect.mapError(() => new NotFound({ entity: "cursor", id: cursor })),
    )
    const separator = text.indexOf(".")
    return { at: new Date(Number(text.slice(0, separator))), id: text.slice(separator + 1) }
  })

export const valuationList = Effect.fn("Valuations.list")(function* (
  actor: StaffActor,
  filter: ValuationListFilter,
) {
  if (filter.branchId !== undefined) yield* requireBranchAccess(actor, filter.branchId)
  const branchIds = filter.branchId === undefined ? [...actor.branchIds] : [filter.branchId]
  if (branchIds.length === 0) return { items: [], nextCursor: null }
  const db = yield* Database
  const pageSize = filter.maxResults ?? LISTS.defaultPageSize
  const createdMs = sql`date_trunc('milliseconds', ${valuations.createdAt})`
  const conditions = [
    eq(valuations.organisationId, actor.organisationId),
    inArray(valuations.branchId, branchIds),
  ]
  if (filter.valuationType !== undefined) {
    conditions.push(eq(valuations.valuationType, filter.valuationType))
  }
  if (filter.appointmentStatus !== undefined) {
    conditions.push(eq(valuations.appointmentStatus, filter.appointmentStatus))
  }
  if (filter.overallOutcome !== undefined) {
    conditions.push(eq(valuations.overallOutcome, filter.overallOutcome))
  }
  if (filter.valuerUserId !== undefined) {
    conditions.push(sql`(
      EXISTS (SELECT 1 FROM valuation_appointments va
        WHERE va.valuation_id = ${valuations.id} AND ${filter.valuerUserId} = ANY(va.valuer_user_ids))
      OR EXISTS (SELECT 1 FROM valuation_legs vl
        WHERE vl.valuation_id = ${valuations.id} AND vl.valuer_user_id = ${filter.valuerUserId})
    )`)
  }
  const search = filter.search?.trim() ?? ""
  if (search.length > 0) {
    const pattern = `%${search.replace(/[\\%_]/g, (match) => `\\${match}`)}%`
    const compact = `%${search.replace(/\s+/g, "").toUpperCase()}%`
    conditions.push(sql`(
      ${valuations.reference} ILIKE ${pattern}
      OR EXISTS (SELECT 1 FROM properties p WHERE p.id = ${valuations.propertyId}
        AND (p.line1 ILIKE ${pattern} OR p.line2 ILIKE ${pattern} OR p.town ILIKE ${pattern}
          OR upper(replace(p.postcode, ' ', '')) LIKE ${compact}))
      OR EXISTS (SELECT 1 FROM valuation_owners vo JOIN parties pt ON pt.id = vo.party_id
        WHERE vo.valuation_id = ${valuations.id}
          AND (pt.display_name ILIKE ${pattern} OR pt.email ILIKE ${pattern}))
    )`)
  }
  if (filter.from !== undefined || filter.to !== undefined) {
    const from = filter.from === undefined ? null : londonDayStart(filter.from)
    const to = filter.to === undefined ? null : londonDayStart(addLondonDays(filter.to, 1))
    conditions.push(sql`EXISTS (SELECT 1 FROM valuation_appointments va
      WHERE va.valuation_id = ${valuations.id}
        AND (${from}::timestamptz IS NULL OR va.start_at >= ${from})
        AND (${to}::timestamptz IS NULL OR va.start_at < ${to}))`)
  }
  if (filter.cursor !== undefined) {
    const cursor = yield* decodeCursor(filter.cursor)
    const cursorCondition = or(
      sql`${createdMs} < ${cursor.at}`,
      and(sql`${createdMs} = ${cursor.at}`, lt(valuations.id, cursor.id)),
    )
    if (cursorCondition !== undefined) conditions.push(cursorCondition)
  }
  const rows = yield* db
    .select()
    .from(valuations)
    .where(and(...conditions))
    .orderBy(desc(createdMs), desc(valuations.id))
    .limit(pageSize + 1)
    .pipe(Effect.orDie)
  const page = rows.slice(0, pageSize)
  const last = page.at(-1)
  const items = yield* loadValuationSummaries(actor.organisationId, page)
  return {
    items,
    nextCursor:
      rows.length > pageSize && last !== undefined ? encodeCursor(last.createdAt, last.id) : null,
  }
})

export const valuationConfirm = (actor: StaffActor, valuationId: string, expectedVersion: number) =>
  Effect.gen(function* () {
    yield* commitChange(actor, valuationId, expectedVersion, (context) =>
      Effect.gen(function* () {
        const db = yield* Database
        const appointment = yield* requireAppointment(context)
        if (appointment.status !== "provisional") {
          return yield* invalid("Only a provisional appointment can be confirmed.", [
            appointment.status,
          ])
        }
        yield* checkAppointmentTransition(appointment.status, "booked")
        if (appointment.row.valuerUserIds.length === 0) {
          return yield* invalid("Assign a valuer before confirming.", ["valuerUserIds"])
        }
        yield* db
          .update(valuationAppointments)
          .set({ status: "booked" })
          .where(eq(valuationAppointments.id, appointment.row.id))
          .pipe(Effect.orDie)
        return { topic: "valuation.confirmed", action: "valuation.confirmed", value: undefined }
      }),
    )
    yield* sendBookingNotice(actor, valuationId)
    return yield* loadValuation(actor, valuationId)
  })

export const valuationReschedule = (
  actor: StaffActor,
  valuationId: string,
  expectedVersion: number,
  slot: SlotInput,
) =>
  changeValuation(actor, valuationId, expectedVersion, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const appointment = yield* requireAppointment(context)
      if (appointment.status !== "provisional") {
        yield* checkAppointmentTransition(appointment.status, "booked")
      }
      yield* checkSlot(context.valuation.organisationId, slot)
      yield* db
        .update(valuationAppointments)
        .set({
          startAt: new Date(slot.startAt),
          endAt: new Date(slot.endAt),
          valuerUserIds: [...slot.valuerUserIds],
          recordedByUserId: context.actor.userId,
        })
        .where(eq(valuationAppointments.id, appointment.row.id))
        .pipe(Effect.orDie)
      const refreshed =
        appointment.status === "booked"
          ? yield* refreshActivePack({
              organisationId: context.valuation.organisationId,
              valuationId,
              actorUserId: context.actor.userId,
              at: context.at,
            })
          : []
      const notice =
        appointment.status === "booked" && refreshed.length === 0
          ? yield* ownerMessage(context, {
              template: "valuation_rescheduled",
              subject: "Your valuation has a new time",
              text: `Your valuation is now on ${formatSlot(new Date(slot.startAt))}.`,
            })
          : []
      return {
        topic: "valuation.rescheduled",
        action: "valuation.rescheduled",
        detail: `${slot.startAt} to ${slot.endAt}`,
        messages: [...refreshed, ...notice],
        value: undefined,
      }
    }),
  )

export const valuationCancel = (
  actor: StaffActor,
  input: {
    readonly valuationId: string
    readonly expectedVersion: number
    readonly reason: string
    readonly ownerCancelledLate: boolean
  },
) =>
  changeValuation(actor, input.valuationId, input.expectedVersion, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const appointment = yield* requireAppointment(context)
      yield* checkAppointmentTransition(appointment.status, "cancelled")
      yield* db
        .update(valuationAppointments)
        .set({
          status: "cancelled",
          cancellationReason: input.reason,
          recordedByUserId: context.actor.userId,
        })
        .where(eq(valuationAppointments.id, appointment.row.id))
        .pipe(Effect.orDie)
      yield* revokeActivePack({
        organisationId: context.valuation.organisationId,
        valuationId: context.valuation.id,
        branchId: context.valuation.branchId,
        reason: "The appointment was cancelled.",
        actorUserId: context.actor.userId,
      })
      if (input.ownerCancelledLate) {
        yield* createTask(context, {
          kind: "rebook",
          title: "Offer the owner a new time",
          detail: input.reason,
          dueAt: context.at,
          urgent: false,
          assigneeUserId: assigneeOf(context),
          legKind: null,
          dedupeKey: `rebook:${appointment.row.id}:late-cancel`,
        })
      }
      return {
        topic: "valuation.cancelled",
        action: "valuation.cancelled",
        detail: input.reason,
        value: undefined,
      }
    }),
  )

export const valuationCheckIn = (actor: StaffActor, valuationId: string) =>
  changeValuation(actor, valuationId, null, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const appointment = yield* requireAppointment(context)
      if (appointment.status !== "booked") {
        return yield* invalid("Only a booked appointment can be checked in.", [appointment.status])
      }
      if (appointment.row.arrivedAt === null) {
        yield* db
          .update(valuationAppointments)
          .set({ arrivedAt: context.at, recordedByUserId: context.actor.userId })
          .where(eq(valuationAppointments.id, appointment.row.id))
          .pipe(Effect.orDie)
      }
      return { topic: "valuation.checked_in", action: "valuation.checked_in", value: undefined }
    }),
  )

export const valuationCheckOut = (actor: StaffActor, valuationId: string) =>
  changeValuation(actor, valuationId, null, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const appointment = yield* requireAppointment(context)
      if (appointment.row.arrivedAt === null) {
        return yield* invalid("Check in before checking out.", ["arrivedAt"])
      }
      if (appointment.row.departedAt === null) {
        yield* db
          .update(valuationAppointments)
          .set({ departedAt: context.at })
          .where(eq(valuationAppointments.id, appointment.row.id))
          .pipe(Effect.orDie)
      }
      return { topic: "valuation.checked_out", action: "valuation.checked_out", value: undefined }
    }),
  )

export const valuationRecordNoShow = (
  actor: StaffActor,
  valuationId: string,
  expectedVersion: number,
  reason: NoShowReason,
) =>
  changeValuation(actor, valuationId, expectedVersion, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const messaging = yield* OutboundMessaging
      const appointment = yield* requireAppointment(context)
      yield* checkAppointmentTransition(appointment.status, "not_attended")
      yield* checkNoShow(appointment.row.startAt, context.at)
      yield* db
        .update(valuationAppointments)
        .set({
          status: "not_attended",
          noShowReason: reason,
          recordedByUserId: context.actor.userId,
        })
        .where(eq(valuationAppointments.id, appointment.row.id))
        .pipe(Effect.orDie)
      const noShowCount =
        context.valuation.noShowCount + (noShowCountsTowardEscalation(reason) ? 1 : 0)
      const canMessage = messaging.isEmailEnabled || messaging.isSmsEnabled
      yield* createTask(context, {
        kind: "rebook",
        title: canMessage ? "Rebook the valuation" : "Call the owner to rebook",
        detail: reason,
        dueAt: context.at,
        urgent: false,
        assigneeUserId: assigneeOf(context),
        legKind: null,
        dedupeKey: `rebook:${appointment.row.id}`,
      })
      if (
        noShowEscalationDue({
          noShowCount,
          lastNoShowAt: context.at,
          hasFutureAppointment: false,
          now: context.at,
        })
      ) {
        yield* createTask(context, {
          kind: "stale_valuation",
          title: "Defer the valuation or mark it lost",
          detail: `The owner has missed ${noShowCount} appointments.`,
          dueAt: context.at,
          urgent: true,
          assigneeUserId: assigneeOf(context),
          legKind: null,
          dedupeKey: `no-show-escalation:${context.valuation.id}:${noShowCount}`,
        })
      }
      const link = yield* activePackLink(context.valuation.id)
      const choose = link === null ? "" : ` Choose a new time here: ${link}`
      const messages = yield* ownerMessage(
        context,
        reason === "wrong_address_or_time"
          ? {
              template: "valuation_apology",
              subject: "Sorry about your valuation today",
              text: `We are sorry we could not make your valuation today. We will be in touch to rebook.${choose}`,
            }
          : {
              template: "valuation_missed",
              subject: "Sorry we missed you",
              text: `Sorry we missed you today.${choose}`,
            },
      )
      return {
        topic: "valuation.not_attended",
        action: "valuation.not_attended",
        detail: reason,
        valuation: { noShowCount },
        messages,
        value: undefined,
      }
    }),
  )

export const valuationRebook = (
  actor: StaffActor,
  valuationId: string,
  expectedVersion: number,
  slot: SlotInput,
) =>
  Effect.gen(function* () {
    yield* commitChange(actor, valuationId, expectedVersion, (context) =>
      Effect.gen(function* () {
        const db = yield* Database
        const ids = yield* Ids
        const tasks = yield* Tasks
        const appointment = yield* requireAppointment(context)
        if (appointment.status !== "not_attended" && appointment.status !== "cancelled") {
          return yield* invalid("Only a missed or cancelled appointment can be rebooked.", [
            appointment.status,
          ])
        }
        yield* checkAppointmentTransition(appointment.status, "booked")
        yield* checkSlot(context.valuation.organisationId, slot)
        yield* db
          .insert(valuationAppointments)
          .values({
            id: yield* ids.make("appointment"),
            valuationId,
            startAt: new Date(slot.startAt),
            endAt: new Date(slot.endAt),
            valuerUserIds: [...slot.valuerUserIds],
            status: "booked",
            recordedByUserId: context.actor.userId,
          })
          .pipe(Effect.orDie)
        yield* tasks.cancelFor({
          organisationId: context.valuation.organisationId,
          valuationId,
          kinds: ["rebook"],
        })
        const messages = yield* refreshActivePack({
          organisationId: context.valuation.organisationId,
          valuationId,
          actorUserId: context.actor.userId,
          at: context.at,
        })
        return {
          topic: "valuation.rebooked",
          action: "valuation.rebooked",
          detail: `${slot.startAt} to ${slot.endAt}`,
          messages,
          value: messages.length > 0,
        }
      }),
    ).pipe(
      Effect.tap((notified) => (notified ? Effect.void : sendBookingNotice(actor, valuationId))),
    )
    return yield* loadValuation(actor, valuationId)
  })

export const valuationComplete = (
  actor: StaffActor,
  valuationId: string,
  expectedVersion: number,
) =>
  changeValuation(actor, valuationId, expectedVersion, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const appointment = yield* requireAppointment(context)
      yield* checkAppointmentTransition(appointment.status, "completed")
      yield* db
        .update(valuationAppointments)
        .set({ status: "completed", recordedByUserId: context.actor.userId })
        .where(eq(valuationAppointments.id, appointment.row.id))
        .pipe(Effect.orDie)
      return { topic: "valuation.completed", action: "valuation.completed", value: undefined }
    }),
  )

export const valuationAddLeg = (
  actor: StaffActor,
  input: {
    readonly valuationId: string
    readonly expectedVersion: number
    readonly leg: LegKind
    readonly valuerUserId: string | null
  },
) =>
  changeValuation(actor, input.valuationId, input.expectedVersion, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const ids = yield* Ids
      if (context.appointmentStatus === "cancelled") {
        return yield* invalid("This valuation is cancelled.", ["appointmentStatus"])
      }
      const existing = legOfKind(context.legs, input.leg)
      if (existing !== undefined) {
        return yield* new Conflict({
          code: "LEG_ALREADY_EXISTS",
          message: `This valuation already has a ${input.leg} leg.`,
          existingId: existing.id,
        })
      }
      if (input.valuerUserId !== null) {
        yield* requireStaff(context.valuation.organisationId, [input.valuerUserId])
      }
      const legId = yield* ids.make("leg")
      const otherValuer =
        context.legs.find((leg) => leg.valuerUserId !== null)?.valuerUserId ?? null
      yield* db
        .insert(valuationLegs)
        .values({
          id: legId,
          valuationId: input.valuationId,
          kind: input.leg,
          valuerUserId: input.valuerUserId ?? otherValuer,
          legStatus: "pending",
          terms:
            input.leg === "sales"
              ? yield* encodeSalesTerms(legId, defaultSalesTerms())
              : yield* encodeLettingsTerms(legId, defaultLettingsTerms()),
        })
        .pipe(Effect.orDie)
      yield* recomputeYield(input.valuationId)
      return {
        topic: "valuation.leg_added",
        action: "valuation.leg_added",
        detail: input.leg,
        valuation: { valuationType: "sales_and_lettings" },
        value: undefined,
      }
    }),
  )

export const valuationCancelLeg = (
  actor: StaffActor,
  input: {
    readonly valuationId: string
    readonly expectedVersion: number
    readonly leg: LegKind
    readonly reason: string
  },
) =>
  changeValuation(actor, input.valuationId, input.expectedVersion, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const leg = yield* requireLeg(context, input.leg)
      yield* checkLeg(leg, "cancel")
      const otherLive = context.legs.some(
        (other) => other.id !== leg.id && other.legStatus !== "cancelled",
      )
      if (!otherLive) {
        return yield* invalid("Cancel the valuation instead of its only leg.", ["leg"])
      }
      yield* db
        .update(valuationLegs)
        .set({ legStatus: "cancelled", cancellationReason: input.reason })
        .where(eq(valuationLegs.id, leg.id))
        .pipe(Effect.orDie)
      yield* cancelLegFollowUps(context, input.leg)
      yield* recomputeYield(input.valuationId)
      return {
        topic: "valuation.leg_cancelled",
        action: "valuation.leg_cancelled",
        detail: `${input.leg}: ${input.reason}`,
        value: undefined,
      }
    }),
  )

const feeProblems = (
  path: string,
  type: FeeType | null,
  value: number | null,
  maxPercent: number,
): Array<string> => {
  if (value === null) return []
  if (value < 0) return [path]
  if (type === "percentage" && value > maxPercent) return [path]
  return []
}

const rangeProblems = (path: string, low: number | null, high: number | null): Array<string> =>
  low !== null && high !== null && low > high ? [path] : []

const nonNegative = (path: string, value: number | null): Array<string> =>
  value !== null && value < 0 ? [path] : []

interface LegUpdate {
  readonly valuationId: string
  readonly expectedVersion: number
  readonly introMessage?: string | null
  readonly noComparablesReason?: string | null
  readonly valuerUserId?: string | null
}

const legCommonFields = (input: LegUpdate) => ({
  ...(input.introMessage === undefined ? {} : { introMessage: input.introMessage }),
  ...(input.noComparablesReason === undefined
    ? {}
    : { noComparablesReason: input.noComparablesReason }),
  ...(input.valuerUserId === undefined ? {} : { valuerUserId: input.valuerUserId }),
})

export const valuationUpdateSalesLeg = (
  actor: StaffActor,
  input: LegUpdate & { readonly terms: SalesTermsPatch },
) =>
  changeValuation(actor, input.valuationId, input.expectedVersion, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const leg = yield* requireLeg(context, "sales")
      yield* checkLeg(leg, "update_terms")
      if (input.valuerUserId !== undefined && input.valuerUserId !== null) {
        yield* requireStaff(context.valuation.organisationId, [input.valuerUserId])
      }
      const terms = { ...(yield* decodeSalesTerms(leg)), ...input.terms }
      const problems = [
        ...feeProblems("terms.feeValue", terms.feeType, terms.feeValue, MONEY.percentPerWhole),
        ...rangeProblems("terms.lowAmountPence", terms.lowAmountPence, terms.highAmountPence),
        ...nonNegative("terms.contractLengthWeeks", terms.contractLengthWeeks),
        ...nonNegative("terms.noticePeriodDays", terms.noticePeriodDays),
      ]
      if (problems.length > 0) return yield* invalid("Check the highlighted terms.", problems)
      const status = legStatusAfterTermsUpdate(
        yield* legStatusOf(leg),
        terms.recommendedAmountPence !== null,
      )
      yield* db
        .update(valuationLegs)
        .set({
          terms: yield* encodeSalesTerms(leg.id, terms),
          legStatus: status,
          ...legCommonFields(input),
        })
        .where(eq(valuationLegs.id, leg.id))
        .pipe(Effect.orDie)
      yield* recomputeYield(input.valuationId)
      return {
        topic: "valuation.leg_updated",
        action: "valuation.sales_leg_updated",
        value: undefined,
      }
    }),
  )

export const valuationUpdateLettingsLeg = (
  actor: StaffActor,
  input: LegUpdate & { readonly terms: LettingsTermsPatch },
) =>
  changeValuation(actor, input.valuationId, input.expectedVersion, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const leg = yield* requireLeg(context, "lettings")
      yield* checkLeg(leg, "update_terms")
      if (input.valuerUserId !== undefined && input.valuerUserId !== null) {
        yield* requireStaff(context.valuation.organisationId, [input.valuerUserId])
      }
      const terms = { ...(yield* decodeLettingsTerms(leg)), ...input.terms }
      const problems = [
        ...feeProblems(
          "terms.managementFeeValue",
          terms.managementFeeType,
          terms.managementFeeValue,
          STATUTORY.managementFeeMaxPercent,
        ),
        ...rangeProblems("terms.lowRentPence", terms.lowRentPence, terms.highRentPence),
      ]
      if (problems.length > 0) return yield* invalid("Check the highlighted terms.", problems)
      const status = legStatusAfterTermsUpdate(
        yield* legStatusOf(leg),
        terms.recommendedRentPence !== null,
      )
      yield* db
        .update(valuationLegs)
        .set({
          terms: yield* encodeLettingsTerms(leg.id, terms),
          legStatus: status,
          ...legCommonFields(input),
        })
        .where(eq(valuationLegs.id, leg.id))
        .pipe(Effect.orDie)
      yield* recomputeYield(input.valuationId)
      return {
        topic: "valuation.leg_updated",
        action: "valuation.lettings_leg_updated",
        value: undefined,
      }
    }),
  )

export const valuationDeferLeg = (
  actor: StaffActor,
  input: {
    readonly valuationId: string
    readonly expectedVersion: number
    readonly leg: LegKind
    readonly followUpOn: string
    readonly reason: string
  },
) =>
  changeValuation(actor, input.valuationId, input.expectedVersion, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const leg = yield* requireLeg(context, input.leg)
      yield* checkLeg(leg, "defer")
      yield* db
        .update(valuationLegs)
        .set({
          legStatus: "deferred",
          deferredUntil: input.followUpOn,
          deferralReason: input.reason,
        })
        .where(eq(valuationLegs.id, leg.id))
        .pipe(Effect.orDie)
      yield* cancelLegFollowUps(context, input.leg)
      yield* createTask(context, {
        kind: "deferred_follow_up",
        title: `Follow up the deferred ${input.leg} valuation`,
        detail: input.reason,
        dueAt: workdayStart(input.followUpOn),
        urgent: false,
        assigneeUserId: assigneeOf(context, leg),
        legKind: input.leg,
        dedupeKey: `deferred:${leg.id}:${input.followUpOn}`,
      })
      return {
        topic: `valuation.${input.leg}.deferred`,
        action: "valuation.leg_deferred",
        detail: `${input.leg} until ${input.followUpOn}`,
        value: undefined,
      }
    }),
  )

export interface MarkLegLostInput {
  readonly valuationId: string
  readonly expectedVersion: number
  readonly leg: LegKind
  readonly lostReason: LostReason
  readonly competitorAgency: string | null
  readonly competitorFigurePence: number | null
  readonly competitorFeeType: FeeType | null
  readonly competitorFeeValue: number | null
  readonly competitorContractLengthWeeks: number | null
  readonly note: string | null
}

export const valuationMarkLegLost = (actor: StaffActor, input: MarkLegLostInput) =>
  changeValuation(actor, input.valuationId, input.expectedVersion, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const leg = yield* requireLeg(context, input.leg)
      yield* checkLeg(leg, "mark_lost")
      const lockInEndsOn = competitorLockInEndsOn(context.at, input.competitorContractLengthWeeks)
      const lostDetail = yield* encodeStored(LostDetail, {
        table: "valuation_legs",
        column: "lost_detail",
        rowId: leg.id,
      })(
        yield* decodeStored(LostDetail, {
          table: "valuation_legs",
          column: "lost_detail",
          rowId: leg.id,
        })({
          lostReason: input.lostReason,
          competitorAgency: input.competitorAgency,
          competitorFigurePence: input.competitorFigurePence,
          competitorFeeType: input.competitorFeeType,
          competitorFeeValue: input.competitorFeeValue,
          competitorContractLengthWeeks: input.competitorContractLengthWeeks,
          competitorLockInEndsOn: lockInEndsOn,
          lostAt: toIso(context.at),
          note: input.note,
        }).pipe(Effect.orDie),
      ).pipe(Effect.orDie)
      yield* db
        .update(valuationLegs)
        .set({ legStatus: "lost", lostDetail })
        .where(eq(valuationLegs.id, leg.id))
        .pipe(Effect.orDie)
      yield* cancelLegFollowUps(context, input.leg)
      const dueAt =
        lockInEndsOn === null
          ? addMs(context.at, TASK_TIMING.reapproachWithoutLockInMs)
          : workdayStart(reapproachDueOn(lockInEndsOn))
      yield* createTask(context, {
        kind: "reapproach",
        title:
          lockInEndsOn === null
            ? `Re-approach the owner about ${input.leg}`
            : `Competitor contract ends on ${lockInEndsOn}`,
        detail: input.competitorAgency,
        dueAt: dueAt.getTime() < context.at.getTime() ? context.at : dueAt,
        urgent: false,
        assigneeUserId: assigneeOf(context, leg),
        legKind: input.leg,
        dedupeKey: `reapproach:${leg.id}:${context.at.getTime()}`,
      })
      return {
        topic: `valuation.${input.leg}.lost`,
        action: "valuation.leg_lost",
        detail: `${input.leg}: ${input.lostReason}`,
        value: undefined,
      }
    }),
  )

export interface CompetitorListingInput {
  readonly valuationId: string
  readonly leg: LegKind
  readonly portalUrl: string | null
  readonly askingPence: number | null
  readonly withdrawnOn: string | null
  readonly listedOn: string | null
}

export const valuationUpsertCompetitorListing = (
  actor: StaffActor,
  input: CompetitorListingInput,
) =>
  changeValuation(actor, input.valuationId, null, (context) =>
    Effect.gen(function* () {
      const db = yield* Database
      const leg = yield* requireLeg(context, input.leg)
      if (leg.legStatus !== "lost") {
        return yield* invalid("Record a competitor listing on a lost leg.", [leg.legStatus])
      }
      const previous = yield* decodeCompetitorListing(leg)
      const recordedAt = toIso(context.at)
      const history = previous?.priceHistory ?? []
      const priceChanged =
        input.askingPence !== null && input.askingPence !== (previous?.askingPence ?? null)
      const record = yield* decodeStored(CompetitorListingRecord, {
        table: "valuation_legs",
        column: "competitor_listing",
        rowId: leg.id,
      })({
        portalUrl: input.portalUrl,
        askingPence: input.askingPence,
        listedOn: input.listedOn,
        withdrawnOn: input.withdrawnOn,
        priceHistory: priceChanged
          ? [...history, { askingPence: input.askingPence, recordedAt }]
          : history,
        updatedAt: recordedAt,
      }).pipe(Effect.orDie)
      yield* db
        .update(valuationLegs)
        .set({
          competitorListing: yield* encodeStored(CompetitorListingRecord, {
            table: "valuation_legs",
            column: "competitor_listing",
            rowId: leg.id,
          })(record).pipe(Effect.orDie),
        })
        .where(eq(valuationLegs.id, leg.id))
        .pipe(Effect.orDie)

      const signals: Array<{ readonly key: string; readonly title: string }> = []
      const previousAsking = previous?.askingPence ?? null
      if (
        previousAsking !== null &&
        input.askingPence !== null &&
        input.askingPence < previousAsking
      ) {
        signals.push({
          key: `reduced:${input.askingPence}`,
          title: "The competitor reduced the asking price",
        })
      }
      if (input.withdrawnOn !== null && (previous?.withdrawnOn ?? null) === null) {
        signals.push({
          key: `withdrawn:${input.withdrawnOn}`,
          title: "The competitor listing was withdrawn",
        })
      }
      for (const signal of signals) {
        yield* createTask(context, {
          kind: "reapproach",
          title: signal.title,
          detail: input.portalUrl,
          dueAt: context.at,
          urgent: false,
          assigneeUserId: assigneeOf(context, leg),
          legKind: input.leg,
          dedupeKey: `competitor:${leg.id}:${signal.key}`,
        })
      }
      return {
        topic: "valuation.competitor_listing_updated",
        action: "valuation.competitor_listing_updated",
        detail: input.leg,
        events: signals.map(() => ({
          topic: "valuation.reapproach_due",
          entity: "valuation" as const,
          entityId: input.valuationId,
        })),
        value: undefined,
      }
    }),
  )

const materialInfoFor = Effect.fn("Valuations.materialInfoFor")(function* (
  leg: LegRow,
  property: PropertyRow,
  councilTaxBand: string | null,
  leaseYearsRemaining: number | null,
) {
  const common = {
    councilTaxBand,
    tenure: property.tenure,
    leaseYearsRemaining,
    groundRentPence: null,
    serviceChargePence: null,
    depositPence: null,
  }
  const raw =
    leg.kind === "sales"
      ? yield* Effect.map(decodeSalesTerms(leg), (terms) => ({
          ...common,
          priceOrRentPence: terms.recommendedAmountPence,
          priceQualifier: terms.priceQualifier,
          rentFrequency: null,
        }))
      : yield* Effect.map(decodeLettingsTerms(leg), (terms) => ({
          ...common,
          priceOrRentPence: terms.recommendedRentPence,
          priceQualifier: null,
          rentFrequency: terms.rentFrequency,
        }))
  const decoded = yield* decodeStored(MaterialInfoPartA, {
    table: "listings",
    column: "material_info",
    rowId: leg.id,
  })(raw).pipe(Effect.orDie)
  return {
    materialInfo: yield* encodeStored(MaterialInfoPartA, {
      table: "listings",
      column: "material_info",
      rowId: leg.id,
    })(decoded).pipe(Effect.orDie),
    pricePence: decoded.priceOrRentPence,
  }
})

export const valuationConvertToInstructions = (
  actor: StaffActor,
  input: {
    readonly valuationId: string
    readonly expectedVersion: number
    readonly legs: ReadonlyArray<LegKind>
  },
) =>
  Effect.gen(function* () {
    const instructionIds = yield* commitChange(
      actor,
      input.valuationId,
      input.expectedVersion,
      (context) =>
        Effect.gen(function* () {
          const db = yield* Database
          const ids = yield* Ids
          const references = yield* References
          const requested = [...new Set(input.legs)]
          if (requested.length === 0)
            return yield* invalid("Choose at least one leg to instruct.", ["legs"])
          const property = yield* loadPropertyRow(
            context.valuation.organisationId,
            context.valuation.propertyId,
          )
          if (property.archivedAt !== null) {
            return yield* preconditionFailed("PROPERTY_ARCHIVED", "This property is archived.")
          }
          const ownerLinks = yield* db.query.valuationOwners
            .findMany({ where: { valuationId: input.valuationId } })
            .pipe(Effect.orDie)
          if (ownerLinks.length === 0)
            return yield* invalid("Add an owner before instructing.", ["owners"])
          const ownerRows = yield* db.query.parties
            .findMany({
              where: {
                organisationId: context.valuation.organisationId,
                id: { in: ownerLinks.map((link) => link.partyId) },
              },
            })
            .pipe(Effect.orDie)
          const legs = yield* Effect.forEach(requested, (kind) =>
            Effect.tap(requireLeg(context, kind), (leg) => checkLeg(leg, "instruct")),
          )
          const intelligence = yield* loadIntelligence(property.id)
          const visitRow = yield* loadVisitRow(input.valuationId)
          const visit = visitRow === undefined ? null : yield* decodeVisitData(visitRow)

          const events: Array<ExtraEvent> = []
          const created: Array<string> = []
          for (const leg of legs) {
            const instructionId = yield* ids.make("instruction")
            const listingId = yield* ids.make("listing")
            const reference = yield* references.next(context.valuation.organisationId, "INS")
            const { materialInfo, pricePence } = yield* materialInfoFor(
              leg,
              property,
              intelligence?.councilTaxBand?.value ?? null,
              visit?.leaseYearsRemaining.value ?? null,
            )
            yield* db
              .insert(instructions)
              .values({
                id: instructionId,
                organisationId: context.valuation.organisationId,
                reference,
                kind: leg.kind,
                status: "draft",
                propertyId: property.id,
                branchId: context.valuation.branchId,
                brandId: context.valuation.brandId,
                valuationId: input.valuationId,
                ownerPartyIds: ownerLinks.map((link) => link.partyId),
                terms:
                  leg.kind === "sales"
                    ? yield* encodeSalesTerms(leg.id, yield* decodeSalesTerms(leg))
                    : yield* encodeLettingsTerms(leg.id, yield* decodeLettingsTerms(leg)),
                ownerIsConsumer: ownerRows.some((owner) => owner.kind === "person"),
              })
              .pipe(Effect.orDie)
            yield* db
              .insert(listings)
              .values({
                id: listingId,
                organisationId: context.valuation.organisationId,
                instructionId,
                propertyId: property.id,
                kind: leg.kind === "sales" ? "sale" : "letting",
                status: "instructed",
                onMarket: false,
                pricePence,
                materialInfo,
              })
              .pipe(Effect.orDie)
            yield* db
              .update(valuationLegs)
              .set({ legStatus: "instructed", convertedInstructionId: instructionId })
              .where(eq(valuationLegs.id, leg.id))
              .pipe(Effect.orDie)
            yield* cancelLegFollowUps(context, leg.kind === "lettings" ? "lettings" : "sales")
            events.push(
              {
                topic: `valuation.${leg.kind}.instructed`,
                entity: "valuation",
                entityId: input.valuationId,
              },
              {
                topic: `${leg.kind}.instruction.created`,
                entity: "instruction",
                entityId: instructionId,
              },
              { topic: "listing.created", entity: "listing", entityId: listingId },
            )
            created.push(instructionId)
          }
          return {
            topic: "valuation.instructed",
            action: "valuation.converted_to_instructions",
            detail: requested.join(","),
            events,
            value: created,
          }
        }),
    )
    const db = yield* Database
    const rows = yield* db.query.instructions
      .findMany({ where: { organisationId: actor.organisationId, id: { in: instructionIds } } })
      .pipe(Effect.orDie)
    const ordered = instructionIds.flatMap((id) => rows.filter((row) => row.id === id))
    return yield* loadInstructionModels(actor.organisationId, ordered)
  })
