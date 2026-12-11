import { Postcode } from "@proply/contracts/appraisal"
import { TenancyId, type RentReviewSource, type Proposal } from "@proply/contracts/rent-increases"
import type { ReviewCase } from "./store"
import { initial } from "./transition"

const address = {
  line1: "3 Sample Lane",
  line2: null,
  town: "London",
  county: null,
  postcode: Postcode.make("N1 1AA"),
}
const recipient = {
  id: "tenant",
  name: "Alex Example",
  email: "alex@example.org",
  serviceByEmailConsent: true,
  doNotEmail: false,
}
const charges = { councilTax: 0n, water: 0n, fuel: 0n, communications: 0n, fixedServices: 0n }
export const terms: RentReviewSource = {
  organisationId: "org",
  branchId: "branch",
  propertyId: "prop",
  tenancyId: TenancyId.make("ten_1"),
  version: 1,
  instructionId: "ins",
  tenancyType: "assured_periodic",
  reference: "T-123",
  jurisdiction: "england",
  statutoryRegime: "england_rra_2025",
  serviceLevel: "fully_managed",
  status: "active",
  vacateDate: null,
  ownersVerified: true,
  owners: [{ ...recipient, id: "landlord", name: "Sam Owner" }],
  tenants: [
    recipient,
    { ...recipient, id: "joint", name: "Robin Example", email: "robin@example.org" },
  ],
  agentName: "Sample Agency",
  agentEmail: "branch@example.org",
  agentPhone: "01234567890",
  agentAddress: address,
  address,
  landlordAddress: address,
  periodAnchor: "2025-01-01",
  originalTermStartDate: "2025-01-01",
  firstIncrease: null,
  lastIncrease: null,
  frequency: "monthly",
  rentPence: 100001n,
  depositPence: 110000n,
  charges,
  allowedServiceMethods: [
    "email_consented",
    "hand_delivery",
    "first_class_post",
    "recorded_plus_first_class",
  ],
  paymentMethod: "standing_order",
  paymentReference: "RENT",
  vatBps: 2000,
  feeBps: 1000,
  fixedFeePence: null,
  vatInclusive: false,
  nrlWithholding: false,
  reviewFeePence: 0n,
}
export const proposal: Proposal = {
  charges,
  effectiveDate: "2026-11-01",
  method: "hand_delivery",
  plannedDispatchAt: "2026-08-20T09:00:00.000Z",
  proposedRentPence: 111115n,
  mechanism: "section_13_form_4a",
  notes: "Comparable rent",
  comparables: [
    { address: "Nearby flat", source: "Achieved", rentPence: 115000n, observedOn: "2026-07-01" },
  ],
  instructionReference: null,
}
export const review: ReviewCase = {
  id: "ri_1",
  source: terms,
  version: 5,
  state: { ...initial, proposal, status: "NoticeReady" },
  updatedAt: new Date("2026-08-20T09:00:00.000Z"),
}
