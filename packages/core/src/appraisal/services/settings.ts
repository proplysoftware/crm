import { Effect } from "effect"

import {
  BranchSettings,
  type CapabilityState,
  NotFound,
  PackTemplate,
  type StaffActor,
  Testimonial,
  type VerificationProviderState,
  ValuerProfile,
} from "@proply/contracts/appraisal"
import { branches, Database, packTemplates, testimonials, valuerProfiles } from "@proply/db"

import { Audit } from "../../platform/audit"
import { Ids } from "../../platform/ids"
import { requireBranchAccess, requireRole } from "../../platform/policy"
import { capabilityStates } from "../../integrations/market"
import { OutboundMessaging } from "../../integrations/messaging"
import { VerificationProviders } from "../../integrations/verification"
import { decodeStored } from "../../platform/stored"
import { toIsoOrNull } from "../../platform/time"

const SETTINGS_ROLES = ["admin", "manager"] as const

export interface SettingsCapabilities {
  readonly market: ReadonlyArray<CapabilityState>
  readonly verification: ReadonlyArray<VerificationProviderState>
  readonly emailEnabled: boolean
  readonly smsEnabled: boolean
}

export const settingsCapabilities = Effect.gen(function* () {
  const db = yield* Database
  const providers = yield* VerificationProviders
  const messaging = yield* OutboundMessaging
  const market = yield* capabilityStates
  const statuses = yield* db.query.marketCapabilityStatus.findMany().pipe(Effect.orDie)
  const statusByCapability = new Map(statuses.map((status) => [status.capability, status]))
  const capabilities: SettingsCapabilities = {
    market: market.map((state) => {
      const status = statusByCapability.get(state.capability)
      return status === undefined
        ? state
        : {
            ...state,
            lastError: status.lastError,
            lastSuccessAt: toIsoOrNull(status.lastSuccessAt),
          }
    }),
    verification: providers.states,
    emailEnabled: messaging.isEmailEnabled,
    smsEnabled: messaging.isSmsEnabled,
  }
  return capabilities
})

const toBranchSettings = (row: typeof branches.$inferSelect) =>
  decodeStored(BranchSettings, { table: "branches", rowId: row.id })({
    branchId: row.id,
    autoSendPreValuationPack: row.autoSendPreValuationPack,
    proposalApproval: row.proposalApproval,
    allowSelfApproval: row.allowSelfApproval,
    loneWorkerChecksEnabled: row.loneWorkerChecksEnabled,
    manualAmlFourEyes: row.manualAmlFourEyes,
    minimumSalesFeePercent: row.minimumSalesFeePercent,
    minimumLettingsFeePercent: row.minimumLettingsFeePercent,
    senderName: row.senderName,
    replyToEmail: row.replyToEmail,
  }).pipe(Effect.orDie)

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

const toValuerProfile = (row: typeof valuerProfiles.$inferSelect) =>
  decodeStored(ValuerProfile, { table: "valuer_profiles", rowId: row.userId })({
    userId: row.userId,
    displayName: row.displayName,
    photoUrl: row.photoUrl,
    bio: row.bio,
    qualifications: row.qualifications,
    languages: row.languages,
    yearsInArea: row.yearsInArea,
    areasCovered: row.areasCovered,
  }).pipe(Effect.orDie)

const toTestimonial = (row: typeof testimonials.$inferSelect) =>
  decodeStored(Testimonial, { table: "testimonials", rowId: row.id })({
    id: row.id,
    text: row.text,
    attribution: row.attribution,
    givenOn: row.givenOn,
    consentRecorded: row.consentRecorded,
    staffUserId: row.staffUserId,
  }).pipe(Effect.orDie)

const findBranch = Effect.fn("Settings.findBranch")(function* (
  actor: StaffActor,
  branchId: string,
) {
  const db = yield* Database
  const row = yield* db.query.branches
    .findFirst({ where: { id: branchId, organisationId: actor.organisationId } })
    .pipe(Effect.orDie)
  if (row === undefined) return yield* new NotFound({ entity: "branch", id: branchId })
  yield* requireBranchAccess(actor, branchId)
  return row
})

const requireStaffMember = Effect.fn("Settings.requireStaffMember")(function* (
  actor: StaffActor,
  userId: string,
) {
  const db = yield* Database
  const member = yield* db.query.staffMemberships
    .findFirst({ where: { userId, organisationId: actor.organisationId } })
    .pipe(Effect.orDie)
  if (member === undefined) return yield* new NotFound({ entity: "staff_member", id: userId })
})

export const settingsGetBranch = Effect.fn("Settings.getBranch")(function* (
  actor: StaffActor,
  branchId: string,
) {
  const row = yield* findBranch(actor, branchId)
  return yield* toBranchSettings(row)
})

export const settingsUpdateBranch = Effect.fn("Settings.updateBranch")(function* (
  actor: StaffActor,
  settings: BranchSettings,
) {
  yield* requireRole(actor, SETTINGS_ROLES)
  const row = yield* findBranch(actor, settings.branchId)
  const db = yield* Database
  const audit = yield* Audit
  const changes = {
    autoSendPreValuationPack: settings.autoSendPreValuationPack,
    proposalApproval: settings.proposalApproval,
    allowSelfApproval: settings.allowSelfApproval,
    loneWorkerChecksEnabled: settings.loneWorkerChecksEnabled,
    manualAmlFourEyes: settings.manualAmlFourEyes,
    minimumSalesFeePercent: settings.minimumSalesFeePercent,
    minimumLettingsFeePercent: settings.minimumLettingsFeePercent,
    senderName: settings.senderName,
    replyToEmail: settings.replyToEmail,
  }
  const [updated] = yield* db
    .insert(branches)
    .values({ ...row, ...changes })
    .onConflictDoUpdate({ target: branches.id, set: changes })
    .returning()
    .pipe(Effect.orDie)
  if (updated === undefined) return yield* new NotFound({ entity: "branch", id: settings.branchId })
  yield* audit.record({
    organisationId: actor.organisationId,
    actorUserId: actor.userId,
    entityType: "branch",
    entityId: updated.id,
    action: "branch.settings_updated",
  })
  return yield* toBranchSettings(updated)
})

export const settingsListPackTemplates = Effect.fn("Settings.listPackTemplates")(function* (
  actor: StaffActor,
) {
  const db = yield* Database
  const rows = yield* db.query.packTemplates
    .findMany({ where: { organisationId: actor.organisationId }, orderBy: { brandId: "asc" } })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, toPackTemplate)
})

export const settingsSavePackTemplate = Effect.fn("Settings.savePackTemplate")(function* (
  actor: StaffActor,
  template: PackTemplate,
) {
  yield* requireRole(actor, SETTINGS_ROLES)
  const db = yield* Database
  const ids = yield* Ids
  const brand = yield* db.query.brands
    .findFirst({ where: { id: template.brandId, organisationId: actor.organisationId } })
    .pipe(Effect.orDie)
  if (brand === undefined) return yield* new NotFound({ entity: "brand", id: template.brandId })

  const byId =
    template.id.length === 0
      ? undefined
      : yield* db.query.packTemplates.findFirst({ where: { id: template.id } }).pipe(Effect.orDie)
  if (byId !== undefined && byId.organisationId !== actor.organisationId) {
    return yield* new NotFound({ entity: "pack_template", id: template.id })
  }
  const byBrandType = yield* db.query.packTemplates
    .findFirst({ where: { brandId: template.brandId, valuationType: template.valuationType } })
    .pipe(Effect.orDie)
  if (byId !== undefined && byBrandType !== undefined && byBrandType.id !== byId.id) {
    return yield* new NotFound({ entity: "pack_template", id: template.id })
  }
  const id =
    byId?.id ??
    byBrandType?.id ??
    (template.id.length > 0 ? template.id : yield* ids.make("packTemplate"))
  const values = {
    brandId: template.brandId,
    valuationType: template.valuationType,
    blockOrder: [...template.blockOrder],
    disabledBlocks: [...template.disabledBlocks],
    introCopy: template.introCopy,
    marketingCopy: template.marketingCopy,
    managementCopy: template.managementCopy,
    nextStepsCopy: template.nextStepsCopy,
    showIndicativeRange: template.showIndicativeRange,
  }
  const [saved] = yield* db
    .insert(packTemplates)
    .values({ id, organisationId: actor.organisationId, ...values })
    .onConflictDoUpdate({ target: packTemplates.id, set: values })
    .returning()
    .pipe(Effect.orDie)
  if (saved === undefined) return yield* new NotFound({ entity: "pack_template", id })
  return yield* toPackTemplate(saved)
})

export const settingsListValuerProfiles = Effect.fn("Settings.listValuerProfiles")(function* (
  actor: StaffActor,
) {
  const db = yield* Database
  const rows = yield* db.query.valuerProfiles
    .findMany({
      where: { organisationId: actor.organisationId },
      orderBy: { displayName: "asc" },
    })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, toValuerProfile)
})

export const settingsSaveValuerProfile = Effect.fn("Settings.saveValuerProfile")(function* (
  actor: StaffActor,
  profile: ValuerProfile,
) {
  if (profile.userId !== actor.userId) yield* requireRole(actor, SETTINGS_ROLES)
  yield* requireStaffMember(actor, profile.userId)
  const db = yield* Database
  const existing = yield* db.query.valuerProfiles
    .findFirst({ where: { userId: profile.userId } })
    .pipe(Effect.orDie)
  if (existing !== undefined && existing.organisationId !== actor.organisationId) {
    return yield* new NotFound({ entity: "valuer_profile", id: profile.userId })
  }
  const values = {
    displayName: profile.displayName,
    photoUrl: profile.photoUrl,
    bio: profile.bio,
    qualifications: [...profile.qualifications],
    languages: [...profile.languages],
    yearsInArea: profile.yearsInArea,
    areasCovered: [...profile.areasCovered],
  }
  const [saved] = yield* db
    .insert(valuerProfiles)
    .values({ userId: profile.userId, organisationId: actor.organisationId, ...values })
    .onConflictDoUpdate({ target: valuerProfiles.userId, set: values })
    .returning()
    .pipe(Effect.orDie)
  if (saved === undefined)
    return yield* new NotFound({ entity: "valuer_profile", id: profile.userId })
  return yield* toValuerProfile(saved)
})

export const settingsListTestimonials = Effect.fn("Settings.listTestimonials")(function* (
  actor: StaffActor,
) {
  const db = yield* Database
  const rows = yield* db.query.testimonials
    .findMany({ where: { organisationId: actor.organisationId }, orderBy: { givenOn: "desc" } })
    .pipe(Effect.orDie)
  return yield* Effect.forEach(rows, toTestimonial)
})

export const settingsSaveTestimonial = Effect.fn("Settings.saveTestimonial")(function* (
  actor: StaffActor,
  testimonial: Testimonial,
) {
  yield* requireRole(actor, SETTINGS_ROLES)
  if (testimonial.staffUserId !== null) yield* requireStaffMember(actor, testimonial.staffUserId)
  const db = yield* Database
  const ids = yield* Ids
  const existing =
    testimonial.id.length === 0
      ? undefined
      : yield* db.query.testimonials.findFirst({ where: { id: testimonial.id } }).pipe(Effect.orDie)
  if (existing !== undefined && existing.organisationId !== actor.organisationId) {
    return yield* new NotFound({ entity: "testimonial", id: testimonial.id })
  }
  const id =
    existing?.id ?? (testimonial.id.length > 0 ? testimonial.id : yield* ids.make("testimonial"))
  const values = {
    text: testimonial.text,
    attribution: testimonial.attribution,
    givenOn: testimonial.givenOn,
    consentRecorded: testimonial.consentRecorded,
    staffUserId: testimonial.staffUserId,
  }
  const [saved] = yield* db
    .insert(testimonials)
    .values({ id, organisationId: actor.organisationId, ...values })
    .onConflictDoUpdate({ target: testimonials.id, set: values })
    .returning()
    .pipe(Effect.orDie)
  if (saved === undefined) return yield* new NotFound({ entity: "testimonial", id })
  return yield* toTestimonial(saved)
})
