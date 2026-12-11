import { Effect, Option } from "effect"

import {
  type AuthenticatedUser,
  Conflict,
  NotFound,
  type PackBlockKey,
  type StaffActor,
  type StaffPermission,
  type ValuationType,
  Workspace,
} from "@proply/contracts/appraisal"
import {
  branches,
  brands,
  Database,
  organisations,
  packTemplates,
  staffMemberships,
  valuerProfiles,
} from "@proply/db"

import { Audit } from "../../platform/audit"
import { Ids } from "../../platform/ids"
import { Memberships } from "../../platform/session"
import { decodeStored } from "../../platform/stored"
import { Transaction } from "../../platform/transaction"

export interface WorkspaceBootstrapInput {
  readonly organisationName: string
  readonly branchName: string
  readonly brandName: string
  readonly branchPhone: string | null
  readonly branchEmail: string | null
}

type SignedInUser = AuthenticatedUser["Service"]

const BOOTSTRAP_ROLE = "admin"
const BOOTSTRAP_PERMISSIONS: ReadonlyArray<StaffPermission> = [
  "nominated_officer",
  "approve_proposals",
]

export const DEFAULT_BLOCK_ORDER: ReadonlyArray<PackBlockKey> = [
  "appointment",
  "valuer",
  "track_record",
  "local_market",
  "what_we_know",
  "how_we_market",
  "help_us_prepare",
  "next_steps",
]

interface TemplateCopy {
  readonly introCopy: string
  readonly marketingCopy: string
  readonly managementCopy: string
  readonly nextStepsCopy: string
}

const NEXT_STEPS =
  "At the visit we look around, ask about your plans and answer your questions. Your written proposal follows after the visit. There is no obligation."

export const DEFAULT_TEMPLATE_COPY: { readonly [K in ValuationType]: TemplateCopy } = {
  sales: {
    introCopy:
      "Thank you for booking a valuation. This page tells you what to expect and helps us prepare for the visit.",
    marketingCopy:
      "We market your home on the main property portals and our website, with professional photos and a floor plan. You get feedback after every viewing.",
    managementCopy: "If you decide to let instead of sell, we can manage that too.",
    nextStepsCopy: NEXT_STEPS,
  },
  lettings: {
    introCopy:
      "Thank you for booking a rental valuation. This page tells you what to expect and helps us prepare for the visit.",
    marketingCopy:
      "We advertise your property on the main portals and our website, and we reference every applicant before a tenancy starts.",
    managementCopy:
      "Choose let only, rent collection or full management. With full management we handle repairs, inspections, safety certificates and deposits.",
    nextStepsCopy: NEXT_STEPS,
  },
  sales_and_lettings: {
    introCopy:
      "Thank you for booking a valuation. We will give you a sale figure and a rental figure so you can compare both options.",
    marketingCopy:
      "We market homes for sale and to let on the main portals and our website, with professional photos and a floor plan.",
    managementCopy:
      "If you let, choose let only, rent collection or full management. With full management we handle repairs, inspections, safety certificates and deposits.",
    nextStepsCopy: NEXT_STEPS,
  },
}

const VALUATION_TYPES: ReadonlyArray<ValuationType> = ["sales", "lettings", "sales_and_lettings"]

export const loadWorkspace = Effect.fn("Workspace.load")(function* (
  organisationId: string,
  userId: string,
) {
  const db = yield* Database
  const organisation = yield* db.query.organisations
    .findFirst({ where: { id: organisationId } })
    .pipe(Effect.orDie)
  if (organisation === undefined) {
    return yield* new NotFound({ entity: "organisation", id: organisationId })
  }
  const [branchRows, brandRows, memberRows] = yield* Effect.all(
    [
      db.query.branches.findMany({ where: { organisationId }, orderBy: { createdAt: "asc" } }),
      db.query.brands.findMany({ where: { organisationId }, orderBy: { createdAt: "asc" } }),
      db.query.staffMemberships.findMany({
        where: { organisationId },
        orderBy: { createdAt: "asc" },
      }),
    ],
    { concurrency: "unbounded" },
  ).pipe(Effect.orDie)
  const userIds = memberRows.map((member) => member.userId)
  const userRows =
    userIds.length === 0
      ? []
      : yield* db.query.user.findMany({ where: { id: { in: userIds } } }).pipe(Effect.orDie)
  const usersById = new Map(userRows.map((row) => [row.id, row]))
  const staff = memberRows.map((member) => ({
    userId: member.userId,
    name: usersById.get(member.userId)?.name ?? "",
    email: usersById.get(member.userId)?.email ?? "",
    role: member.role,
    branchIds: member.branchIds,
    permissions: member.permissions,
  }))
  const me = staff.find((member) => member.userId === userId)
  if (me === undefined) return yield* new NotFound({ entity: "staff_membership", id: userId })
  return yield* decodeStored(Workspace, { table: "organisations", rowId: organisationId })({
    organisationId: organisation.id,
    organisationName: organisation.name,
    me,
    branches: branchRows.map((row) => ({ id: row.id, name: row.name })),
    brands: brandRows.map((row) => ({ id: row.id, name: row.name })),
    staff,
  }).pipe(Effect.orDie)
})

export const workspaceStatus = Effect.fn("Workspace.status")(function* (user: SignedInUser) {
  const memberships = yield* Memberships
  const membership = yield* memberships.forUser(user.userId)
  return { hasWorkspace: Option.isSome(membership) }
})

export const workspaceGet = Effect.fn("Workspace.get")(function* (actor: StaffActor) {
  return yield* loadWorkspace(actor.organisationId, actor.userId)
})

export const workspaceBootstrap = Effect.fn("Workspace.bootstrap")(function* (
  user: SignedInUser,
  input: WorkspaceBootstrapInput,
) {
  const db = yield* Database
  const ids = yield* Ids
  const audit = yield* Audit
  const transaction = yield* Transaction
  const sql = db.$client

  const organisationId = yield* transaction.run(
    Effect.gen(function* () {
      yield* sql`SELECT pg_advisory_xact_lock(hashtext(${user.userId}))`.pipe(Effect.orDie)
      const existing = yield* db.query.staffMemberships
        .findFirst({ where: { userId: user.userId } })
        .pipe(Effect.orDie)
      if (existing !== undefined) {
        return yield* new Conflict({
          code: "WORKSPACE_EXISTS",
          message: "You already belong to a workspace.",
          existingId: existing.organisationId,
        })
      }

      const orgId = yield* ids.make("organisation")
      const branchId = yield* ids.make("branch")
      const brandId = yield* ids.make("brand")

      yield* db
        .insert(organisations)
        .values({ id: orgId, name: input.organisationName })
        .pipe(Effect.orDie)
      yield* db
        .insert(branches)
        .values({
          id: branchId,
          organisationId: orgId,
          name: input.branchName,
          phone: input.branchPhone,
          email: input.branchEmail,
          senderName: input.brandName,
          replyToEmail: input.branchEmail,
        })
        .pipe(Effect.orDie)
      yield* db
        .insert(brands)
        .values({ id: brandId, organisationId: orgId, name: input.brandName })
        .pipe(Effect.orDie)
      yield* db
        .insert(staffMemberships)
        .values({
          userId: user.userId,
          organisationId: orgId,
          role: BOOTSTRAP_ROLE,
          branchIds: [branchId],
          permissions: [...BOOTSTRAP_PERMISSIONS],
        })
        .pipe(Effect.orDie)

      const templates = yield* Effect.forEach(VALUATION_TYPES, (valuationType) =>
        Effect.map(ids.make("packTemplate"), (id) => ({
          id,
          organisationId: orgId,
          brandId,
          valuationType,
          blockOrder: [...DEFAULT_BLOCK_ORDER],
          disabledBlocks: [],
          showIndicativeRange: false,
          ...DEFAULT_TEMPLATE_COPY[valuationType],
        })),
      )
      yield* db.insert(packTemplates).values(templates).pipe(Effect.orDie)

      yield* db
        .insert(valuerProfiles)
        .values({ userId: user.userId, organisationId: orgId, displayName: user.name })
        .onConflictDoNothing({ target: valuerProfiles.userId })
        .pipe(Effect.orDie)

      yield* audit.record({
        organisationId: orgId,
        actorUserId: user.userId,
        entityType: "organisation",
        entityId: orgId,
        action: "workspace.bootstrapped",
      })
      return orgId
    }),
  )

  return yield* loadWorkspace(organisationId, user.userId)
})
