import type { CertificateType, ProgrammeDefinition } from "@proply/contracts/compliance"
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../units"

export const COMPLIANCE_CONFIG = {
  thresholds: [60, 30, 14],
  gasWindowMonths: 2,
  gasMonths: 12,
  electricalMonths: 60,
  epcMonths: 120,
  gasLeadDays: 56,
  leadDays: 60,
  shortLeadDays: 7,
  annualMonths: 12,
  shortCycleMonths: 3,
  exemptionMonths: 60,
  temporaryMonths: 6,
  minimumBand: "E",
  remedialDays: 28,
  immediateDays: 1,
  deliveryDays: 28,
  attempts: 3,
  noticeHours: 24,
  approvalMs: 72 * HOUR_MS,
  tokenMs: 7 * DAY_MS,
  contractorUrl: "http://localhost:3001",
  sweepMs: HOUR_MS,
  retryMs: 5 * MINUTE_MS,
  batch: 100,
  maxOffset: 365,
  accessPackLimit: 60 * 1024 * 1024,
  epcThresholds: { A: 92, B: 81, C: 69, D: 55, E: 39, F: 21, G: 1 },
} as const
const C = COMPLIANCE_CONFIG

type Overrides = Partial<Omit<ProgrammeDefinition, "certificateType" | "label" | "frequencyMonths">>
const template = (
  certificateType: CertificateType,
  label: string,
  frequencyMonths: number,
  override: Overrides = {},
): ProgrammeDefinition => ({
  code: certificateType,
  certificateType,
  label,
  frequencyMonths,
  isStatutory: true,
  scope: "either",
  trade: "general",
  certifications: ["assessor"],
  defects: ["FRA_HIGH", "FRA_INTOLERABLE"],
  requiresReview: true,
  instructionDays: frequencyMonths <= C.shortCycleMonths ? C.shortLeadDays : C.leadDays,
  licensing: false,
  ...override,
})
const electrical = {
  trade: "electrical",
  certifications: ["niceic", "napit"],
  defects: ["C1", "C2", "FI", "C3"],
} as const
const licensing = { certifications: [], licensing: true, defects: ["CONDITION_BREACH"] } as const
const gas = { trade: "gas", certifications: ["gas_safe"], defects: ["ID", "AR", "NCS"] } as const
const plant = (key: CertificateType, label: string, override: Overrides = {}) =>
  template(key, label, C.annualMonths, {
    isStatutory: false,
    certifications: [],
    defects: ["FAULTY"],
    ...override,
  })
export const templates: readonly ProgrammeDefinition[] = [
  template("gas_safety_cp12", "Gas safety (CP12)", C.gasMonths, {
    ...gas,
    instructionDays: C.gasLeadDays,
  }),
  template("electrical_eicr", "Electrical safety (EICR)", C.electricalMonths, electrical),
  template("electrical_eic", "Electrical installation (EIC)", C.electricalMonths, electrical),
  template("epc", "Energy performance (EPC)", C.epcMonths, { scope: "property", defects: [] }),
  template("hmo_licence", "HMO licence", 60, licensing),
  template("additional_licensing", "Additional licence", 60, licensing),
  template("selective_licensing", "Selective licence", 60, licensing),
  template("landlord_registration", "Landlord registration", 60, licensing),
  template("rent_smart_wales", "Rent Smart Wales", 60, licensing),
  template("fire_risk_assessment", "Fire risk review", 12),
  template("fire_risk_assessment", "Full fire risk assessment", 36, { code: "fra_full" }),
  template("smoke_ventilation_aov", "Smoke ventilation (AOV)", 6),
  template("emergency_lighting_safety", "Emergency lighting test", 1),
  template("emergency_lighting_safety", "Emergency lighting drain test", 12, {
    code: "lighting_drain",
  }),
  template("fire_door_assessment", "Communal fire doors", 3),
  template("fire_door_assessment", "Flat entrance doors", 12, { code: "flat_entrance_doors" }),
  template("fire_alarm_grade_a", "Grade A fire alarm", 6),
  template("fire_alarm_grade_d", "Grade D fire alarm", 12),
  template("fire_equipment", "Fire equipment", 12),
  template("sprinkler_system", "Sprinklers", 12),
  template("legionella", "Legionella", 24),
  template("asbestos_check", "Asbestos reinspection", 12),
  template("smoke_alarm", "Smoke alarms", 12, { defects: ["FAULTY"], certifications: [] }),
  template("carbon_monoxide", "Carbon monoxide alarms", 12, {
    defects: ["FAULTY"],
    certifications: [],
  }),
  plant("boiler_service", "Boiler service", gas),
  plant("oil_safety_check", "Oil safety"),
  plant("hetas_solid_fuel", "Solid fuel", { trade: "solid_fuel", certifications: ["hetas"] }),
  plant("chimney_sweep", "Chimney sweep"),
  plant("air_source_heat_pump", "Air source heat pump", {
    trade: "fgas",
    certifications: ["fgas"],
  }),
  plant("hiu_service", "Heat interface unit"),
  plant("unvented_hot_water_cylinder", "Hot water cylinder"),
  plant("heat_recovery_system", "Heat recovery"),
  plant("piv_servicing", "Positive input ventilation"),
  plant("pat_testing", "Portable appliance test", { trade: "electrical" }),
  plant("building_insurance", "Buildings insurance"),
  plant("rent_guarantee_insurance", "Rent guarantee insurance"),
]
