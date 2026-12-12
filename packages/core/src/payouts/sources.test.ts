import { it, expect } from "vitest"
import { Schema } from "effect"
import { StatementItems, StoredItems, SourceSnapshot } from "@proply/contracts/payouts"

const rent = {
  id: "alloc1",
  kind: "rent",
  propertyId: "prop1",
  tenancyId: "ten1",
  date: "2026-12-10",
  amountPence: 100001n,
  vatPence: 0n,
  contractorId: null,
  paid: true,
  pairedDemandId: null,
  pairedDemandTotalPence: null,
  pairedDemandClearedPence: null,
}
const cost = {
  ...rent,
  id: "inv1",
  kind: "contractor",
  amountPence: 11000n,
  tenancyId: null,
  contractorId: "pty2",
}
it("preserves a vacant-period cost alongside rent in the frozen rows and owner snapshot", () => {
  const sources = Schema.decodeUnknownSync(StatementItems)([rent, cost])
  const frozen = Schema.decodeUnknownSync(StoredItems)(Schema.encodeSync(StoredItems)(sources))
  expect(frozen).toEqual([rent, cost])
  const snapshot = Schema.decodeUnknownSync(Schema.Array(SourceSnapshot))(
    frozen.map((line) => ({ ...line, amount: String(line.amountPence) })),
  )
  expect(snapshot.map((s) => s.tenancyId)).toEqual(["ten1", null])
})
it("refuses to detach a rent receipt from its tenancy", () => {
  expect(Schema.is(StatementItems)([{ ...rent, tenancyId: null }])).toBe(false)
  expect(Schema.is(SourceSnapshot)({ ...rent, amount: 100001n, tenancyId: null })).toBe(false)
})
it("preserves a fee charged on a void-property maintenance job", () => {
  const fee = { ...cost, kind: "fee", contractorId: null }
  expect(Schema.is(StatementItems)([fee])).toBe(true)
  expect(Schema.is(SourceSnapshot)({ ...fee, amount: -11000n })).toBe(true)
})

it("allows a matched property funds receipt and its reversal without a tenancy", () => {
  for (const amountPence of [12000n, -12000n]) {
    const receipt = { ...rent, kind: "landlord_receipt", tenancyId: null, amountPence }
    const frozen = Schema.decodeUnknownSync(StatementItems)([receipt])
    expect(Schema.decodeUnknownSync(StoredItems)(Schema.encodeSync(StoredItems)(frozen))).toEqual([
      receipt,
    ])
    expect(Schema.is(SourceSnapshot)({ ...receipt, amount: amountPence })).toBe(true)
  }
})
