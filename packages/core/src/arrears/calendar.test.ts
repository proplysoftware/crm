import { describe, it, assert } from "@effect/vitest"
import { bankGate, workingDay, afterWorkingDays, sendWindow } from "./calendar"

const evaluate = (time: string, feed: string | null, aborted = false) =>
  bankGate(new Date(time), "england_wales", feed ? new Date(feed) : null, null, aborted)

describe("regional calendar and London bank gate", () => {
  it("rolls a weekend and holiday before grace", () => {
    assert.equal(workingDay("2021-05-01", "england_wales"), "2021-05-04")
    assert.equal(afterWorkingDays("2021-05-01", 2, "england_wales"), "2021-05-06")
    assert.equal(workingDay("2026-01-02", "scotland"), "2026-01-05")
    assert.equal(workingDay("2026-03-17", "northern_ireland"), "2026-03-18")
  })
  it("requires a current verified import by cutoff, with no future dates, in BST", () => {
    assert.equal(evaluate("2026-07-01T08:30Z", "2026-07-01T07:59Z"), "waiting")
    assert.equal(evaluate("2026-07-01T08:30Z", "2026-07-01T08:00Z"), "verified")
    assert.equal(evaluate("2026-07-01T08:30Z", "2026-07-01T09:00Z"), "waiting")
    assert.equal(evaluate("2026-07-01T13:00Z", "2026-06-30T09:00Z"), "aborted")
    assert.equal(evaluate("2026-07-01T13:15Z", "2026-07-01T13:05Z"), "aborted")
    assert.equal(evaluate("2026-07-01T13:15Z", "2026-07-01T08:00Z", true), "aborted")
    assert.equal(evaluate("2026-07-04T09:00Z", null), "non_working_day")
    assert.equal(evaluate("2031-07-01T09:00Z", null), "calendar_unavailable")
    assert.isFalse(sendWindow(new Date("2026-07-01T19:00Z")))
    assert.isTrue(sendWindow(new Date("2026-07-01T07:00Z")))
  })
})
