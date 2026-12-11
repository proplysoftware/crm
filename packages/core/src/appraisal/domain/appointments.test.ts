import { assert, describe, expect, it } from "@effect/vitest"
import { Effect, Exit } from "effect"

import type { AppointmentStatus, NoShowReason } from "@proply/contracts/appraisal"

import { DAY_MS, MINUTE_MS } from "../../units"
import {
  checkAppointmentTransition,
  checkNoShow,
  loneWorkerOverdue,
  noShowAllowedAt,
  noShowCountsTowardEscalation,
  noShowEscalationDue,
} from "./appointments"
import { addMs } from "./dates"

const statuses: ReadonlyArray<AppointmentStatus> = [
  "provisional",
  "booked",
  "completed",
  "not_attended",
  "cancelled",
]

const allowedTransitions = new Set([
  "provisional->booked",
  "provisional->cancelled",
  "booked->completed",
  "booked->not_attended",
  "booked->cancelled",
  "booked->booked",
  "not_attended->booked",
  "cancelled->booked",
])

describe("checkAppointmentTransition", () => {
  for (const from of statuses) {
    for (const to of statuses) {
      const key = `${from}->${to}`
      const permitted = allowedTransitions.has(key)
      it.effect(`${permitted ? "allows" : "rejects"} ${key}`, () =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(checkAppointmentTransition(from, to))
          assert.strictEqual(Exit.isSuccess(exit), permitted)
        }),
      )
    }
  }

  it.effect("fails with INVALID_TRANSITION once completed", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(checkAppointmentTransition("completed", "booked"))
      assert.strictEqual(error.code, "INVALID_TRANSITION")
    }),
  )
})

const startAt = new Date("2026-12-11T10:00:00Z")

describe("no-show timing", () => {
  it("allows a no-show fifteen minutes after the start", () => {
    expect(noShowAllowedAt(startAt).toISOString()).toBe("2026-12-11T10:15:00.000Z")
  })

  it.effect("rejects a no-show before fifteen minutes have passed", () =>
    Effect.gen(function* () {
      const early = yield* Effect.flip(
        checkNoShow(startAt, addMs(startAt, 14 * MINUTE_MS + 59_000)),
      )
      assert.strictEqual(early.code, "NO_SHOW_TOO_EARLY")
      const beforeStart = yield* Effect.flip(checkNoShow(startAt, addMs(startAt, -MINUTE_MS)))
      assert.strictEqual(beforeStart.code, "NO_SHOW_TOO_EARLY")
    }),
  )

  it.effect("accepts a no-show at exactly fifteen minutes", () =>
    Effect.gen(function* () {
      yield* checkNoShow(startAt, addMs(startAt, 15 * MINUTE_MS))
    }),
  )
})

describe("noShowCountsTowardEscalation", () => {
  const counting: ReadonlyArray<NoShowReason> = [
    "owner_no_show",
    "no_access",
    "tenant_refused_access",
    "owner_cancelled_late",
  ]

  it("counts owner-side reasons", () => {
    for (const reason of counting) expect(noShowCountsTowardEscalation(reason)).toBe(true)
  })

  it("does not count wrong_address_or_time, where the agency may be at fault", () => {
    expect(noShowCountsTowardEscalation("wrong_address_or_time")).toBe(false)
  })
})

describe("noShowEscalationDue", () => {
  const now = new Date("2026-12-11T10:00:00Z")
  const daysAgo = (days: number) => addMs(now, -days * DAY_MS)

  it("prompts after the maximum number of no-shows", () => {
    expect(
      noShowEscalationDue({
        noShowCount: 2,
        lastNoShowAt: daysAgo(1),
        hasFutureAppointment: true,
        now,
      }),
    ).toBe(true)
  })

  it("waits while below the maximum and inside the rebook window", () => {
    expect(
      noShowEscalationDue({
        noShowCount: 1,
        lastNoShowAt: daysAgo(13),
        hasFutureAppointment: false,
        now,
      }),
    ).toBe(false)
  })

  it("prompts when the rebook window passes with no new appointment", () => {
    expect(
      noShowEscalationDue({
        noShowCount: 1,
        lastNoShowAt: daysAgo(14),
        hasFutureAppointment: false,
        now,
      }),
    ).toBe(true)
  })

  it("does not prompt when a new appointment is booked", () => {
    expect(
      noShowEscalationDue({
        noShowCount: 1,
        lastNoShowAt: daysAgo(20),
        hasFutureAppointment: true,
        now,
      }),
    ).toBe(false)
  })

  it("does not prompt without any no-show", () => {
    expect(
      noShowEscalationDue({ noShowCount: 0, lastNoShowAt: null, hasFutureAppointment: false, now }),
    ).toBe(false)
  })
})

describe("loneWorkerOverdue", () => {
  const endAt = new Date("2026-12-11T11:00:00Z")
  const arrivedAt = new Date("2026-12-11T10:02:00Z")

  it("is not overdue before thirty minutes past the end", () => {
    expect(
      loneWorkerOverdue({
        endAt,
        arrivedAt,
        departedAt: null,
        alertedAt: null,
        now: addMs(endAt, 29 * MINUTE_MS),
      }),
    ).toBe(false)
  })

  it("is overdue thirty minutes after the end with no check-out", () => {
    expect(
      loneWorkerOverdue({
        endAt,
        arrivedAt,
        departedAt: null,
        alertedAt: null,
        now: addMs(endAt, 30 * MINUTE_MS),
      }),
    ).toBe(true)
  })

  it("is not overdue once the valuer has left", () => {
    expect(
      loneWorkerOverdue({
        endAt,
        arrivedAt,
        departedAt: addMs(endAt, 5 * MINUTE_MS),
        alertedAt: null,
        now: addMs(endAt, 45 * MINUTE_MS),
      }),
    ).toBe(false)
  })

  it("alerts only once", () => {
    expect(
      loneWorkerOverdue({
        endAt,
        arrivedAt,
        departedAt: null,
        alertedAt: addMs(endAt, 30 * MINUTE_MS),
        now: addMs(endAt, 60 * MINUTE_MS),
      }),
    ).toBe(false)
  })

  it("does not alert when the valuer never checked in", () => {
    expect(
      loneWorkerOverdue({
        endAt,
        arrivedAt: null,
        departedAt: null,
        alertedAt: null,
        now: addMs(endAt, 60 * MINUTE_MS),
      }),
    ).toBe(false)
  })
})
