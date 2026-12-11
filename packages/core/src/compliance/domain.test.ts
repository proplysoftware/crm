import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { CalendarDay, WorkIntake, BindProgramme } from "@proply/contracts/compliance"
import {
  alertBand,
  cp12Expiry,
  eicrExpiry,
  mandatoryDefects,
  remedialDeadline,
  exemptionExpiry,
} from "./domain"

it("accepts exactly one asset on a binding and its maintenance handoff", () => {
  const values = {
    source: "compliance",
    sourceId: "compliance:occ_123:planned",
    branchId: "br_a",
    title: "Gas check",
    description: "Inspection due",
    priority: "routine_normal",
    hazard: "none",
    requestId: "bind",
    code: "gas_safety_cp12",
    serviceLevel: "fully_managed",
    walOverridePence: null,
    preferredContractorId: null,
  }
  for (const schema of [BindProgramme, WorkIntake]) {
    const valid = Schema.is(schema)
    assert.isFalse(valid({ ...values, propertyId: null, blockId: null }))
    assert.isFalse(valid({ ...values, propertyId: "prop_a", blockId: "blk_b" }))
    assert.isTrue(valid({ ...values, propertyId: "prop_a", blockId: null }))
    assert.isTrue(valid({ ...values, propertyId: null, blockId: "blk_b" }))
  }
})
describe("Statutory renewal calendar", () => {
  it("rejects impossible dates at the boundary", () => {
    assert.isFalse(Schema.is(CalendarDay)("2026-02-29"))
    assert.isFalse(Schema.is(CalendarDay)("2026-04-31"))
    assert.isTrue(Schema.is(CalendarDay)("2028-02-29"))
  })
  it("keeps both ends of the two-month gas window inclusive and clamps leap days", () => {
    assert.deepEqual(cp12Expiry("2026-02-28", "2026-04-30"), {
      expiry: "2027-04-30",
      anniversaryPreserved: true,
    })
    assert.equal(cp12Expiry("2026-04-14", "2026-06-15").expiry, "2027-04-14")
    assert.equal(cp12Expiry("2026-04-15", "2026-06-15").expiry, "2027-06-15")
    assert.equal(cp12Expiry("2028-02-29", "2028-02-29").expiry, "2029-02-28")
    assert.equal(cp12Expiry("2026-06-16", "2026-06-15").expiry, "2027-06-16")
    assert.equal(cp12Expiry("2028-02-29", null).expiry, "2029-02-28")
  })
  it("caps electrical validity and respects a shorter report deadline", () => {
    assert.equal(eicrExpiry("2026-02-28", "2032-03-01"), "2031-02-28")
    assert.equal(eicrExpiry("2026-02-28", "2027-03-01"), "2027-03-01")
    assert.deepEqual(mandatoryDefects(["C1", "C2", "FI", "C3", "NCS", "AR", "ID", "C2"]), [
      "C1",
      "C2",
      "FI",
      "AR",
      "ID",
    ])
    assert.equal(remedialDeadline("2026-02-28", ["C2"], null), "2026-03-28")
    assert.equal(remedialDeadline("2026-02-28", ["FI"], "2026-03-01"), "2026-03-01")
    assert.equal(remedialDeadline("2026-02-28", ["ID"], "2026-03-04"), "2026-03-01")
  })
  it("uses the earlier expiry and never transfers an exemption to another owner", () => {
    const exemption = { ownerPartyId: "p1", expiresOn: "2027-01-15" }
    assert.equal(exemptionExpiry("2036-01-15", "F", exemption, ["p1"]), "2027-01-15")
    assert.equal(exemptionExpiry("2036-01-15", "F", exemption, ["p2"]), null)
    assert.equal(exemptionExpiry("2036-01-15", "E", exemption, []), "2036-01-15")
  })
  it("escalates once per band and stays valid through the expiry day", () => {
    assert.deepEqual(
      ["2026-01-01", "2026-01-02", "2026-02-01", "2026-02-17", "2026-03-03", "2026-03-04"].map(
        (day) => alertBand(day, "2026-03-03"),
      ),
      ["none", "days_60", "days_30", "days_14", "days_14", "overdue"],
    )
  })
})
