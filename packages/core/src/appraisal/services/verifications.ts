import { Effect, Result, Schema } from "effect"
import { Headers } from "effect/http"

import {
  type DeliveryChannel,
  Forbidden,
  IdentityOutcome,
  NotFound,
  ProviderUnavailable,
  SanctionsOutcome,
  type StaffActor,
  VerificationProviderName,
  VerificationStatus,
  type VerificationSubjectRole,
  VerificationUse,
} from "@proply/contracts/appraisal"
import { and, Database, eq, inArray, isNotNull, lt, lte, ne, verifications } from "@proply/db"

import { toProviderUnavailable } from "../../integrations/errors"
import {
  type ProviderDecision,
  VerificationProviders,
  type VerificationOutcome,
} from "../../integrations/verification"
import { Audit } from "../../platform/audit"
import { Ids } from "../../platform/ids"
import { hasPermission, requirePermission, requireRole } from "../../platform/policy"
import { decodeStored } from "../../platform/stored"
import { Tasks } from "../../platform/tasks"
import { now } from "../../platform/time"
import { Transaction } from "../../platform/transaction"
import { JOBS, VERIFICATION } from "../config"
import {
  addMs,
  londonDate,
  ownersCleared,
  providerAllowedFor,
  resolveVerification,
  type ResolveAction,
  verificationReminderDue,
  verificationStatusFor,
} from "../domain"
import { preconditionFailed } from "../domain/failures"
import {
  addNote,
  declineInstruction,
  emitEvent,
  emitRestricted,
  findInstructionRow,
  instructionsForParty,
  instructionSubjects,
  type InstructionRow,
  placeHold,
  recalculateForParty,
  requireInstructionRow,
  requireOpenInstruction,
  verificationOf,
} from "./instruction-state"
import { publicLinks, queueMessages, verificationWebhookUrl } from "./messages"

type VerificationRow = typeof verifications.$inferSelect

const OWNER_AML: VerificationUse = "owner_aml"
const FIRST_ATTEMPT = 1
const SYSTEM_ACTOR = "system"
const MANAGER_ROLES = ["manager", "admin"] as const

const OPEN_STATUSES: ReadonlyArray<VerificationStatus> = [
  "pending",
  "in_progress",
  "refer",
  "edd_required",
  "sanctions_review",
]
const AWAITING_PROVIDER: ReadonlyArray<VerificationStatus> = ["pending", "in_progress"]
const CLEARED: ReadonlyArray<VerificationStatus> = ["passed", "manual_override"]

const LINK_MESSAGE = {
  subject: "Confirm your identity",
  body: (url: string) =>
    `We are required to confirm the identity of everyone we act for. Please complete the check using this secure link: ${url}`,
  reminderSubject: "Reminder: confirm your identity",
  reminderBody: (url: string) =>
    `A reminder to complete your identity check using this secure link: ${url}`,
} as const

const StoredVerification = Schema.Struct({
  status: VerificationStatus,
  identity: IdentityOutcome,
  sanctions: SanctionsOutcome,
  provider: VerificationProviderName,
  use: VerificationUse,
})
type StoredVerification = typeof StoredVerification.Type

const typedOf = (row: VerificationRow): Effect.Effect<StoredVerification> =>
  decodeStored(StoredVerification, { table: "verifications", rowId: row.id })({
    status: row.status,
    identity: row.identity,
    sanctions: row.sanctions,
    provider: row.provider,
    use: row.use,
  }).pipe(Effect.orDie)

const passedExpiry = (at: Date) => londonDate(addMs(at, VERIFICATION.passedValidityMs))

export const findVerificationRow = Effect.fn("Verifications.findRow")(function* (
  organisationId: string,
  verificationId: string,
) {
  const db = yield* Database
  const row = yield* db.query.verifications
    .findFirst({ where: { id: verificationId, organisationId } })
    .pipe(Effect.orDie)
  if (row === undefined) return yield* new NotFound({ entity: "verification", id: verificationId })
  return row
})

export const requireVerificationAccess = Effect.fn("Verifications.requireAccess")(function* (
  actor: StaffActor,
  verificationId: string,
) {
  const row = yield* findVerificationRow(actor.organisationId, verificationId)
  const instruction =
    row.instructionId === null ? null : yield* requireInstructionRow(actor, row.instructionId)
  return { row, instruction }
})

const partyFor = Effect.fn("Verifications.partyFor")(function* (
  organisationId: string,
  partyId: string,
) {
  const db = yield* Database
  const party = yield* db.query.parties
    .findFirst({ where: { id: partyId, organisationId } })
    .pipe(Effect.orDie)
  if (party === undefined) return yield* new NotFound({ entity: "party", id: partyId })
  return party
})

export const toVerification = Effect.fn("Verifications.toVerification")(function* (
  row: VerificationRow,
  revealRestricted: boolean,
) {
  const party = yield* partyFor(row.organisationId, row.partyId).pipe(Effect.orDie)
  return yield* verificationOf(row, party.displayName, revealRestricted)
})

interface SessionSubject {
  readonly partyId: string
  readonly displayName: string
  readonly email: string | null
  readonly phone: string | null
}

const openSession = Effect.fn("Verifications.openSession")(function* (
  requested: VerificationProviderName | null,
  verificationId: string,
  attempt: number,
  subject: SessionSubject,
) {
  const providers = yield* VerificationProviders
  const name = requested ?? providers.defaultProvider
  if (!providerAllowedFor(name, OWNER_AML)) {
    return yield* new ProviderUnavailable({ provider: name, reason: "not_certified" })
  }
  const adapter = yield* providers.forUse(OWNER_AML, name)
  const links = yield* publicLinks
  return yield* adapter
    .createSession({
      verificationId,
      attempt,
      use: OWNER_AML,
      fullName: subject.displayName,
      email: subject.email,
      callbackUrl: verificationWebhookUrl(links, adapter.name),
      returnUrl: null,
    })
    .pipe(Effect.mapError(toProviderUnavailable))
})

const verificationTask = Effect.fn("Verifications.task")(function* (input: {
  readonly row: VerificationRow
  readonly instruction: InstructionRow | null
  readonly title: string
  readonly detail: string | null
  readonly dueAt: Date
  readonly urgent: boolean
  readonly assigneeUserId: string | null
  readonly dedupeKey: string
}) {
  const tasks = yield* Tasks
  yield* tasks.create({
    organisationId: input.row.organisationId,
    branchId: input.instruction?.branchId ?? null,
    kind: "verification_chase",
    title: input.title,
    detail: input.detail,
    dueAt: input.dueAt,
    urgent: input.urgent,
    assigneeUserId: input.assigneeUserId,
    valuationId: null,
    instructionId: input.row.instructionId,
    legKind: null,
    dedupeKey: input.dedupeKey,
  })
})

const queueLink = (
  row: VerificationRow,
  subject: SessionSubject,
  channels: ReadonlyArray<DeliveryChannel>,
  reminder: boolean,
) =>
  row.linkUrl === null
    ? Effect.succeed(0)
    : queueMessages([subject], channels, {
        organisationId: row.organisationId,
        template: reminder ? "verification_reminder" : "verification_link",
        subject: reminder ? LINK_MESSAGE.reminderSubject : LINK_MESSAGE.subject,
        body: reminder ? LINK_MESSAGE.reminderBody(row.linkUrl) : LINK_MESSAGE.body(row.linkUrl),
        relatedEntity: "verification",
        relatedId: row.id,
      })

const createVerification = Effect.fn("Verifications.create")(function* (input: {
  readonly instruction: InstructionRow
  readonly subject: SessionSubject
  readonly subjectRole: VerificationSubjectRole
  readonly provider: VerificationProviderName | null
  readonly channels: ReadonlyArray<DeliveryChannel>
  readonly actorUserId: string | null
}) {
  const ids = yield* Ids
  const db = yield* Database
  const audit = yield* Audit
  const transaction = yield* Transaction
  const id = yield* ids.make("verification")
  const session = yield* openSession(input.provider, id, FIRST_ATTEMPT, input.subject)
  const at = yield* now
  return yield* transaction.run(
    Effect.gen(function* () {
      const [row] = yield* db
        .insert(verifications)
        .values({
          id,
          organisationId: input.instruction.organisationId,
          partyId: input.subject.partyId,
          subjectRole: input.subjectRole,
          instructionId: input.instruction.id,
          use: OWNER_AML,
          provider: session.provider,
          status: "pending",
          providerSessionId: session.providerReference,
          linkUrl: session.url,
          linkExpiresAt: session.url === null ? null : addMs(at, VERIFICATION.linkTtlMs),
        })
        .returning()
        .pipe(Effect.orDie)
      if (row === undefined) return yield* Effect.die("Verification insert returned no row")
      if (session.provider === "manual") {
        yield* verificationTask({
          row,
          instruction: input.instruction,
          title: `Record the identity check for ${input.subject.displayName}`,
          detail: null,
          dueAt: at,
          urgent: false,
          assigneeUserId: input.actorUserId,
          dedupeKey: `verification:${row.id}:manual:${row.attempts}`,
        })
      } else {
        yield* queueLink(row, input.subject, input.channels, false)
      }
      yield* emitEvent(
        row.organisationId,
        input.instruction.branchId,
        "verification",
        row.id,
        "verification.requested",
      )
      yield* audit.record({
        organisationId: row.organisationId,
        actorUserId: input.actorUserId,
        entityType: "verification",
        entityId: row.id,
        action: "verification.requested",
        detail: session.provider,
      })
      return row
    }),
  )
})

export const verificationRequest = Effect.fn("Verifications.request")(function* (
  actor: StaffActor,
  input: {
    readonly instructionId: string
    readonly partyId: string
    readonly subjectRole: VerificationSubjectRole
    readonly provider?: VerificationProviderName
    readonly channels: ReadonlyArray<DeliveryChannel>
  },
) {
  const db = yield* Database
  const instruction = yield* requireInstructionRow(actor, input.instructionId)
  yield* requireOpenInstruction(instruction)
  const party = yield* partyFor(actor.organisationId, input.partyId)
  if (party.kind !== "person") {
    return yield* preconditionFailed(
      "INVALID_TRANSITION",
      "Checks run on people. Add the company's directors and beneficial owners instead.",
    )
  }
  const subjects = yield* instructionSubjects(instruction)
  const linked = [...subjects.owners, ...subjects.required].some(
    (subject) => subject.partyId === party.id,
  )
  if (!linked) {
    return yield* preconditionFailed(
      "INVALID_TRANSITION",
      "This person is not linked to the instruction.",
    )
  }
  const open = yield* db.query.verifications
    .findFirst({
      where: {
        organisationId: actor.organisationId,
        instructionId: instruction.id,
        partyId: party.id,
        status: { in: [...OPEN_STATUSES] },
      },
    })
    .pipe(Effect.orDie)
  if (open !== undefined) {
    return yield* preconditionFailed(
      "INVALID_TRANSITION",
      "A check is already open for this person.",
    )
  }
  const row = yield* createVerification({
    instruction,
    subject: {
      partyId: party.id,
      displayName: party.displayName,
      email: party.email,
      phone: party.phone,
    },
    subjectRole: input.subjectRole,
    provider: input.provider ?? null,
    channels: input.channels,
    actorUserId: actor.userId,
  })
  return yield* verificationOf(row, party.displayName, hasPermission(actor, "nominated_officer"))
})

export const verificationList = Effect.fn("Verifications.list")(function* (
  actor: StaffActor,
  instructionId: string,
) {
  const db = yield* Database
  const instruction = yield* requireInstructionRow(actor, instructionId)
  const rows = yield* db.query.verifications
    .findMany({
      where: {
        organisationId: actor.organisationId,
        instructionId: instruction.id,
        use: { ne: "buyer_aml" },
      },
      orderBy: { createdAt: "asc" },
    })
    .pipe(Effect.orDie)
  const reveal = hasPermission(actor, "nominated_officer")
  return yield* Effect.forEach(rows, (row) => toVerification(row, reveal))
})

export const startRequiredVerifications = Effect.fn("Verifications.startRequired")(function* (
  instruction: InstructionRow,
  actorUserId: string | null,
) {
  const db = yield* Database
  const at = yield* now
  const subjects = yield* instructionSubjects(instruction)
  const partyIds = subjects.required.map((subject) => subject.partyId)
  if (partyIds.length === 0) return 0
  const rows = yield* db.query.verifications
    .findMany({
      where: {
        organisationId: instruction.organisationId,
        partyId: { in: partyIds },
        use: OWNER_AML,
      },
    })
    .pipe(Effect.orDie)
  const typed = yield* Effect.forEach(rows, (row) =>
    Effect.map(typedOf(row), (stored) => ({
      row,
      partyId: row.partyId,
      status: stored.status,
      expiresOn: row.expiresOn,
    })),
  )
  let started = 0
  for (const subject of subjects.required) {
    const cleared = ownersCleared([subject], typed, londonDate(at)).cleared
    const open = typed.some(
      (check) =>
        check.partyId === subject.partyId &&
        check.row.instructionId === instruction.id &&
        OPEN_STATUSES.includes(check.status),
    )
    if (cleared || open) continue
    const request = (provider: VerificationProviderName | null) =>
      createVerification({
        instruction,
        subject,
        subjectRole: subject.role,
        provider,
        channels: ["email"],
        actorUserId,
      })
    yield* request(null).pipe(
      Effect.catchTag("ProviderUnavailable", (error) =>
        Effect.logWarning("Falling back to a manual identity check", error.provider).pipe(
          Effect.andThen(request("manual")),
        ),
      ),
      Effect.orDie,
    )
    started += 1
  }
  return started
})

const confirmSanctionsMatch = Effect.fn("Verifications.confirmSanctionsMatch")(function* (
  row: VerificationRow,
  instruction: InstructionRow | null,
  actorUserId: string | null,
) {
  if (instruction !== null && row.use !== "buyer_aml")
    yield* declineInstruction(instruction, actorUserId)
  const others = yield* instructionsForParty(row.organisationId, row.partyId)
  const db = yield* Database
  for (const other of others) {
    if (other.id === instruction?.id) continue
    const holds = yield* db.query.complianceHolds
      .findMany({
        where: { organisationId: other.organisationId, instructionId: other.id, status: "active" },
      })
      .pipe(Effect.orDie)
    if (holds.length > 0) continue
    yield* placeHold(
      other,
      actorUserId ?? SYSTEM_ACTOR,
      "Sanctions match confirmed for a person linked to this instruction.",
    )
  }
})

const announceOutcome = Effect.fn("Verifications.announceOutcome")(function* (
  row: VerificationRow,
  actorUserId: string | null,
) {
  const audit = yield* Audit
  const at = yield* now
  const typed = yield* typedOf(row)
  const instruction =
    row.instructionId === null
      ? null
      : yield* findInstructionRow(row.organisationId, row.instructionId).pipe(Effect.orDie)
  const branchId = instruction?.branchId ?? null
  const party = yield* partyFor(row.organisationId, row.partyId).pipe(Effect.orDie)
  const restricted = typed.sanctions === "possible_match" || typed.sanctions === "confirmed_match"
  yield* audit.record({
    organisationId: row.organisationId,
    actorUserId,
    entityType: "verification",
    entityId: row.id,
    action: restricted ? "compliance.sanctions_outcome" : `verification.${typed.status}`,
    detail: restricted ? typed.sanctions : null,
    restricted,
  })
  switch (typed.status) {
    case "passed":
    case "manual_override":
      yield* emitEvent(
        row.organisationId,
        branchId,
        "verification",
        row.id,
        "verification.completed",
      )
      break
    case "edd_required":
      yield* emitEvent(row.organisationId, branchId, "verification", row.id, "verification.updated")
      yield* verificationTask({
        row,
        instruction,
        title: `Enhanced due diligence for ${party.displayName}`,
        detail: "Collect source of funds and wealth evidence, then approve or reject.",
        dueAt: at,
        urgent: false,
        assigneeUserId: null,
        dedupeKey: `verification:${row.id}:edd:${row.attempts}`,
      })
      break
    case "refer":
      yield* emitEvent(
        row.organisationId,
        branchId,
        "verification",
        row.id,
        "verification.referred",
      )
      yield* verificationTask({
        row,
        instruction,
        title: `Ask ${party.displayName} for more documents or a retry`,
        detail: null,
        dueAt: addMs(at, VERIFICATION.referResponseMs),
        urgent: false,
        assigneeUserId: null,
        dedupeKey: `verification:${row.id}:refer:${row.attempts}`,
      })
      break
    case "sanctions_review":
      yield* emitRestricted(
        row.organisationId,
        branchId,
        "verification",
        row.id,
        "compliance.sanctions_review_required",
      )
      break
    case "failed":
      if (typed.sanctions === "confirmed_match") {
        yield* emitRestricted(
          row.organisationId,
          branchId,
          "verification",
          row.id,
          "compliance.sanctions_match_confirmed",
        )
        yield* confirmSanctionsMatch(row, instruction, actorUserId)
      } else {
        yield* emitEvent(
          row.organisationId,
          branchId,
          "verification",
          row.id,
          "verification.failed",
        )
        yield* verificationTask({
          row,
          instruction,
          title: `Decide on the identity check for ${party.displayName}`,
          detail: null,
          dueAt: at,
          urgent: false,
          assigneeUserId: null,
          dedupeKey: `verification:${row.id}:failed:${row.attempts}`,
        })
      }
      break
    default:
      yield* emitEvent(row.organisationId, branchId, "verification", row.id, "verification.updated")
  }
  yield* recalculateForParty(row.organisationId, row.partyId, actorUserId)
})

export interface RecordedOutcome {
  readonly identity: VerificationOutcome["identity"]
  readonly sanctions: VerificationOutcome["sanctions"]
  readonly pepFlag: boolean
  readonly summary: string | null
}

export const applyOutcome = Effect.fn("Verifications.applyOutcome")(function* (
  row: VerificationRow,
  outcome: RecordedOutcome,
  actorUserId: string | null,
  extra: { readonly recordedByUserId?: string; readonly confirmedByUserId?: string } = {},
) {
  const db = yield* Database
  const at = yield* now
  const status = verificationStatusFor(outcome)
  const decided = status !== "pending" && status !== "in_progress"
  const [updated] = yield* db
    .update(verifications)
    .set({
      status,
      identity: outcome.identity,
      sanctions: outcome.sanctions,
      pepFlag: outcome.pepFlag,
      completedAt: decided ? at : null,
      expiresOn: status === "passed" ? passedExpiry(at) : null,
      providerSummary: outcome.summary ?? row.providerSummary,
      ...extra,
    })
    .where(eq(verifications.id, row.id))
    .returning()
    .pipe(Effect.orDie)
  if (updated === undefined) return yield* new NotFound({ entity: "verification", id: row.id })
  yield* announceOutcome(updated, actorUserId)
  return updated
})

export const verificationRecordManual = Effect.fn("Verifications.recordManual")(function* (
  actor: StaffActor,
  input: {
    readonly verificationId: string
    readonly identity: VerificationOutcome["identity"]
    readonly sanctions: VerificationOutcome["sanctions"]
    readonly pepFlag: boolean
    readonly evidenceNote: string
  },
) {
  const db = yield* Database
  const audit = yield* Audit
  const transaction = yield* Transaction
  const updated = yield* transaction.run(
    Effect.gen(function* () {
      const { row, instruction } = yield* requireVerificationAccess(actor, input.verificationId)
      const typed = yield* typedOf(row)
      if (typed.provider !== "manual") {
        return yield* preconditionFailed(
          "INVALID_TRANSITION",
          "Only manual checks can be recorded by hand.",
        )
      }
      if (!AWAITING_PROVIDER.includes(typed.status)) {
        return yield* preconditionFailed("INVALID_TRANSITION", "This check already has a result.", [
          typed.status,
        ])
      }
      const branch =
        instruction === null
          ? undefined
          : yield* db.query.branches
              .findFirst({ where: { id: instruction.branchId } })
              .pipe(Effect.orDie)
      const fourEyes = branch?.manualAmlFourEyes ?? false
      const restricted = input.sanctions !== "clear" && input.sanctions !== "pending"
      const outcome: RecordedOutcome = {
        identity: input.identity,
        sanctions: input.sanctions,
        pepFlag: input.pepFlag,
        summary: input.evidenceNote,
      }
      yield* addNote({
        organisationId: row.organisationId,
        entityType: "verification",
        entityId: row.id,
        kind: "verification_evidence",
        body: input.evidenceNote,
        restricted,
        authorUserId: actor.userId,
      })
      if (fourEyes && row.recordedByUserId === null) {
        const [first] = yield* db
          .update(verifications)
          .set({
            status: "in_progress",
            identity: input.identity,
            sanctions: input.sanctions,
            pepFlag: input.pepFlag,
            recordedByUserId: actor.userId,
            providerSummary: input.evidenceNote,
          })
          .where(eq(verifications.id, row.id))
          .returning()
          .pipe(Effect.orDie)
        if (first === undefined) return yield* new NotFound({ entity: "verification", id: row.id })
        yield* audit.record({
          organisationId: row.organisationId,
          actorUserId: actor.userId,
          entityType: "verification",
          entityId: row.id,
          action: "verification.recorded_for_confirmation",
          restricted,
        })
        yield* emitEvent(
          row.organisationId,
          instruction?.branchId ?? null,
          "verification",
          row.id,
          "verification.updated",
        )
        return first
      }
      if (fourEyes) {
        if (row.recordedByUserId === actor.userId) {
          return yield* new Forbidden({
            reason: "A second member of staff must confirm this check.",
          })
        }
        const matches =
          row.identity === input.identity &&
          row.sanctions === input.sanctions &&
          row.pepFlag === input.pepFlag
        if (!matches) {
          return yield* preconditionFailed(
            "INVALID_TRANSITION",
            "This result does not match the first recording.",
          )
        }
        return yield* applyOutcome(row, outcome, actor.userId, { confirmedByUserId: actor.userId })
      }
      return yield* applyOutcome(row, outcome, actor.userId, { recordedByUserId: actor.userId })
    }),
  )
  return yield* toVerification(updated, hasPermission(actor, "nominated_officer"))
})

export const verificationResolve = Effect.fn("Verifications.resolve")(function* (
  actor: StaffActor,
  input: { readonly verificationId: string; readonly action: ResolveAction; readonly note: string },
) {
  const db = yield* Database
  const audit = yield* Audit
  const transaction = yield* Transaction
  const { row, instruction } = yield* requireVerificationAccess(actor, input.verificationId)
  const typed = yield* typedOf(row)
  if (input.action !== "retry") yield* requireRole(actor, MANAGER_ROLES)
  if (typed.status === "sanctions_review") yield* requirePermission(actor, "nominated_officer")
  const next = yield* resolveVerification(typed.status, input.action, row.attempts, {
    identity: typed.identity,
    sanctions: typed.sanctions,
  })
  const party = yield* partyFor(row.organisationId, row.partyId)
  const restricted = typed.sanctions === "possible_match" || typed.sanctions === "confirmed_match"
  const subject: SessionSubject = {
    partyId: party.id,
    displayName: party.displayName,
    email: party.email,
    phone: party.phone,
  }
  const session =
    input.action === "retry"
      ? yield* openSession(typed.provider, row.id, row.attempts + 1, subject)
      : null
  const updated = yield* transaction.run(
    Effect.gen(function* () {
      const at = yield* now
      yield* addNote({
        organisationId: row.organisationId,
        entityType: "verification",
        entityId: row.id,
        kind: "verification_decision",
        body: input.note,
        restricted,
        authorUserId: actor.userId,
      })
      yield* audit.record({
        organisationId: row.organisationId,
        actorUserId: actor.userId,
        entityType: "verification",
        entityId: row.id,
        action: `verification.${input.action}`,
        restricted,
      })
      if (session !== null) {
        const [retried] = yield* db
          .update(verifications)
          .set({
            status: next,
            identity: "pending",
            sanctions: "pending",
            pepFlag: false,
            attempts: row.attempts + 1,
            providerSessionId: session.providerReference,
            linkUrl: session.url,
            linkExpiresAt: session.url === null ? null : addMs(at, VERIFICATION.linkTtlMs),
            remindersSent: 0,
            completedAt: null,
            expiresOn: null,
            recordedByUserId: null,
            confirmedByUserId: null,
          })
          .where(eq(verifications.id, row.id))
          .returning()
          .pipe(Effect.orDie)
        if (retried === undefined)
          return yield* new NotFound({ entity: "verification", id: row.id })
        if (session.provider === "manual") {
          yield* verificationTask({
            row: retried,
            instruction,
            title: `Record the identity check for ${party.displayName}`,
            detail: null,
            dueAt: at,
            urgent: false,
            assigneeUserId: actor.userId,
            dedupeKey: `verification:${row.id}:manual:${retried.attempts}`,
          })
        } else {
          yield* queueLink(retried, subject, ["email"], false)
        }
        yield* emitEvent(
          row.organisationId,
          instruction?.branchId ?? null,
          "verification",
          row.id,
          "verification.requested",
        )
        return retried
      }
      const cleared = CLEARED.includes(next)
      const [resolved] = yield* db
        .update(verifications)
        .set({
          status: next,
          completedAt: at,
          expiresOn: cleared ? passedExpiry(at) : null,
          overrideReason: input.action === "manual_override" ? input.note : row.overrideReason,
          confirmedByUserId: actor.userId,
        })
        .where(eq(verifications.id, row.id))
        .returning()
        .pipe(Effect.orDie)
      if (resolved === undefined) return yield* new NotFound({ entity: "verification", id: row.id })
      if (next === "failed") {
        yield* emitEvent(
          row.organisationId,
          instruction?.branchId ?? null,
          "verification",
          row.id,
          "verification.failed",
        )
        if (instruction !== null && row.use !== "buyer_aml")
          yield* declineInstruction(instruction, actor.userId)
      } else {
        yield* emitEvent(
          row.organisationId,
          instruction?.branchId ?? null,
          "verification",
          row.id,
          "verification.completed",
        )
      }
      yield* recalculateForParty(row.organisationId, row.partyId, actor.userId)
      return resolved
    }),
  )
  if (CLEARED.includes(next)) yield* enrolMonitoring([updated.id], true)
  if (next === "failed" && instruction !== null && row.use !== "buyer_aml")
    yield* setInstructionMonitoring(instruction.id, false)
  return yield* verificationOf(
    updated,
    party.displayName,
    hasPermission(actor, "nominated_officer"),
  )
})

export const enrolMonitoring = (verificationIds: ReadonlyArray<string>, enabled: boolean) =>
  Effect.gen(function* () {
    const providers = yield* VerificationProviders
    yield* providers.setOngoingMonitoring(verificationIds, enabled)
  }).pipe(Effect.catch((error) => Effect.logWarning("Ongoing monitoring update failed", error)))

export const setInstructionMonitoring = Effect.fn("Verifications.setInstructionMonitoring")(
  function* (instructionId: string, enabled: boolean) {
    const db = yield* Database
    const rows = yield* db.query.verifications
      .findMany({ where: { instructionId, provider: "didit", status: { in: [...CLEARED] } } })
      .pipe(Effect.orDie)
    if (rows.length === 0) return
    yield* enrolMonitoring(
      rows.map((row) => row.id),
      enabled,
    )
  },
)

const lockedRow = Effect.fn("Verifications.lockedRow")(function* (id: string) {
  const db = yield* Database
  const [row] = yield* db
    .select()
    .from(verifications)
    .where(eq(verifications.id, id))
    .for("update")
    .pipe(Effect.orDie)
  return row
})

const markExpired = Effect.fn("Verifications.markExpired")(function* (row: VerificationRow) {
  const db = yield* Database
  const at = yield* now
  const [expired] = yield* db
    .update(verifications)
    .set({ status: "expired", updatedAt: at })
    .where(eq(verifications.id, row.id))
    .returning()
    .pipe(Effect.orDie)
  if (expired === undefined) return null
  const instruction =
    row.instructionId === null
      ? null
      : yield* findInstructionRow(row.organisationId, row.instructionId).pipe(Effect.orDie)
  const party = yield* partyFor(row.organisationId, row.partyId).pipe(Effect.orDie)
  yield* verificationTask({
    row: expired,
    instruction,
    title: `Send ${party.displayName} a new identity check`,
    detail: "The previous link expired before the check was finished.",
    dueAt: at,
    urgent: false,
    assigneeUserId: null,
    dedupeKey: `verification:${row.id}:expired:${row.attempts}`,
  })
  yield* emitEvent(
    row.organisationId,
    instruction?.branchId ?? null,
    "verification",
    row.id,
    "verification.updated",
  )
  return expired
})

const applyDecision = Effect.fn("Verifications.applyDecision")(function* (
  verificationId: string,
  providerReference: string,
  decision: ProviderDecision,
) {
  const db = yield* Database
  const transaction = yield* Transaction
  return yield* transaction.run(
    Effect.gen(function* () {
      const row = yield* lockedRow(verificationId)
      if (row === undefined || row.providerSessionId !== providerReference) return null
      const typed = yield* typedOf(row)
      if (!AWAITING_PROVIDER.includes(typed.status)) return null
      const at = yield* now
      if (decision.state === "open") {
        yield* db
          .update(verifications)
          .set({ status: "in_progress", updatedAt: at })
          .where(eq(verifications.id, row.id))
          .pipe(Effect.orDie)
        return null
      }
      if (decision.state === "expired") return yield* markExpired(row)
      return yield* applyOutcome(
        row,
        {
          identity: decision.identity,
          sanctions: decision.sanctions,
          pepFlag: decision.pepFlag,
          summary: decision.summary,
        },
        null,
      )
    }),
  )
})

const refreshFromProvider = Effect.fn("Verifications.refreshFromProvider")(function* (
  row: VerificationRow,
) {
  const db = yield* Database
  const providers = yield* VerificationProviders
  const typed = yield* typedOf(row)
  const reference = row.providerSessionId
  if (reference === null || typed.provider === "manual") return null
  const outcome = yield* providers.get(typed.provider).pipe(
    Effect.flatMap((adapter) => adapter.fetchDecision(reference)),
    Effect.result,
  )
  if (Result.isFailure(outcome)) {
    const at = yield* now
    yield* Effect.logWarning("Verification decision fetch failed", row.id, outcome.failure)
    yield* db
      .update(verifications)
      .set({ updatedAt: at })
      .where(eq(verifications.id, row.id))
      .pipe(Effect.orDie)
    return null
  }
  const applied = yield* applyDecision(row.id, reference, outcome.success)
  if (applied !== null && applied.status === "passed") yield* enrolMonitoring([applied.id], true)
  return applied
})

const adoptSession = Effect.fn("Verifications.adoptSession")(function* (
  verificationId: string,
  providerReference: string,
  attempt: number | null,
) {
  const db = yield* Database
  const transaction = yield* Transaction
  return yield* transaction.run(
    Effect.gen(function* () {
      const row = yield* lockedRow(verificationId)
      if (row === undefined) return null
      if (attempt !== null && attempt !== row.attempts) return null
      if (row.providerSessionId === providerReference) return row
      if (row.providerSessionId !== null) return null
      const [adopted] = yield* db
        .update(verifications)
        .set({ providerSessionId: providerReference })
        .where(eq(verifications.id, row.id))
        .returning()
        .pipe(Effect.orDie)
      return adopted ?? null
    }),
  )
})

export type WebhookOutcome = "accepted" | "rejected" | "not_configured"

export const processVerificationWebhook = Effect.fn("Verifications.processWebhook")(
  function* (input: {
    readonly provider: VerificationProviderName
    readonly headers: globalThis.Headers
    readonly rawBody: Uint8Array
  }) {
    const db = yield* Database
    const providers = yield* VerificationProviders
    const adapter = yield* Effect.result(providers.get(input.provider))
    if (Result.isFailure(adapter)) return "not_configured" satisfies WebhookOutcome
    const at = yield* now
    const verified = yield* Effect.result(
      adapter.success.verifyWebhook({
        headers: Headers.fromInput(input.headers),
        body: new TextDecoder().decode(input.rawBody),
        receivedAt: at,
      }),
    )
    if (Result.isFailure(verified)) {
      return verified.failure instanceof ProviderUnavailable
        ? ("not_configured" satisfies WebhookOutcome)
        : ("rejected" satisfies WebhookOutcome)
    }
    const signal = verified.success
    const bySession = yield* db.query.verifications
      .findFirst({
        where: { provider: input.provider, providerSessionId: signal.providerReference },
      })
      .pipe(Effect.orDie)
    const byId =
      bySession !== undefined || signal.verificationId === null
        ? undefined
        : yield* db.query.verifications
            .findFirst({ where: { id: signal.verificationId, provider: input.provider } })
            .pipe(Effect.orDie)
    const found = bySession ?? byId
    if (found === undefined) {
      yield* Effect.logWarning("Webhook for an unknown verification", input.provider)
      return "accepted" satisfies WebhookOutcome
    }
    const row = yield* adoptSession(found.id, signal.providerReference, signal.attempt)
    if (row === null) {
      yield* Effect.logWarning("Webhook for a replaced verification session", input.provider)
      return "accepted" satisfies WebhookOutcome
    }
    if (!signal.final) {
      yield* db
        .update(verifications)
        .set({ status: "in_progress" })
        .where(
          and(
            eq(verifications.id, row.id),
            eq(verifications.status, "pending"),
            eq(verifications.providerSessionId, signal.providerReference),
          ),
        )
        .pipe(Effect.orDie)
      return "accepted" satisfies WebhookOutcome
    }
    yield* refreshFromProvider(row)
    return "accepted" satisfies WebhookOutcome
  },
)

export const pollPendingVerifications = Effect.fn("Verifications.pollPending")(function* () {
  const db = yield* Database
  const at = yield* now
  const rows = yield* db
    .select()
    .from(verifications)
    .where(
      and(
        ne(verifications.provider, "manual"),
        inArray(verifications.status, [...AWAITING_PROVIDER]),
        isNotNull(verifications.providerSessionId),
        lt(verifications.updatedAt, addMs(at, -VERIFICATION.pollIntervalMs)),
      ),
    )
    .limit(JOBS.batchSize)
    .pipe(Effect.orDie)
  yield* Effect.forEach(rows, refreshFromProvider, { discard: true })
  return rows.length
})

export const expireVerificationLinks = Effect.fn("Verifications.expireLinks")(function* () {
  const db = yield* Database
  const transaction = yield* Transaction
  const at = yield* now
  const rows = yield* db
    .select({ id: verifications.id })
    .from(verifications)
    .where(and(eq(verifications.status, "pending"), lt(verifications.linkExpiresAt, at)))
    .limit(JOBS.batchSize)
    .pipe(Effect.orDie)
  yield* Effect.forEach(
    rows,
    (row) =>
      transaction.run(
        Effect.gen(function* () {
          const current = yield* lockedRow(row.id)
          if (current === undefined || current.status !== "pending") return
          yield* markExpired(current)
        }),
      ),
    { discard: true },
  )
  return rows.length
})

export const sendVerificationReminders = Effect.fn("Verifications.sendReminders")(function* () {
  const db = yield* Database
  const transaction = yield* Transaction
  const at = yield* now
  const rows = yield* db
    .select()
    .from(verifications)
    .where(
      and(
        inArray(verifications.status, [...AWAITING_PROVIDER]),
        isNotNull(verifications.linkUrl),
        isNotNull(verifications.linkExpiresAt),
        lt(verifications.remindersSent, VERIFICATION.reminderDays.length),
      ),
    )
    .limit(JOBS.batchSize)
    .pipe(Effect.orDie)
  let sent = 0
  for (const row of rows) {
    if (row.linkExpiresAt === null) continue
    const due = verificationReminderDue({
      createdAt: addMs(row.linkExpiresAt, -VERIFICATION.linkTtlMs),
      remindersSent: row.remindersSent,
      completed: false,
      now: at,
    })
    if (!due) continue
    yield* transaction.run(
      Effect.gen(function* () {
        const current = yield* lockedRow(row.id)
        if (current === undefined || current.remindersSent !== row.remindersSent) return
        const party = yield* partyFor(row.organisationId, row.partyId).pipe(Effect.orDie)
        const queued = yield* queueLink(
          current,
          {
            partyId: party.id,
            displayName: party.displayName,
            email: party.email,
            phone: party.phone,
          },
          ["email", "sms"],
          true,
        )
        if (queued === 0) {
          const instruction =
            row.instructionId === null
              ? null
              : yield* findInstructionRow(row.organisationId, row.instructionId).pipe(Effect.orDie)
          yield* verificationTask({
            row: current,
            instruction,
            title: `Remind ${party.displayName} to finish their identity check`,
            detail: current.linkUrl,
            dueAt: at,
            urgent: false,
            assigneeUserId: null,
            dedupeKey: `verification:${row.id}:reminder:${row.attempts}:${row.remindersSent}`,
          })
        }
        yield* db
          .update(verifications)
          .set({ remindersSent: row.remindersSent + 1 })
          .where(eq(verifications.id, row.id))
          .pipe(Effect.orDie)
        sent += 1
      }),
    )
  }
  return sent
})

export const expireCompletedVerifications = Effect.fn("Verifications.expireCompleted")(
  function* () {
    const db = yield* Database
    const transaction = yield* Transaction
    const at = yield* now
    const rows = yield* db
      .select()
      .from(verifications)
      .where(
        and(
          inArray(verifications.status, [...CLEARED]),
          lte(verifications.expiresOn, londonDate(at)),
        ),
      )
      .limit(JOBS.batchSize)
      .pipe(Effect.orDie)
    yield* Effect.forEach(
      rows,
      (row) =>
        transaction.run(
          Effect.gen(function* () {
            yield* db
              .update(verifications)
              .set({ status: "expired" })
              .where(eq(verifications.id, row.id))
              .pipe(Effect.orDie)
            const instruction =
              row.instructionId === null
                ? null
                : yield* findInstructionRow(row.organisationId, row.instructionId).pipe(
                    Effect.orDie,
                  )
            yield* emitEvent(
              row.organisationId,
              instruction?.branchId ?? null,
              "verification",
              row.id,
              "verification.expired",
            )
            yield* recalculateForParty(row.organisationId, row.partyId, null)
          }),
        ),
      { discard: true },
    )
    return rows.length
  },
)
