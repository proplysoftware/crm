import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Action } from "@proply/contracts/lettings"
import { Database, eq, holdingDeposits } from "@proply/db"
import { applyHoldingDeposit, postJournal } from "../accounting"
import { cash, credit } from "../accounting/ledger"
import { Ids, now } from "../platform"
import { addLondonDays } from "../appraisal/domain/dates"
import { LETTINGS } from "./config"
import { checksFor } from "./people"
import { holdingClocks, retire, schedule } from "./reminders"
import {
  blocked,
  conflict,
  corporate,
  currentTerms,
  dayOf,
  invalid,
  scope,
  today,
  type ApplicationRow,
} from "./shared"
import { depositCaps } from "./tenancy"

type Holding = typeof holdingDeposits.$inferSelect
export const getHolding = Effect.fn("Lettings.holding")(function* (appId: string) {
  return yield* (yield* Database).query.holdingDeposits
    .findFirst({ where: { applicationId: appId } })
    .pipe(Effect.orDie)
})
export const dispose = Effect.fn("Lettings.dispose")(function* (
  actor: StaffActor,
  hd: Holding,
  target: "rent" | "deposit" | "refund" | "retain",
  reference: string,
  tenancyId: string | null,
  signedOn?: string,
) {
  if (hd.disposedAt) return yield* conflict("The holding deposit is settled.")
  const day = yield* today
  if (target === "retain" && (hd.status !== "notice_due" || !hd.noticeDue || day > hd.noticeDue))
    return yield* blocked("The notice window has closed. Refund the deposit.")
  if (target === "rent" || target === "deposit") {
    if (
      !tenancyId ||
      hd.status !== "received" ||
      !signedOn ||
      signedOn >= hd.agreementDeadlineAt ||
      day > (hd.refundDue ?? dayOf(signedOn, LETTINGS.dispositionDays))
    )
      return yield* blocked("A live holding deposit and executed tenancy are required.")
  }
  const settled = yield* applyHoldingDeposit(actor, {
    branchId: hd.branchId,
    idempotencyKey: "holding:" + hd.id + ":" + target,
    entryId: hd.entryId,
    amountPence: hd.amountPence,
    target,
    tenancyId,
    propertyId: hd.propertyId,
    reference,
  })
  const at = yield* now
  const status = {
    rent: "applied_to_rent",
    deposit: "applied_to_deposit",
    refund: "refunded",
    retain: "retained_for_default",
  }[target]
  yield* (yield* Database)
    .update(holdingDeposits)
    .set({
      status,
      disposedAt: at,
      settlementId: settled.id,
      dispositionEvidence: reference,
      noticeSentAt: target === "retain" ? at : null,
    })
    .where(eq(holdingDeposits.id, hd.id))
    .pipe(Effect.orDie)
  yield* retire(hd.applicationId)
  return status
})
export const decideHolding = Effect.fn("Lettings.decideHolding")(function* (
  actor: StaffActor,
  app: ApplicationRow,
  action: Action<"closeApplication">,
) {
  const db = yield* Database
  const hd = yield* getHolding(app.id)
  if (!hd || hd.disposedAt) {
    if (action.retain) return yield* invalid("There is no deposit to retain.")
    return
  }
  const day = yield* today
  const due = dayOf(day, LETTINGS.dispositionDays)
  yield* retire(app.id)
  if (!action.retain) {
    const refundDue =
      hd.refundDue ??
      (day >= hd.agreementDeadlineAt
        ? dayOf(hd.agreementDeadlineAt, LETTINGS.dispositionDays)
        : due)
    yield* db
      .update(holdingDeposits)
      .set({ status: "refund_due", decisionOn: day, refundDue, ground: action.cause })
      .where(eq(holdingDeposits.id, hd.id))
      .pipe(Effect.orDie)
    yield* schedule(app, "refund", refundDue, "Refund the holding deposit.")
    return
  }
  if (
    !action.groundEvidence ||
    hd.status !== "received" ||
    ![
      "applicant_withdrew",
      "right_to_rent_failed",
      "false_or_misleading_info",
      "applicant_failed_reasonable_steps",
    ].includes(action.cause)
  )
    return yield* invalid(
      "A permitted retention ground and evidence are required. Refund for landlord withdrawal or changed terms.",
    )
  if ((action.cause === "applicant_failed_reasonable_steps") !== day >= hd.agreementDeadlineAt)
    return yield* invalid("The retention ground does not apply on this date.")
  if (
    action.cause === "right_to_rent_failed" &&
    !(yield* checksFor(actor, app.id)).some(
      (c) => c.kind === "right_to_rent" && c.result === "failed",
    )
  )
    return yield* invalid("A failed Right to Rent check is required.")
  const noticeDue =
    day >= hd.agreementDeadlineAt ? dayOf(hd.agreementDeadlineAt, LETTINGS.dispositionDays) : due
  if (day > noticeDue)
    return yield* blocked("The deadline for written notice has passed. Refund the deposit.")
  yield* db
    .update(holdingDeposits)
    .set({
      status: "notice_due",
      decisionOn: day,
      ground: action.cause,
      noticeDue,
      dispositionEvidence: action.groundEvidence,
    })
    .where(eq(holdingDeposits.id, hd.id))
    .pipe(Effect.orDie)
  yield* schedule(app, "notice_pending", day, "Serve a written retention notice by " + noticeDue)
  yield* schedule(app, "notice", addLondonDays(noticeDue, 1), "Check retention notice delivery.")
})

export const manageHolding = Effect.fn("Lettings.manageHolding")(function* (
  actor: StaffActor,
  app: ApplicationRow,
  action: Action<
    "recordHoldingDeposit" | "extendDeadline" | "refundHolding" | "serveRetentionNotice"
  >,
) {
  const db = yield* Database
  const hd = yield* getHolding(app.id)
  const day = yield* today
  if (action["_tag"] === "recordHoldingDeposit") {
    if (hd) return yield* conflict("A holding deposit is already recorded.")
    const terms = yield* currentTerms(app)
    if (!corporate(terms) && action.amountPence > depositCaps(terms).holdingPence)
      return yield* invalid("The holding deposit exceeds one week's rent.")
    if (action.receivedOn > day || action.receivedOn > app.startDate)
      return yield* invalid("Record a cleared holding deposit on or before move-in.")
    const id = yield* (yield* Ids).make("holding")
    const receipt = yield* postJournal(actor, {
      branchId: app.branchId,
      propertyId: app.propertyId,
      tenancyId: null,
      idempotencyKey: "holding:" + app.id,
      entryDate: action.receivedOn,
      sourceType: "holding_deposit",
      sourceId: app.id,
      description: action.paymentReference,
      lines: [
        cash("deposit_account", action.amountPence),
        credit("suspense", action.amountPence, "holding_deposit"),
      ],
    })
    const agreementDeadlineAt = dayOf(action.receivedOn, LETTINGS.holdingDays)
    yield* db
      .insert(holdingDeposits)
      .values({
        ...scope(actor, app.branchId),
        id,
        applicationId: app.id,
        propertyId: app.propertyId,
        roomId: app.roomId,
        amountPence: action.amountPence,
        paymentReference: action.paymentReference,
        entryId: receipt.id,
        receivedOn: action.receivedOn,
        agreementDeadlineAt,
      })
      .pipe(Effect.orDie)
    yield* holdingClocks(app, agreementDeadlineAt)
    return "received"
  }
  if (!hd || hd.disposedAt) return yield* conflict("No unsettled holding deposit.")
  if (action["_tag"] === "extendDeadline") {
    if (
      hd.status !== "received" ||
      hd.agreementDeadlineAt <= day ||
      action.deadline <= hd.agreementDeadlineAt
    )
      return yield* invalid("Extend a live deadline to a later date with written agreement.")
    yield* db
      .update(holdingDeposits)
      .set({ agreementDeadlineAt: action.deadline, extensionEvidence: action.evidence })
      .where(eq(holdingDeposits.id, hd.id))
      .pipe(Effect.orDie)
    yield* holdingClocks(app, action.deadline)
    return "extended"
  }
  if (action["_tag"] === "refundHolding")
    return yield* dispose(actor, hd, "refund", action.paymentReference, null)
  return yield* dispose(actor, hd, "retain", action.evidence, null)
})
