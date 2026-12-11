import { Array as Arr, Effect, Order, Result, Schema } from "effect"

import {
  type AppointmentStatus,
  type DeliveryChannel,
  NotFound,
  OwnerQuestionnaire,
  type PackBlockKey,
  PackSnapshot,
  PackTemplate,
  PreValuationPack,
  PublicPack,
  type StaffActor,
  Testimonial,
  TokenInactive,
  type TrackRecordStat,
  type TransactionKind,
  type ValuationType,
  ValuerProfile,
} from "@proply/contracts/appraisal"
import {
  and,
  Database,
  eq,
  inArray,
  listings,
  marketTransactions,
  outboundMessages,
  preValuationPacks,
  properties,
  valuationVisits,
  type branches,
  type brands,
  type packTemplates,
} from "@proply/db"

import { IntegrationFailure, OutboundMessaging } from "../../integrations"
import { Audit } from "../../platform/audit"
import { Ids } from "../../platform/ids"
import { Outbox } from "../../platform/outbox"
import { decodeStored, encodeStored } from "../../platform/stored"
import { Tasks } from "../../platform/tasks"
import { now, toIso, toIsoOrNull } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { PACK, PACK_SNAPSHOT } from "../config"
import {
  emptyVisit,
  haversineMetres,
  londonDate,
  mergeQuestionnaireIntoVisit,
  packExpiresAt,
  packSendBlockers,
  rankComparables,
  trackRecordStats,
  type TrackRecordCompletion,
  visibleBlocks,
} from "../domain"
import { preconditionFailed } from "../domain/failures"
import { comparableSubject, loadMarketRows } from "./comparables"
import { packUrl, type PublicLinks, publicLinks } from "./messages"
import { addressLineKey, postcodeKey } from "./properties"
import {
  appointmentOf,
  appointmentStatusOf,
  type AppointmentRow,
  currentAppointment,
  decodeVisitData,
  encodeVisitData,
  findValuationRow,
  type LegRow,
  loadIntelligence,
  loadVisitRow,
  lockValuationRow,
  type PackRow,
  type PartyRow,
  type PropertyRow,
  requireValuationRow,
  type ValuationRow,
  valuationTypeOf,
} from "./read-models"

type BranchRow = typeof branches.$inferSelect
type BrandRow = typeof brands.$inferSelect

const ACTIVE_PACK_STATUSES: ReadonlySet<string> = new Set(["sent", "viewed", "engaged"])
const MESSAGE_CHANNELS = ["email", "sms"] as const
type MessageChannel = (typeof MESSAGE_CHANNELS)[number]

export const isActivePack = (row: PackRow): boolean => ACTIVE_PACK_STATUSES.has(row.status)

const LONDON = "Europe/London"
const slotDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: LONDON,
  weekday: "long",
  day: "numeric",
  month: "long",
})
const slotTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: LONDON,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

export const formatSlot = (instant: Date): string =>
  `${slotDate.format(instant)} at ${slotTime.format(instant)}`

export interface QueuedMessage {
  readonly id: string
  readonly channel: MessageChannel
  readonly to: string
  readonly subject: string | null
  readonly body: string
  readonly fromName: string | null
  readonly replyTo: string | null
}

export interface OwnerMessage {
  readonly organisationId: string
  readonly valuationId: string
  readonly channels: ReadonlyArray<DeliveryChannel>
  readonly template: string
  readonly subject: string
  readonly emailText: string
  readonly smsText: string
  readonly relatedEntity: string
  readonly relatedId: string
}

const loadOwnerParties = Effect.fn("Packs.loadOwnerParties")(function* (
  organisationId: string,
  valuationId: string,
) {
  const db = yield* Database
  const links = yield* db.query.valuationOwners
    .findMany({ where: { valuationId } })
    .pipe(Effect.orDie)
  if (links.length === 0) return []
  const rows = yield* db.query.parties
    .findMany({ where: { id: { in: links.map((link) => link.partyId) }, organisationId } })
    .pipe(Effect.orDie)
  const order = links.map((link) => link.partyId)
  return Arr.sort(
    rows,
    Order.mapInput(Order.Number, (row: PartyRow) => order.indexOf(row.id)),
  )
})

const deliverableChannels = (
  requested: ReadonlyArray<DeliveryChannel>,
  owners: ReadonlyArray<PartyRow>,
  messaging: OutboundMessaging["Service"],
): Array<DeliveryChannel> =>
  requested.filter((channel, index) => {
    if (requested.indexOf(channel) !== index) return false
    if (channel === "copy_link") return true
    if (channel === "email")
      return messaging.isEmailEnabled && owners.some((owner) => owner.email !== null)
    return messaging.isSmsEnabled && owners.some((owner) => owner.phone !== null)
  })

export const queueOwnerMessages = Effect.fn("Packs.queueOwnerMessages")(function* (
  message: OwnerMessage,
) {
  const db = yield* Database
  const ids = yield* Ids
  const messaging = yield* OutboundMessaging
  const valuation = yield* findValuationRow(message.organisationId, message.valuationId).pipe(
    Effect.orDie,
  )
  const branch = yield* db.query.branches
    .findFirst({ where: { id: valuation.branchId } })
    .pipe(Effect.orDie)
  const owners = yield* loadOwnerParties(message.organisationId, message.valuationId)
  const wanted = new Set(message.channels)
  const targets: Array<{ readonly channel: MessageChannel; readonly to: string }> = []
  if (wanted.has("email") && messaging.isEmailEnabled) {
    for (const owner of owners)
      if (owner.email !== null) targets.push({ channel: "email", to: owner.email })
  }
  if (wanted.has("sms") && messaging.isSmsEnabled) {
    for (const owner of owners)
      if (owner.phone !== null) targets.push({ channel: "sms", to: owner.phone })
  }
  const queued = yield* Effect.forEach(targets, (target) =>
    Effect.map(ids.make("message"), (id): QueuedMessage => ({
      id,
      channel: target.channel,
      to: target.to,
      subject: target.channel === "email" ? message.subject : null,
      body: target.channel === "email" ? message.emailText : message.smsText,
      fromName: branch?.senderName ?? null,
      replyTo: branch?.replyToEmail ?? null,
    })),
  )
  if (queued.length > 0) {
    yield* db
      .insert(outboundMessages)
      .values(
        queued.map((item) => ({
          id: item.id,
          organisationId: message.organisationId,
          channel: item.channel,
          toAddress: item.to,
          template: message.template,
          subject: item.subject,
          body: item.body,
          relatedEntity: message.relatedEntity,
          relatedId: message.relatedId,
        })),
      )
      .pipe(Effect.orDie)
  }
  return queued
})

const CLAIMED_STATUS = "sending"

export const sendQueuedMessages = Effect.fn("Packs.sendQueuedMessages")(function* (
  messages: ReadonlyArray<QueuedMessage>,
) {
  if (messages.length === 0) return
  const db = yield* Database
  const messaging = yield* OutboundMessaging
  yield* Effect.forEach(messages, (message) =>
    Effect.gen(function* () {
      const claimed = yield* db
        .update(outboundMessages)
        .set({ status: CLAIMED_STATUS })
        .where(and(eq(outboundMessages.id, message.id), eq(outboundMessages.status, "queued")))
        .returning({ id: outboundMessages.id })
        .pipe(Effect.orDie)
      if (claimed.length === 0) return
      const send =
        message.channel === "email"
          ? messaging.sendEmail({
              to: message.to,
              subject: message.subject ?? "",
              text: message.body,
              html: null,
              fromName: message.fromName,
              replyTo: message.replyTo,
            })
          : messaging.sendSms({ to: message.to, body: message.body })
      const result = yield* Effect.result(send)
      const at = yield* now
      yield* db
        .update(outboundMessages)
        .set(
          Result.isSuccess(result)
            ? { status: "sent", sentAt: at, lastError: null }
            : {
                status: "failed",
                lastError:
                  result.failure instanceof IntegrationFailure
                    ? result.failure.message
                    : `${result.failure.provider} ${result.failure.reason}`,
              },
        )
        .where(eq(outboundMessages.id, message.id))
        .pipe(Effect.orDie)
    }),
  )
})

const toPackTemplate = (row: typeof packTemplates.$inferSelect) =>
  decodeStored(PackTemplate, { table: "pack_templates", rowId: row.id })({
    id: row.id,
    brandId: row.brandId,
    valuationType: row.valuationType,
    blockOrder: row.blockOrder,
    disabledBlocks: row.disabledBlocks,
    introCopy: row.introCopy,
    marketingCopy: row.marketingCopy,
    managementCopy: row.managementCopy,
    nextStepsCopy: row.nextStepsCopy,
    showIndicativeRange: row.showIndicativeRange,
  }).pipe(Effect.orDie)

interface PackContext {
  readonly valuation: ValuationRow
  readonly valuationType: ValuationType
  readonly property: PropertyRow
  readonly brand: BrandRow
  readonly branch: BranchRow
  readonly owners: ReadonlyArray<PartyRow>
  readonly appointment: AppointmentRow | undefined
  readonly appointmentStatus: AppointmentStatus | null
  readonly legs: ReadonlyArray<LegRow>
  readonly template: PackTemplate | null
}

const loadPackContext = Effect.fn("Packs.loadContext")(function* (
  organisationId: string,
  valuationId: string,
) {
  const db = yield* Database
  const valuation = yield* findValuationRow(organisationId, valuationId).pipe(Effect.orDie)
  const valuationType = yield* valuationTypeOf(valuation)
  const [property, brand, branch, appointments, legs, templateRow] = yield* Effect.all(
    [
      db.query.properties.findFirst({ where: { id: valuation.propertyId, organisationId } }),
      db.query.brands.findFirst({ where: { id: valuation.brandId, organisationId } }),
      db.query.branches.findFirst({ where: { id: valuation.branchId, organisationId } }),
      db.query.valuationAppointments.findMany({ where: { valuationId } }),
      db.query.valuationLegs.findMany({ where: { valuationId } }),
      db.query.packTemplates.findFirst({
        where: { organisationId, brandId: valuation.brandId, valuationType },
      }),
    ],
    { concurrency: "unbounded" },
  ).pipe(Effect.orDie)
  if (property === undefined || brand === undefined || branch === undefined) {
    return yield* Effect.die(`Valuation ${valuationId} references missing records`)
  }
  const owners = yield* loadOwnerParties(organisationId, valuationId)
  const appointment = currentAppointment(appointments)
  return {
    valuation,
    valuationType,
    property,
    brand,
    branch,
    owners,
    appointment,
    appointmentStatus: appointment === undefined ? null : yield* appointmentStatusOf(appointment),
    legs,
    template: templateRow === undefined ? null : yield* toPackTemplate(templateRow),
  } satisfies PackContext
})

const ownerGreeting = (owners: ReadonlyArray<PartyRow>): string => {
  const names = owners.map((owner) => owner.displayName.trim()).filter((name) => name.length > 0)
  const last = names.at(-1)
  if (last === undefined) return ""
  if (names.length === 1) return last
  return `${names.slice(0, -1).join(", ")} and ${last}`
}

const valuerIdsOf = (context: PackContext): Array<string> => [
  ...new Set([
    ...(context.appointment?.valuerUserIds ?? []),
    ...context.legs.flatMap((leg) => (leg.valuerUserId === null ? [] : [leg.valuerUserId])),
  ]),
]

const loadTrackRecord = Effect.fn("Packs.loadTrackRecord")(function* (
  organisationId: string,
  origin: { readonly latitude: number; readonly longitude: number } | null,
  at: Date,
) {
  if (origin === null) return []
  const db = yield* Database
  const listingRows = yield* db
    .select({
      kind: listings.kind,
      status: listings.status,
      pricePence: listings.pricePence,
      updatedAt: listings.updatedAt,
      postcode: properties.postcode,
      line1: properties.line1,
      latitude: properties.latitude,
      longitude: properties.longitude,
    })
    .from(listings)
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .where(
      and(
        eq(listings.organisationId, organisationId),
        inArray(listings.status, ["completed", "let"]),
      ),
    )
    .pipe(Effect.orDie)
  const ownMarketRows = yield* db
    .select()
    .from(marketTransactions)
    .where(
      and(
        eq(marketTransactions.organisationId, organisationId),
        eq(marketTransactions.source, "agency_completed"),
      ),
    )
    .pipe(Effect.orDie)

  const distance = (latitude: number | null, longitude: number | null) =>
    latitude === null || longitude === null
      ? null
      : haversineMetres(origin, { latitude, longitude })

  const completions: Array<TrackRecordCompletion> = []
  const listingKeys: Array<{ readonly postcode: string; readonly line: string }> = []
  for (const row of listingRows) {
    const metres = distance(row.latitude, row.longitude)
    const kind: TransactionKind = row.kind === "letting" ? "let" : "sold"
    listingKeys.push({ postcode: postcodeKey(row.postcode), line: addressLineKey(row.line1) })
    if (metres === null || row.pricePence === null) continue
    completions.push({
      kind,
      askingPence: null,
      achievedPence: row.pricePence,
      daysToAgreed: null,
      completedOn: londonDate(row.updatedAt),
      distanceMetres: metres,
    })
  }
  for (const row of ownMarketRows) {
    const duplicate = listingKeys.some(
      (key) =>
        key.postcode === postcodeKey(row.postcode) &&
        key.line.length > 0 &&
        addressLineKey(row.address).startsWith(key.line),
    )
    const metres = distance(row.latitude, row.longitude)
    if (duplicate || metres === null || (row.kind !== "sold" && row.kind !== "let")) continue
    completions.push({
      kind: row.kind,
      askingPence: null,
      achievedPence: row.amountPence,
      daysToAgreed: null,
      completedOn: row.transactedOn,
      distanceMetres: metres,
    })
  }
  const stats: ReadonlyArray<TrackRecordStat> = trackRecordStats({ completions, now: at })
  return stats
})

export const buildPackSnapshot = Effect.fn("Packs.buildSnapshot")(function* (
  organisationId: string,
  context: PackContext,
  at: Date,
) {
  const db = yield* Database
  const template = context.template
  if (template === null) {
    return yield* preconditionFailed("PACK_NOT_SENDABLE", "There is no pack template.", [
      "no_template",
    ])
  }
  const valuerIds = valuerIdsOf(context)
  const [profileRows, testimonialRows, intelligence] = yield* Effect.all(
    [
      valuerIds.length === 0
        ? Effect.succeed([])
        : db.query.valuerProfiles
            .findMany({ where: { organisationId, userId: { in: valuerIds } } })
            .pipe(Effect.orDie),
      db.query.testimonials
        .findMany({
          where: { organisationId, consentRecorded: true },
          orderBy: { givenOn: "desc" },
        })
        .pipe(Effect.orDie),
      loadIntelligence(context.property.id),
    ],
    { concurrency: "unbounded" },
  )
  const valuers = yield* Effect.forEach(
    Arr.sort(
      profileRows,
      Order.mapInput(Order.Number, (row: (typeof profileRows)[number]) =>
        valuerIds.indexOf(row.userId),
      ),
    ),
    (row) =>
      decodeStored(ValuerProfile, { table: "valuer_profiles", rowId: row.userId })({
        userId: row.userId,
        displayName: row.displayName,
        photoUrl: row.photoUrl,
        bio: row.bio,
        qualifications: row.qualifications,
        languages: row.languages,
        yearsInArea: row.yearsInArea,
        areasCovered: row.areasCovered,
      }).pipe(Effect.orDie),
  )
  const linked = new Set(valuerIds)
  const testimonials = yield* Effect.forEach(
    Arr.sort(
      testimonialRows,
      Order.mapInput(Order.Number, (row: (typeof testimonialRows)[number]) =>
        row.staffUserId !== null && linked.has(row.staffUserId) ? 0 : 1,
      ),
    ).slice(0, PACK_SNAPSHOT.maxTestimonials),
    (row) =>
      decodeStored(Testimonial, { table: "testimonials", rowId: row.id })({
        id: row.id,
        text: row.text,
        attribution: row.attribution,
        givenOn: row.givenOn,
        consentRecorded: row.consentRecorded,
        staffUserId: row.staffUserId,
      }).pipe(Effect.orDie),
  )

  const nearbyKind: TransactionKind = context.valuationType === "lettings" ? "let" : "sold"
  const subject = yield* comparableSubject(context.property, context.valuation.id, nearbyKind)
  const marketRows = yield* loadMarketRows(organisationId, subject, at)
  const nearbySales = rankComparables(subject, marketRows, at, new Set()).slice(
    0,
    PACK.maxNearbySales,
  )
  const trackRecord = yield* loadTrackRecord(organisationId, subject.coordinates, at)

  const usedIds = new Set<string>(nearbySales.map((candidate) => candidate.marketTransactionId))
  const intelligenceValues =
    intelligence === null
      ? []
      : [
          intelligence.coordinates,
          intelligence.epc,
          intelligence.planning,
          intelligence.broadband,
          intelligence.lastSale,
          intelligence.councilTaxBand,
        ]
  const knownFacts = intelligenceValues.filter((entry) => entry !== null && entry.value !== null)
  const attributions = [
    ...new Set([
      ...marketRows.flatMap((row) =>
        usedIds.has(row.id) && row.attribution !== null ? [row.attribution] : [],
      ),
      ...knownFacts.flatMap((entry) => (entry?.attribution == null ? [] : [entry.attribution])),
    ]),
  ]

  const available = new Set<PackBlockKey>(["how_we_market", "help_us_prepare", "next_steps"])
  if (context.appointment !== undefined) available.add("appointment")
  if (valuers.length > 0) available.add("valuer")
  if (trackRecord.length > 0) available.add("track_record")
  if (nearbySales.length > 0) available.add("local_market")
  if (knownFacts.length > 0) available.add("what_we_know")

  return yield* decodeStored(PackSnapshot, {
    table: "pre_valuation_packs",
    column: "snapshot",
    rowId: context.valuation.id,
  })({
    brandName: context.brand.name,
    brandLogoUrl: context.brand.logoUrl,
    branchPhone: context.branch.phone,
    branchEmail: context.branch.email,
    ownerName: ownerGreeting(context.owners),
    address: {
      line1: context.property.line1,
      line2: context.property.line2,
      town: context.property.town,
      county: context.property.county,
      postcode: context.property.postcode,
      uprn: context.property.uprn,
    },
    valuationType: context.valuationType,
    appointment:
      context.appointment === undefined ? null : yield* appointmentOf(context.appointment),
    valuers,
    testimonials,
    trackRecord,
    nearbySales,
    intelligence: knownFacts.length > 0 ? intelligence : null,
    attributions,
    blocks: visibleBlocks(template, available),
    introCopy: template.introCopy,
    marketingCopy: template.marketingCopy,
    managementCopy: template.managementCopy,
    nextStepsCopy: template.nextStepsCopy,
    generatedAt: toIso(at),
  }).pipe(Effect.orDie)
})

export const packOf = (row: PackRow) =>
  decodeStored(PreValuationPack, { table: "pre_valuation_packs", rowId: row.id })({
    id: row.id,
    valuationId: row.valuationId,
    version: row.version,
    status: row.status,
    token: row.token,
    channels: row.channels,
    sentAt: toIsoOrNull(row.sentAt),
    firstViewedAt: toIsoOrNull(row.firstViewedAt),
    lastViewedAt: toIsoOrNull(row.lastViewedAt),
    viewCount: row.viewCount,
    sectionsViewed: row.sectionsViewed,
    questionnaireCompletedAt: toIsoOrNull(row.questionnaireCompletedAt),
    questionnaire: row.questionnaire ?? null,
    uploadedDocumentNames: row.uploadedDocumentNames,
    expiresAt: toIsoOrNull(row.expiresAt),
    revokedReason: row.revokedReason,
    snapshot: row.snapshot,
  }).pipe(Effect.orDie)

const loadPacks = Effect.fn("Packs.loadPacks")(function* (valuationId: string) {
  const db = yield* Database
  return yield* db.query.preValuationPacks
    .findMany({ where: { valuationId }, orderBy: { version: "desc" } })
    .pipe(Effect.orDie)
})

export const loadLatestPack = Effect.fn("Packs.loadLatest")(function* (valuationId: string) {
  const [latest] = yield* loadPacks(valuationId)
  return latest === undefined ? null : yield* packOf(latest)
})

const packRowById = Effect.fn("Packs.packRowById")(function* (packId: string) {
  const db = yield* Database
  const row = yield* db.query.preValuationPacks
    .findFirst({ where: { id: packId } })
    .pipe(Effect.orDie)
  if (row === undefined) return yield* Effect.die(`Pack ${packId} vanished`)
  return row
})

interface SendPlan {
  readonly context: PackContext
  readonly appointment: AppointmentRow
  readonly channels: ReadonlyArray<DeliveryChannel>
  readonly links: PublicLinks
}

const planSend = Effect.fn("Packs.planSend")(function* (
  organisationId: string,
  valuationId: string,
  requested: ReadonlyArray<DeliveryChannel>,
  automatic: boolean,
  at: Date,
) {
  const messaging = yield* OutboundMessaging
  const links = yield* publicLinks
  const context = yield* loadPackContext(organisationId, valuationId)
  const appointment = context.appointment
  if (appointment === undefined || context.appointmentStatus === null) {
    return yield* preconditionFailed("PACK_NOT_SENDABLE", "There is no appointment to send.", [
      "no_appointment",
    ])
  }
  const channels = deliverableChannels(requested, context.owners, messaging)
  const blockers: Array<string> = [
    ...packSendBlockers({
      appointmentStatus: context.appointmentStatus,
      startAt: appointment.startAt,
      now: at,
      automatic,
      hasOwnerContact: context.owners.some((owner) => owner.email !== null || owner.phone !== null),
      copyLinkOnly: requested.includes("copy_link"),
      hasTemplate: context.template !== null,
    }),
  ]
  if (channels.length === 0) blockers.push("no_channel")
  if (blockers.length > 0) {
    return yield* preconditionFailed(
      "PACK_NOT_SENDABLE",
      "The pack cannot be sent right now.",
      blockers,
    )
  }
  return { context, appointment, channels, links } satisfies SendPlan
})

const packMessages = Effect.fn("Packs.packMessages")(function* (
  organisationId: string,
  plan: SendPlan,
  packId: string,
  token: string,
) {
  const link = packUrl(plan.links, token)
  const slot = formatSlot(plan.appointment.startAt)
  const greeting = ownerGreeting(plan.context.owners)
  const brand = plan.context.brand.name
  return yield* queueOwnerMessages({
    organisationId,
    valuationId: plan.context.valuation.id,
    channels: plan.channels,
    template: "pre_valuation_pack",
    subject: `Your valuation at ${plan.context.property.line1}`,
    emailText: `Hello ${greeting},\n\nYour valuation is booked for ${slot}. See what to expect and help us prepare:\n${link}\n\n${brand}`,
    smsText: `${brand}: your valuation is on ${slot}. See what to expect: ${link}`,
    relatedEntity: "pack",
    relatedId: packId,
  })
})

export interface IssuedPack {
  readonly packId: string
  readonly messages: ReadonlyArray<QueuedMessage>
}

export const issuePack = Effect.fn("Packs.issue")(function* (input: {
  readonly organisationId: string
  readonly valuationId: string
  readonly channels: ReadonlyArray<DeliveryChannel>
  readonly automatic: boolean
  readonly actorUserId: string | null
  readonly at: Date
}) {
  const db = yield* Database
  const ids = yield* Ids
  const outbox = yield* Outbox
  const audit = yield* Audit
  const plan = yield* planSend(
    input.organisationId,
    input.valuationId,
    input.channels,
    input.automatic,
    input.at,
  )
  const snapshot = yield* buildPackSnapshot(input.organisationId, plan.context, input.at)
  const encodedSnapshot = yield* encodeStored(PackSnapshot, {
    table: "pre_valuation_packs",
    column: "snapshot",
    rowId: input.valuationId,
  })(snapshot).pipe(Effect.orDie)
  const previous = yield* loadPacks(input.valuationId)
  const id = yield* ids.make("pack")
  const token = yield* ids.token
  const version = (previous[0]?.version ?? 0) + 1
  yield* db
    .insert(preValuationPacks)
    .values({
      id,
      organisationId: input.organisationId,
      valuationId: input.valuationId,
      version,
      status: "sent",
      token,
      channels: [...plan.channels],
      sentAt: input.at,
      expiresAt: packExpiresAt(plan.appointment.endAt),
      snapshot: encodedSnapshot,
    })
    .pipe(Effect.orDie)
  const superseded = previous.filter(isActivePack).map((row) => row.id)
  if (superseded.length > 0) {
    yield* db
      .update(preValuationPacks)
      .set({ status: "superseded", supersededById: id })
      .where(inArray(preValuationPacks.id, superseded))
      .pipe(Effect.orDie)
  }
  yield* outbox.enqueue({
    organisationId: input.organisationId,
    branchId: plan.context.valuation.branchId,
    topic: "valuation.pack.sent",
    entity: "pack",
    entityId: id,
  })
  yield* audit.record({
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    entityType: "valuation",
    entityId: input.valuationId,
    action: input.automatic ? "valuation.pack.auto_sent" : "valuation.pack.sent",
    detail: `version ${version}`,
  })
  const messages = yield* packMessages(input.organisationId, plan, id, token)
  return { packId: id, messages } satisfies IssuedPack
})

export const revokeActivePack = Effect.fn("Packs.revokeActive")(function* (input: {
  readonly organisationId: string
  readonly valuationId: string
  readonly branchId: string
  readonly reason: string
  readonly actorUserId: string | null
}) {
  const db = yield* Database
  const outbox = yield* Outbox
  const audit = yield* Audit
  const active = (yield* loadPacks(input.valuationId)).filter(isActivePack)
  if (active.length === 0) return null
  yield* db
    .update(preValuationPacks)
    .set({ status: "revoked", revokedReason: input.reason })
    .where(
      inArray(
        preValuationPacks.id,
        active.map((row) => row.id),
      ),
    )
    .pipe(Effect.orDie)
  for (const row of active) {
    yield* outbox.enqueue({
      organisationId: input.organisationId,
      branchId: input.branchId,
      topic: "valuation.pack.revoked",
      entity: "pack",
      entityId: row.id,
    })
  }
  yield* audit.record({
    organisationId: input.organisationId,
    actorUserId: input.actorUserId,
    entityType: "valuation",
    entityId: input.valuationId,
    action: "valuation.pack.revoked",
    detail: input.reason,
  })
  return active[0]?.id ?? null
})

export const refreshActivePack = Effect.fn("Packs.refreshActive")(function* (input: {
  readonly organisationId: string
  readonly valuationId: string
  readonly actorUserId: string | null
  readonly at: Date
}) {
  const [latest] = yield* loadPacks(input.valuationId)
  if (latest === undefined || !isActivePack(latest)) return []
  const channels: ReadonlyArray<DeliveryChannel> = [...MESSAGE_CHANNELS, "copy_link"]
  return yield* issuePack({
    organisationId: input.organisationId,
    valuationId: input.valuationId,
    channels,
    automatic: false,
    actorUserId: input.actorUserId,
    at: input.at,
  }).pipe(
    Effect.map((issued) => issued.messages),
    Effect.catchTag("PreconditionFailed", () => Effect.succeed([])),
  )
})

export const activePackLink = Effect.fn("Packs.activeLink")(function* (valuationId: string) {
  const links = yield* publicLinks
  const [latest] = yield* loadPacks(valuationId)
  if (latest === undefined || !isActivePack(latest)) return null
  return packUrl(links, latest.token)
})

export const autoSendPack = Effect.fn("Packs.autoSend")(function* (
  organisationId: string,
  valuationId: string,
) {
  const db = yield* Database
  const transaction = yield* Transaction
  const valuation = yield* findValuationRow(organisationId, valuationId).pipe(Effect.orDie)
  const branch = yield* db.query.branches
    .findFirst({ where: { id: valuation.branchId } })
    .pipe(Effect.orDie)
  if (branch === undefined || !branch.autoSendPreValuationPack) return false
  const at = yield* now
  const issued = yield* transaction
    .run(
      Effect.gen(function* () {
        yield* lockValuationRow(organisationId, valuationId).pipe(Effect.orDie)
        const existing = (yield* loadPacks(valuationId)).filter(isActivePack)
        if (existing.length > 0) return null
        return yield* issuePack({
          organisationId,
          valuationId,
          channels: MESSAGE_CHANNELS,
          automatic: true,
          actorUserId: null,
          at,
        })
      }),
    )
    .pipe(Effect.catchTag("PreconditionFailed", () => Effect.succeed(null)))
  if (issued === null) return false
  yield* sendQueuedMessages(issued.messages)
  return true
})

export const packGet = Effect.fn("Packs.get")(function* (actor: StaffActor, valuationId: string) {
  yield* requireValuationRow(actor, valuationId)
  return yield* loadLatestPack(valuationId)
})

export const packSend = Effect.fn("Packs.send")(function* (
  actor: StaffActor,
  input: {
    readonly valuationId: string
    readonly channels: ReadonlyArray<DeliveryChannel>
    readonly refreshData: boolean
  },
) {
  yield* requireValuationRow(actor, input.valuationId)
  const db = yield* Database
  const transaction = yield* Transaction
  const audit = yield* Audit
  const at = yield* now
  const issued = yield* transaction.run(
    Effect.gen(function* () {
      yield* lockValuationRow(actor.organisationId, input.valuationId)
      const active = (yield* loadPacks(input.valuationId)).find(isActivePack)
      if (active === undefined || input.refreshData) {
        return yield* issuePack({
          organisationId: actor.organisationId,
          valuationId: input.valuationId,
          channels: input.channels,
          automatic: false,
          actorUserId: actor.userId,
          at,
        })
      }
      const plan = yield* planSend(
        actor.organisationId,
        input.valuationId,
        input.channels,
        false,
        at,
      )
      yield* db
        .update(preValuationPacks)
        .set({ channels: [...new Set([...active.channels, ...plan.channels])] })
        .where(eq(preValuationPacks.id, active.id))
        .pipe(Effect.orDie)
      yield* audit.record({
        organisationId: actor.organisationId,
        actorUserId: actor.userId,
        entityType: "valuation",
        entityId: input.valuationId,
        action: "valuation.pack.resent",
        detail: plan.channels.join(","),
      })
      const messages = yield* packMessages(actor.organisationId, plan, active.id, active.token)
      return { packId: active.id, messages } satisfies IssuedPack
    }),
  )
  yield* sendQueuedMessages(issued.messages)
  return yield* packOf(yield* packRowById(issued.packId))
})

export const packRevoke = Effect.fn("Packs.revoke")(function* (
  actor: StaffActor,
  valuationId: string,
  reason: string,
) {
  const valuation = yield* requireValuationRow(actor, valuationId)
  const transaction = yield* Transaction
  const revokedId = yield* transaction.run(
    Effect.gen(function* () {
      yield* lockValuationRow(actor.organisationId, valuationId)
      return yield* revokeActivePack({
        organisationId: actor.organisationId,
        valuationId,
        branchId: valuation.branchId,
        reason,
        actorUserId: actor.userId,
      })
    }),
  )
  if (revokedId === null) return yield* new NotFound({ entity: "pack", id: valuationId })
  return yield* packOf(yield* packRowById(revokedId))
})

const SnapshotContacts = Schema.Struct({
  branchPhone: Schema.NullOr(Schema.String),
  branchEmail: Schema.NullOr(Schema.String),
})

const inactive = (row: PackRow, redirectToken: string | null) =>
  Effect.gen(function* () {
    const contacts = yield* decodeStored(SnapshotContacts, {
      table: "pre_valuation_packs",
      column: "snapshot",
      rowId: row.id,
    })(row.snapshot).pipe(Effect.orElseSucceed(() => ({ branchPhone: null, branchEmail: null })))
    return yield* new TokenInactive({
      kind: "pack",
      redirectToken,
      branchPhone: contacts.branchPhone,
      branchEmail: contacts.branchEmail,
    })
  })

const expired = (row: PackRow, at: Date): boolean =>
  row.expiresAt !== null && row.expiresAt.getTime() <= at.getTime()

const resolveActiveToken = Effect.fn("Packs.resolveToken")(function* (token: string, at: Date) {
  const db = yield* Database
  const sql = db.$client
  yield* sql`SELECT id FROM pre_valuation_packs WHERE token = ${token} FOR UPDATE`.pipe(
    Effect.orDie,
  )
  const row = yield* db.query.preValuationPacks.findFirst({ where: { token } }).pipe(Effect.orDie)
  if (row === undefined) return yield* new NotFound({ entity: "pack", id: token })
  if (row.status === "superseded") {
    const [newest] = yield* loadPacks(row.valuationId)
    const redirect =
      newest !== undefined && newest.id !== row.id && isActivePack(newest) && !expired(newest, at)
        ? newest.token
        : null
    return yield* inactive(row, redirect)
  }
  if (!isActivePack(row) || expired(row, at)) return yield* inactive(row, null)
  return row
})

const lockActivePack = Effect.fn("Packs.lockActive")(function* (token: string, at: Date) {
  const db = yield* Database
  const found = yield* db.query.preValuationPacks.findFirst({ where: { token } }).pipe(Effect.orDie)
  if (found === undefined) return yield* new NotFound({ entity: "pack", id: token })
  const valuation = yield* lockValuationRow(found.organisationId, found.valuationId).pipe(
    Effect.orDie,
  )
  const pack = yield* resolveActiveToken(token, at)
  return { pack, valuation }
})

const publicPackOf = Effect.fn("Packs.publicPackOf")(function* (row: PackRow) {
  const db = yield* Database
  const appointments = yield* db.query.valuationAppointments
    .findMany({ where: { valuationId: row.valuationId } })
    .pipe(Effect.orDie)
  const appointment = currentAppointment(appointments)
  const status = appointment === undefined ? null : yield* appointmentStatusOf(appointment)
  return yield* decodeStored(PublicPack, { table: "pre_valuation_packs", rowId: row.id })({
    token: row.token,
    status: row.status,
    snapshot: row.snapshot,
    questionnaireCompleted: row.questionnaireCompletedAt !== null,
    questionnaire: row.questionnaire ?? null,
    rebookRequested: row.rebookRequestedAt !== null,
    appointmentCancelled: status === "cancelled" || status === "not_attended",
  }).pipe(Effect.orDie)
})

export const publicPackGet = Effect.fn("Packs.publicGet")(function* (token: string) {
  const db = yield* Database
  const transaction = yield* Transaction
  const outbox = yield* Outbox
  const at = yield* now
  const row = yield* transaction.run(
    Effect.gen(function* () {
      const { pack, valuation } = yield* lockActivePack(token, at)
      const firstView = pack.firstViewedAt === null
      const [updated] = yield* db
        .update(preValuationPacks)
        .set({
          viewCount: pack.viewCount + 1,
          lastViewedAt: at,
          firstViewedAt: pack.firstViewedAt ?? at,
          status: pack.status === "sent" ? "viewed" : pack.status,
        })
        .where(eq(preValuationPacks.id, pack.id))
        .returning()
        .pipe(Effect.orDie)
      if (firstView) {
        yield* outbox.enqueue({
          organisationId: pack.organisationId,
          branchId: valuation.branchId,
          topic: "valuation.pack.viewed",
          entity: "pack",
          entityId: pack.id,
        })
      }
      return updated ?? pack
    }),
  )
  return yield* publicPackOf(row)
})

export const publicPackTrackSection = Effect.fn("Packs.publicTrackSection")(function* (
  token: string,
  section: PackBlockKey,
) {
  const db = yield* Database
  const transaction = yield* Transaction
  const at = yield* now
  yield* transaction.run(
    Effect.gen(function* () {
      const { pack } = yield* lockActivePack(token, at)
      if (pack.sectionsViewed.includes(section)) return
      yield* db
        .update(preValuationPacks)
        .set({ sectionsViewed: [...pack.sectionsViewed, section] })
        .where(eq(preValuationPacks.id, pack.id))
        .pipe(Effect.orDie)
    }),
  )
  return { ok: true }
})

const assigneeFor = (context: {
  readonly appointment: AppointmentRow | undefined
  readonly legs: ReadonlyArray<LegRow>
  readonly valuation: ValuationRow
}): string =>
  context.appointment?.valuerUserIds[0] ??
  context.legs.find((leg) => leg.valuerUserId !== null)?.valuerUserId ??
  context.valuation.createdByUserId

export const publicPackSubmitQuestionnaire = Effect.fn("Packs.publicSubmitQuestionnaire")(
  function* (token: string, answers: OwnerQuestionnaire, documentNames: ReadonlyArray<string>) {
    const db = yield* Database
    const transaction = yield* Transaction
    const outbox = yield* Outbox
    const tasks = yield* Tasks
    const at = yield* now
    const row = yield* transaction.run(
      Effect.gen(function* () {
        const { pack, valuation } = yield* lockActivePack(token, at)
        const context = yield* loadPackContext(pack.organisationId, pack.valuationId)
        const encodedAnswers = yield* encodeStored(OwnerQuestionnaire, {
          table: "pre_valuation_packs",
          column: "questionnaire",
          rowId: pack.id,
        })(answers).pipe(Effect.orDie)
        const [updated] = yield* db
          .update(preValuationPacks)
          .set({
            questionnaire: encodedAnswers,
            questionnaireCompletedAt: at,
            uploadedDocumentNames: [...new Set([...pack.uploadedDocumentNames, ...documentNames])],
            status: "engaged",
          })
          .where(eq(preValuationPacks.id, pack.id))
          .returning()
          .pipe(Effect.orDie)

        const visitRow = yield* loadVisitRow(valuation.id)
        const base = visitRow === undefined ? emptyVisit() : yield* decodeVisitData(visitRow)
        const merged = mergeQuestionnaireIntoVisit(base, answers, context.valuationType)
        const data = yield* encodeVisitData(valuation.id, merged)
        const version = (visitRow?.version ?? 0) + 1
        yield* db
          .insert(valuationVisits)
          .values({ valuationId: valuation.id, version, data })
          .onConflictDoUpdate({ target: valuationVisits.valuationId, set: { version, data } })
          .pipe(Effect.orDie)

        yield* tasks.create({
          organisationId: pack.organisationId,
          branchId: valuation.branchId,
          kind: "review_owner_answers",
          title: "Review the owner's answers",
          detail: documentNames.length === 0 ? null : `Documents: ${documentNames.join(", ")}`,
          dueAt: at,
          urgent: false,
          assigneeUserId: assigneeFor(context),
          valuationId: valuation.id,
          instructionId: null,
          legKind: null,
          dedupeKey: `review-answers:${pack.id}:${at.getTime()}`,
        })
        yield* outbox.enqueue({
          organisationId: pack.organisationId,
          branchId: valuation.branchId,
          topic: "valuation.pack.questionnaire_completed",
          entity: "pack",
          entityId: pack.id,
        })
        return updated ?? pack
      }),
    )
    return yield* publicPackOf(row)
  },
)

export const publicPackRequestRebook = Effect.fn("Packs.publicRequestRebook")(function* (
  token: string,
  preferredTimes: string,
) {
  const db = yield* Database
  const transaction = yield* Transaction
  const outbox = yield* Outbox
  const tasks = yield* Tasks
  const at = yield* now
  yield* transaction.run(
    Effect.gen(function* () {
      const { pack } = yield* lockActivePack(token, at)
      const context = yield* loadPackContext(pack.organisationId, pack.valuationId)
      yield* db
        .update(preValuationPacks)
        .set({ rebookRequestedAt: at, rebookPreferredTimes: preferredTimes })
        .where(eq(preValuationPacks.id, pack.id))
        .pipe(Effect.orDie)
      yield* tasks.create({
        organisationId: pack.organisationId,
        branchId: context.valuation.branchId,
        kind: "rebook",
        title: "The owner asked for a new time",
        detail: preferredTimes,
        dueAt: at,
        urgent: true,
        assigneeUserId: assigneeFor(context),
        valuationId: context.valuation.id,
        instructionId: null,
        legKind: null,
        dedupeKey: `rebook-request:${pack.id}:${at.getTime()}`,
      })
      yield* outbox.enqueue({
        organisationId: pack.organisationId,
        branchId: context.valuation.branchId,
        topic: "valuation.rebook_requested",
        entity: "valuation",
        entityId: context.valuation.id,
      })
    }),
  )
  return { ok: true }
})
