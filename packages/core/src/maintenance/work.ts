import { Effect } from "effect"
import type { StaffActor } from "@proply/contracts/appraisal"
import type { Visit, WorkOrder } from "@proply/contracts/maintenance"
import { Database, diaryEvents, maintenanceAppointments } from "@proply/db"
import { Ids, Outbox } from "../platform"
import { checkoutMaintenanceKeys, returnMaintenanceKeys } from "../viewing"
import { REPAIRS as C } from "./config"
import {
  active,
  fail,
  forbidden,
  missing,
  note,
  outstanding,
  payable,
  price,
  setOrder,
  workingDays,
  type Repair,
} from "./domain"
import { authorised, supplierGate, type Action } from "./dispatch"
import {
  attach,
  audit,
  currentVisit,
  deskUser,
  manager,
  publish,
  scopeOf,
  task,
  type Principal,
} from "./store"

export const orderFor = (i: Repair, p: Principal, id: string) => {
  const order = i.orders.find((o) => o.id === id)
  if (!order) return Effect.fail(missing())
  if (p.role === "contractor" && (p.partyId !== order.contractorId || p.subjectId !== order.id))
    return Effect.fail(forbidden())
  return Effect.succeed(order)
}
const syncVisit = Effect.fn("Repair.syncVisit")(function* (
  p: Principal,
  i: Repair,
  o: WorkOrder,
  v: Visit,
) {
  const db = yield* Database
  const startsAt = new Date(v.startsAt),
    endsAt = new Date(v.endsAt)
  const values = {
    ...scopeOf(p),
    issueId: i.id,
    workOrderId: o.id,
    contractorId: o.contractorId,
    id: v.id,
    startsAt,
    endsAt,
    status: v.status,
    access: v.access,
    keySetId: v.keySetId,
    custody: v.custody,
  }
  yield* db
    .insert(maintenanceAppointments)
    .values(values)
    .onConflictDoUpdate({
      target: maintenanceAppointments.id,
      set: { status: v.status, custody: v.custody },
    })
    .pipe(Effect.orDie)
  if (i.target.propertyId) {
    const status = v.status === "no_access" ? "cancelled" : v.status
    const row = {
      ...scopeOf(p),
      id: v.id,
      propertyId: i.target.propertyId,
      assignedUserId: o.contractorId,
      kind: "maintenance",
      startAt: startsAt,
      endAt: endsAt,
      busy: status === "scheduled" || status === "attended",
      status,
      keySetId: v.keySetId,
    }
    yield* db
      .insert(diaryEvents)
      .values(row)
      .onConflictDoUpdate({ target: diaryEvents.id, set: { status, busy: row.busy } })
      .pipe(Effect.orDie)
    yield* (yield* Outbox).enqueue({
      ...scopeOf(p),
      entity: "diary",
      entityId: v.id,
      topic: "maintenance.appointment.changed",
    })
  }
  setOrder(i, { ...o, visits: [...o.visits.filter((item) => item.id !== v.id), v] })
})
const keyError = () => fail("Check the key set, holder and current availability.", "CONFLICT")
type Work = Action<
  | "book"
  | "confirmVisit"
  | "cancelVisit"
  | "keys"
  | "attend"
  | "noAccess"
  | "complete"
  | "signOff"
  | "review"
  | "quoteInstead"
  | "handBack"
>
export const work = Effect.fn("Repair.work")(function* (
  p: Principal,
  i: Repair,
  c: Work,
  at: Date,
  staff?: StaffActor,
) {
  const o = yield* orderFor(i, p, c.orderId)
  if (!active(o)) return yield* fail("This work order is inactive.")
  const supplier = p.role === "contractor"
  const office = deskUser(p)
  const v = currentVisit(o)
  const stamp = at.toISOString()
  const occupied = !!i.target.terms.tenancyId
  const scope = {
    branchId: p.branchId,
    propertyId: i.target.propertyId,
    blockId: i.target.blockId,
    workOrderId: o.id,
    contractorId: o.contractorId,
  }
  if (!office && !supplier && p.role !== "tenant") return yield* forbidden()
  if (p.role === "tenant" && c["_tag"] !== "signOff" && c["_tag"] !== "confirmVisit")
    return yield* forbidden()
  if (v?.custody === "out" && !["keys", "attend", "noAccess"].includes(c["_tag"]))
    return yield* fail("Return the keys or record the loss first.")
  switch (c["_tag"]) {
    case "book": {
      yield* authorised(p, i)
      if (o.status !== "instructed" && o.status !== "no_access")
        return yield* fail("Cancel the existing appointment before booking.")
      const start = new Date(c.startsAt),
        end = new Date(c.endsAt)
      if (start <= at || end <= start)
        return yield* fail("Choose a future appointment and an end after the start.")
      if (
        o.dependsOn &&
        !i.orders.some(
          (row) => row.id === o.dependsOn && row.completedAt && row.status !== "on_hold",
        )
      ) {
        if (!manager(p) || !c.dependencyReason)
          return yield* fail("Complete the preceding trade first.")
        yield* audit(p, i.id, "maintenance.dependency_override", c.dependencyReason)
      }
      yield* supplierGate(p, i, o.contractorId, o.trade, at, end, c.override)
      if ((c.access === "keys") !== !!c.keySetId)
        return yield* fail("Select keys only for key access.")
      if (c.access === "keys") {
        if (!staff || !office || !c.keySetId || (occupied && !i.allowKeys))
          return yield* fail("Staff must record permission and check out this key set.")
        yield* checkoutMaintenanceKeys(staff, {
          ...scope,
          keySetId: c.keySetId,
          expectedReturnAt: end,
        }).pipe(Effect.mapError(keyError))
      } else if (c.access === "notice") {
        if (
          !occupied ||
          !office ||
          !c.reason ||
          !c.noticeProof ||
          start.getTime() - at.getTime() < C.notice
        )
          return yield* fail("Record written notice at least 24 hours before entry.")
        yield* audit(p, i.id, "maintenance.written_notice_recorded", c.reason)
        yield* publish(p, i.id, "maintenance.appointment.entry_notice_sent")
      } else if (c.access === "emergency") {
        if (!office || i.priority !== "emergency" || !c.reason)
          return yield* fail("Emergency access requires a staff reason on an emergency repair.")
        yield* audit(p, i.id, "maintenance.emergency_access", c.reason)
      } else if (c.access === "tenant") {
        if (!occupied) return yield* fail("There is no resident to confirm this visit.")
      } else if (
        occupied ||
        !office ||
        !c.reason ||
        (c.access === "concierge" && !i.target.blockId)
      )
        return yield* fail("Record valid access arrangements.")
      const status = c.access === "tenant" ? "proposed" : "scheduled"
      const visit: Visit = {
        id: yield* (yield* Ids).make("appointment"),
        startsAt: c.startsAt,
        endsAt: c.endsAt,
        access: c.access,
        keySetId: c.keySetId,
        custody: c.keySetId ? "out" : null,
        status,
        reason: c.reason,
        confirmedAt: null,
        noticeAt: c.access === "notice" ? stamp : null,
        ...(c.access === "notice" && c.noticeProof
          ? { noticeProof: yield* attach(p, { issueId: i.id }, c.noticeProof) }
          : {}),
        arrivedAt: null,
        proof: null,
      }
      yield* syncVisit(p, i, { ...o, status }, visit)
      note(
        i,
        at,
        "tenant_visible",
        (status === "proposed"
          ? "Please confirm the proposed appointment."
          : c.access === "emergency"
            ? "Emergency attendance has been booked."
            : "Your repair visit is scheduled.") +
          " " +
          start.toLocaleString("en-GB", { timeZone: "Europe/London" }) +
          " to " +
          end.toLocaleString("en-GB", { timeZone: "Europe/London" }) +
          " (London).",
      )
      break
    }
    case "confirmVisit": {
      if (
        p.role !== "tenant" ||
        !v ||
        v.id !== c.visitId ||
        v.access !== "tenant" ||
        o.status !== "proposed" ||
        Date.parse(v.startsAt) <= at.getTime()
      )
        return yield* fail("A current proposed visit and tenant confirmation are required.")
      yield* authorised(p, i)
      yield* supplierGate(p, i, o.contractorId, o.trade, at, new Date(v.endsAt), null)
      yield* syncVisit(
        p,
        i,
        { ...o, status: "scheduled" },
        { ...v, status: "scheduled", confirmedAt: stamp },
      )
      note(i, at, "tenant_visible", "The visit is confirmed.")
      note(
        i,
        at,
        "contractor_visible",
        "The resident has confirmed your appointment.",
        o.contractorId,
      )
      yield* publish(p, i.id, "maintenance.appointment.tenant_confirmed")
      break
    }
    case "keys": {
      if (!staff || !office || v?.custody !== "out" || !v.keySetId) return yield* forbidden()
      yield* returnMaintenanceKeys(staff, {
        ...scope,
        keySetId: v.keySetId,
        lost: c.outcome === "lost",
        reason: c.reason,
      }).pipe(Effect.mapError(keyError))
      const cancel = o.status === "scheduled"
      yield* syncVisit(p, i, cancel ? { ...o, status: "instructed" } : o, {
        ...v,
        custody: c.outcome,
        status: cancel ? "cancelled" : v.status,
      })
      if (cancel) note(i, at, "tenant_visible", "The visit has been cancelled.")
      break
    }
    case "cancelVisit":
    case "handBack":
    case "quoteInstead": {
      if (
        !["scheduled", "proposed", "instructed", "no_access"].includes(o.status) &&
        !(c["_tag"] === "quoteInstead" && o.status === "attended")
      )
        return yield* fail("This job cannot be cancelled at this stage.")
      if (c["_tag"] === "cancelVisit" && o.status !== "scheduled" && o.status !== "proposed")
        return yield* fail("There is no visit to cancel.")
      if (c["_tag"] !== "cancelVisit" && outstanding(i).some((row) => row.dependsOn === o.id))
        return yield* fail("Handle dependent orders first.")
      const status =
        c["_tag"] === "handBack"
          ? "handed_back"
          : c["_tag"] === "quoteInstead"
            ? "superseded_by_quote"
            : "instructed"
      if (c["_tag"] === "quoteInstead") {
        const amounts = price(c.lines, o.allocation, i.target.terms.markupBps)
        if (
          o.quoteId ||
          o.warranty ||
          !amounts ||
          payable(amounts) <= o.authorisedLimitPence ||
          Date.parse(c.deadline) <= at.getTime()
        )
          return yield* fail("Provide a larger quote and a future deadline for direct work.")
        const id = yield* (yield* Ids).make("quote")
        i.quotes = [
          ...i.quotes,
          {
            id,
            tenderId: id,
            contractorId: o.contractorId,
            trade: o.trade,
            deadline: c.deadline,
            allocation: o.allocation,
            lines: c.lines,
            amounts,
            status: "submitted",
            decidedAt: null,
            decidedBy: null,
          },
        ]
        yield* publish(p, i.id, "maintenance.quote.submitted")
      }
      if (v && ["proposed", "scheduled", "attended"].includes(v.status))
        yield* syncVisit(p, i, { ...o, status }, { ...v, status: "cancelled" })
      else setOrder(i, { ...o, status })
      if (c["_tag"] !== "cancelVisit")
        yield* task(
          p,
          i.id,
          "review:" + o.id + ":" + i.version,
          "Review returned order " + o.reference,
        )
      note(i, at, "internal", c.reason)
      note(
        i,
        at,
        "tenant_visible",
        c["_tag"] === "quoteInstead"
          ? "The work needs further approval."
          : "We are rearranging the repair.",
      )
      break
    }
    case "attend":
    case "noAccess": {
      if (
        !v ||
        o.status !== "scheduled" ||
        Date.parse(v.startsAt) > at.getTime() ||
        Date.parse(v.endsAt) < at.getTime()
      )
        return yield* fail("The scheduled visit window is not active.")
      yield* authorised(p, i)
      const arrived = { ...v, arrivedAt: stamp }
      if (c["_tag"] === "noAccess") {
        if (c.file.mediaType === "application/pdf")
          return yield* fail("Upload a photo of the attempted visit.")
        const proof = yield* attach(p, { issueId: i.id }, c.file)
        yield* syncVisit(
          p,
          i,
          { ...o, status: "no_access" },
          { ...arrived, status: "no_access", reason: c.notes, proof },
        )
        note(
          i,
          at,
          "tenant_visible",
          "The contractor could not gain access. Please rearrange the visit.",
        )
        yield* task(p, i.id, "noaccess:" + v.id, "Rearrange missed visit " + o.reference, false)
        yield* publish(p, i.id, "maintenance.appointment.no_access")
      } else {
        yield* syncVisit(p, i, { ...o, status: "attended" }, { ...arrived, status: "attended" })
        note(i, at, "tenant_visible", "The contractor has arrived.")
      }
      break
    }
    case "complete": {
      if (!v || o.status !== "attended") return yield* fail("Record attendance before completion.")
      if (i.source === "compliance" && c.file.mediaType !== "application/pdf")
        return yield* fail("Attach the certificate as a PDF for review.")
      const file = yield* attach(p, { issueId: i.id }, c.file)
      yield* syncVisit(
        p,
        i,
        {
          ...o,
          status: occupied ? "awaiting_sign_off" : "agency_review",
          completionFile: file,
          completedAt: stamp,
          completionNotes: c.notes,
          signOffDueAt: occupied ? workingDays(at, C.signOffDays) : null,
        },
        { ...v, status: "completed" },
      )
      if (occupied) note(i, at, "tenant_visible", "Please confirm whether this repair is resolved.")
      else yield* task(p, i.id, "review:" + o.id, "Review completed work " + o.reference, false)
      yield* publish(p, i.id, "maintenance.work_order.completed")
      break
    }
    case "signOff": {
      if (p.role !== "tenant" || o.status !== "awaiting_sign_off") return yield* forbidden()
      const confirmed = c.result === "confirmed_resolved"
      setOrder(i, {
        ...o,
        status: confirmed ? "confirmed" : "on_hold",
        signedAt: stamp,
        rating: c.rating,
      })
      if (!confirmed) {
        yield* task(p, i.id, "hold:" + o.id + ":" + i.version, "Unresolved repair " + o.reference)
        note(
          i,
          at,
          "contractor_visible",
          "The repair is under review. Please await instructions.",
          o.contractorId,
        )
      }
      note(
        i,
        at,
        "tenant_visible",
        confirmed
          ? "The repair was confirmed as resolved."
          : "The property manager will review the repair.",
      )
      yield* publish(p, i.id, "maintenance.work_order.tenant_signed_off")
      break
    }
    case "review": {
      if (
        !office ||
        !["agency_review", "on_hold"].includes(o.status) ||
        (o.status === "on_hold" && c.decision === "verify" && !manager(p))
      )
        return yield* forbidden()
      setOrder(
        i,
        c.decision === "recall"
          ? {
              ...o,
              status: "instructed",
              completedAt: null,
              signOffDueAt: null,
              signedAt: null,
              rating: null,
            }
          : { ...o, status: "confirmed", signedAt: stamp },
      )
      note(i, at, "internal", c.reason)
      break
    }
  }
})
