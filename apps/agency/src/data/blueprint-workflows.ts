import type { IncidentUpdate } from "@proply/ui/components/incident-banner"
import type { CarrierEvent } from "@proply/ui/components/order-tracker"
import type { UploadTrayFile } from "@proply/ui/components/upload-tray"
import type { BranchId } from "./lettings-applicants"

export const WORKFLOW_CONFIG = {
  pencePerPound: 100,
  coolingOffDays: 14,
  emergencyOutOfHoursFloatCapPence: 250000,
  dayMs: 86_400_000,
  hourMs: 3_600_000,
} as const

export function formatGbpFromPence(pence: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  }).format(pence / WORKFLOW_CONFIG.pencePerPound)
}

export type DecantType = "EmergencyTemporary" | "PlannedTemporary" | "Permanent"

export type RentTreatmentModel =
  | "model_a_full_abatement"
  | "model_b_rent_continues_funded"
  | "model_c_partial_abatement"

export type DecantStatus =
  | "triggered"
  | "vulnerability_assessed"
  | "insurer_approved"
  | "placed"
  | "remedial_works"
  | "habitability_signoff"
  | "returned"

export const RENT_TREATMENT_META: Record<
  RentTreatmentModel,
  { label: string; shortLabel: string; summary: string }
> = {
  model_a_full_abatement: {
    label: "Model A — Full Rent Abatement (100%)",
    shortLabel: "Model A (100% Abated)",
    summary:
      "Primary rent suspended 100%; WF-11 arrears hard-suppressed; tenant self-sources stay.",
  },
  model_b_rent_continues_funded: {
    label: "Model B — Rent Continues + Funded Alternative",
    shortLabel: "Model B (Insurer Funded)",
    summary:
      "Primary rent continues; insurer or landlord funds 100% of temporary housing and subsistence.",
  },
  model_c_partial_abatement: {
    label: "Model C — Partial Uninhabitability Abatement",
    shortLabel: "Model C (Partial Abatement)",
    summary:
      "Habitable in situ with agreed percentage abatement; WF-11 suppressed on abated portion.",
  },
}

export interface DecantCaseRecord {
  id: string
  reference: string
  tenancyRef: string
  propertyAddress: string
  postcode: string
  branchId: BranchId
  tenantNames: string
  landlordName: string
  decantType: DecantType
  triggerHazard: string
  awaabsLawDeadlineHours: number | null
  status: DecantStatus
  trackerStepIndex: number
  checklistDoneCount: number
  vulnerabilityFlags: string[]
  suitabilityNotes: string
  accommodationProvider: string
  accommodationAddress: string
  nightlyRatePence: number
  rentTreatmentModel: RentTreatmentModel
  rentAbatementBps: number
  wf11ArrearsSuppressed: boolean
  insurerName: string
  insurerClaimRef: string
  insurerApprovedCapPence: number
  spendToDatePence: number
  displacementStartDate: string
  targetReturnDate: string
  checkoutExtensionAlert: boolean
  trackerEvents: CarrierEvent[]
  incidentUpdates: IncidentUpdate[]
  initialDocuments: UploadTrayFile[]
}

export const INITIAL_DECANT_CASES: DecantCaseRecord[] = [
  {
    id: "dec-1201",
    reference: "DEC-2026-019",
    tenancyRef: "TEN-1042",
    propertyAddress: "Flat 9, 44 Grosvenor Hill, Mayfair",
    postcode: "W1K 3QQ",
    branchId: "mayfair",
    tenantNames: "Clara & Thomas Lind (2 children)",
    landlordName: "Grosvenor Estates Ltd",
    decantType: "EmergencyTemporary",
    triggerHazard: "Burst rising main & Category 1 HHSRS damp hazard (Awaab's Law 24h emergency)",
    awaabsLawDeadlineHours: 14,
    status: "remedial_works",
    trackerStepIndex: 4,
    checklistDoneCount: 4,
    vulnerabilityFlags: [
      "2 children under 10 (W1 school catchment <= 20 min)",
      "Medication refrigeration required",
      "Self-catering kitchen required (> 7 nights)",
    ],
    suitabilityNotes:
      "2-bed serviced apartment with full kitchen and dedicated fridge secured 0.4 miles from school.",
    accommodationProvider: "Mayfair Residence Serviced Suites",
    accommodationAddress: "Suite 4B, 19 Carlos Place, W1K 2AL",
    nightlyRatePence: 29500,
    rentTreatmentModel: "model_b_rent_continues_funded",
    rentAbatementBps: 0,
    wf11ArrearsSuppressed: true,
    insurerName: "Aviva Buildings Residential",
    insurerClaimRef: "AVV-BLD-2026-88412",
    insurerApprovedCapPence: 950000,
    spendToDatePence: 531000,
    displacementStartDate: "03 Dec 2026",
    targetReturnDate: "21 Dec 2026",
    checkoutExtensionAlert: true,
    trackerEvents: [
      {
        id: "ev-1",
        day: "Today",
        time: "09:40",
        title: "Dehumidifier moisture check logged; plasterboard replacement 75% complete",
        location: "Flat 9, 44 Grosvenor Hill",
      },
      {
        id: "ev-2",
        day: "08 Dec",
        time: "16:15",
        title: "T-5d extension alert triggered; loss adjuster reviewing 5-night cap uplift",
        location: "Aviva Buildings Claim AVV-BLD-2026-88412",
      },
      {
        id: "ev-3",
        day: "04 Dec",
        time: "11:20",
        title: "DecantAgreement signed, closing meter readings logged, contractor key set issued",
        location: "Suite 4B, 19 Carlos Place",
      },
      {
        id: "ev-4",
        day: "03 Dec",
        time: "19:05",
        title: "Emergency agency override authorised within £2,500 out-of-hours float cap",
        location: "Mayfair Branch Duty Desk",
      },
    ],
    incidentUpdates: [
      {
        id: "iu-1",
        stage: "investigating",
        at: "17:45",
        message:
          "Emergency callout logged for burst rising main affecting kitchen and bedroom ceiling.",
      },
      {
        id: "iu-2",
        stage: "identified",
        at: "19:05",
        message:
          "Category 1 HHSRS damp and electrical hazard confirmed; Awaab's Law 24h emergency decant triggered.",
      },
      {
        id: "iu-3",
        stage: "monitoring",
        at: "10:15",
        message:
          "Family placed in W1K serviced suite; dehumidification and EICR re-test in progress for 21 Dec return.",
      },
    ],
    initialDocuments: [
      { name: "Aviva-Loss-Adjuster-Cap-Approval-88412.pdf", size: 1_240_000 },
      { name: "Signed-Decant-Agreement-TEN-1042.pdf", size: 860_000 },
      { name: "Mayfair-Residence-Invoice-Week1-2.pdf", size: 540_000 },
    ],
  },
  {
    id: "dec-1202",
    reference: "DEC-2026-020",
    tenancyRef: "TEN-1071",
    propertyAddress: "62 Abingdon Road, Kensington",
    postcode: "W8 6AP",
    branchId: "kensington",
    tenantNames: "Hannah & Benji Morris",
    landlordName: "Fiona McAllister",
    decantType: "PlannedTemporary",
    triggerHazard: "Full consumer-unit rewire & licensed asbestos floor-tile remediation",
    awaabsLawDeadlineHours: null,
    status: "habitability_signoff",
    trackerStepIndex: 5,
    checklistDoneCount: 5,
    vulnerabilityFlags: [
      "1 domestic dog (licensed pet-friendly flat)",
      "Remote work high-speed broadband required",
    ],
    suitabilityNotes:
      "Pet-friendly portfolio void flat in W8 allocated under temporary licence addendum; TDP untouched.",
    accommodationProvider: "Agency Portfolio Void Unit",
    accommodationAddress: "Flat 2, 14 Scarsdale Villas, W8 6PR",
    nightlyRatePence: 0,
    rentTreatmentModel: "model_a_full_abatement",
    rentAbatementBps: 10000,
    wf11ArrearsSuppressed: true,
    insurerName: "Landlord Funded Planned Works",
    insurerClaimRef: "LL-DIRECT-W8-020",
    insurerApprovedCapPence: 320000,
    spendToDatePence: 195000,
    displacementStartDate: "18 Nov 2026",
    targetReturnDate: "15 Dec 2026",
    checkoutExtensionAlert: false,
    trackerEvents: [
      {
        id: "ev-21",
        day: "Today",
        time: "08:50",
        title: "Clearance air-test certificate & satisfactory EICR uploaded for final sign-off",
        location: "62 Abingdon Road, W8 6AP",
      },
      {
        id: "ev-22",
        day: "07 Dec",
        time: "14:00",
        title: "7-day formal return notice served to tenants with joint check-in inspection slot",
        location: "Kensington Property Management",
      },
      {
        id: "ev-23",
        day: "18 Nov",
        time: "10:00",
        title: "Model A 100% rent abatement activated; WF-11 arrears chasing suppressed",
        location: "Client Accounting Ledger",
      },
    ],
    incidentUpdates: [
      {
        id: "iu-21",
        stage: "identified",
        at: "09:00",
        message:
          "Planned asbestos tile removal and full rewire scheduled with 14 days advance notice.",
      },
      {
        id: "iu-22",
        stage: "monitoring",
        at: "14:30",
        message:
          "Works completed; post-works habitability inspection and re-opening meters booked for 15 Dec.",
      },
    ],
    initialDocuments: [
      { name: "Asbestos-4-Stage-Clearance-Cert-W8.pdf", size: 1_820_000 },
      { name: "Satisfactory-EICR-62-Abingdon-Rd.pdf", size: 910_000 },
    ],
  },
  {
    id: "dec-1203",
    reference: "DEC-2026-021",
    tenancyRef: "TEN-1095",
    propertyAddress: "104 Westferry Road, Canary Wharf",
    postcode: "E14 8QB",
    branchId: "canary-wharf",
    tenantNames: "Elena & Marco Rossi",
    landlordName: "Thames Residential Holdings",
    decantType: "Permanent",
    triggerHazard: "Local Authority Prohibition Order following structural balcony failure",
    awaabsLawDeadlineHours: 48,
    status: "placed",
    trackerStepIndex: 3,
    checklistDoneCount: 3,
    vulnerabilityFlags: [
      "Step-free lift access required (mobility aid)",
      "Guaranteed right of permanent rehousing / mutual surrender",
    ],
    suitabilityNotes:
      "Staging apartment confirmed while Deed of Mutual Surrender and WF-04 replacement tenancy execute.",
    accommodationProvider: "Canary Wharf Corporate Apartments",
    accommodationAddress: "Apt 1804, 10 Park Drive, E14 9ZW",
    nightlyRatePence: 21500,
    rentTreatmentModel: "model_a_full_abatement",
    rentAbatementBps: 10000,
    wf11ArrearsSuppressed: true,
    insurerName: "Zurich Block Buildings Cover",
    insurerClaimRef: "ZUR-BLK-2026-4419",
    insurerApprovedCapPence: 1800000,
    spendToDatePence: 344000,
    displacementStartDate: "01 Dec 2026",
    targetReturnDate: "15 Jan 2027 (Permanent)",
    checkoutExtensionAlert: false,
    trackerEvents: [
      {
        id: "ev-31",
        day: "Yesterday",
        time: "15:10",
        title: "Replacement tenancy offer accepted on step-free E14 portfolio unit",
        location: "Canary Wharf Lettings Desk",
      },
      {
        id: "ev-32",
        day: "02 Dec",
        time: "12:00",
        title: "Deed of Mutual Surrender drafted; TDP deposit transfer schedule prepared",
        location: "Document Vault",
      },
    ],
    incidentUpdates: [
      {
        id: "iu-31",
        stage: "investigating",
        at: "11:00",
        message: "Structural engineer flagged external balcony support fracture.",
      },
      {
        id: "iu-32",
        stage: "identified",
        at: "16:20",
        message:
          "Local Authority Prohibition Order issued; escalated to Permanent Decant with 100% rent suspension.",
      },
    ],
    initialDocuments: [
      { name: "LA-Prohibition-Order-104-Westferry.pdf", size: 1_450_000 },
      { name: "Zurich-Block-Insurer-Approval-4419.pdf", size: 780_000 },
    ],
  },
  {
    id: "dec-1204",
    reference: "DEC-2026-022",
    tenancyRef: "TEN-1088",
    propertyAddress: "18B Pan Peninsula Square, Canary Wharf",
    postcode: "E14 9HN",
    branchId: "canary-wharf",
    tenantNames: "Rohan Deshmukh",
    landlordName: "Daniel & Mei Chen",
    decantType: "PlannedTemporary",
    triggerHazard: "Main bathroom stack leak (2nd bathroom habitable in situ)",
    awaabsLawDeadlineHours: null,
    status: "insurer_approved",
    trackerStepIndex: 2,
    checklistDoneCount: 2,
    vulnerabilityFlags: ["In-situ stay elected by tenant", "30% partial rent abatement agreed"],
    suitabilityNotes:
      "No physical relocation required; 30% rent abatement applied on abated days with WF-11 partial guard.",
    accommodationProvider: "In-Situ Partial Abatement",
    accommodationAddress: "18B Pan Peninsula Square, E14 9HN",
    nightlyRatePence: 0,
    rentTreatmentModel: "model_c_partial_abatement",
    rentAbatementBps: 3000,
    wf11ArrearsSuppressed: true,
    insurerName: "Landlord Direct Abatement",
    insurerClaimRef: "LL-ABATE-E14-022",
    insurerApprovedCapPence: 120000,
    spendToDatePence: 58000,
    displacementStartDate: "09 Dec 2026",
    targetReturnDate: "19 Dec 2026",
    checkoutExtensionAlert: false,
    trackerEvents: [
      {
        id: "ev-41",
        day: "Today",
        time: "10:05",
        title: "30% Model C abatement credit journal posted to Module 13 ledger",
        location: "Client Accounting",
      },
    ],
    incidentUpdates: [
      {
        id: "iu-41",
        stage: "monitoring",
        at: "09:30",
        message: "En-suite bathroom strip-out underway; main bathroom remains operational in situ.",
      },
    ],
    initialDocuments: [{ name: "Model-C-Partial-Abatement-Agreement-E14.pdf", size: 420_000 }],
  },
]
