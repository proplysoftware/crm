import type { LicensingRequirement } from "@proply/contracts/appraisal"
import { Effect } from "effect"
import { and, Database, eq, properties, propertyIntelligence } from "@proply/db"
import { Outbox } from "../platform"
import { type Case, definitionId, loadCase, programmeRow } from "./repository"
import { templates } from "./config"
import { assess } from "./domain"

const launchChecks = templates.filter((d) => d.certificateType === "epc" || d.licensing)

export const registeredLettingChecks = Effect.fn("Compliance.lettingChecks")(function* (
  organisationId: string,
  propertyId: string,
  hmo: boolean,
  requirement?: LicensingRequirement,
) {
  const db = yield* Database
  const rows = yield* db.query.complianceProgrammes
    .findMany({
      where: {
        organisationId,
        propertyId,
        programmeDefId: { in: launchChecks.map((d) => definitionId(organisationId, d.code)) },
      },
      columns: { id: true },
    })
    .pipe(Effect.orDie)
  const cases = yield* Effect.forEach(rows, (r) =>
    programmeRow(r.id, organisationId, false).pipe(Effect.flatMap(loadCase), Effect.orDie),
  )
  const energy = cases.find((c) => c.def.certificateType === "epc")
  const cert = energy?.verified?.data.certificate
  const report = cert?.energy
  const exemption = report?.exemption
  const licences = cases.filter((c) => c.def.licensing && !c.p.notApplicable)
  const types = licences.map((c) => c.def.certificateType)
  const coversRequired =
    (!hmo || types.includes("hmo_licence") || types.includes("additional_licensing")) &&
    (requirement !== "mandatory_hmo" || types.includes("hmo_licence")) &&
    (requirement !== "additional" || types.includes("additional_licensing")) &&
    (requirement !== "selective" || types.includes("selective_licensing"))
  return {
    hasEpc: Boolean(energy),
    epc:
      energy &&
      !energy.p.paused &&
      !energy.p.notApplicable &&
      cert &&
      report &&
      energy.verified?.status === "complete"
        ? { band: report.band, currentRating: report.currentRating, expiresOn: cert.expiry }
        : null,
    exemption:
      energy &&
      exemption &&
      !energy.verified?.data.exemptionInvalidatedAt &&
      energy.ownerIds.includes(exemption.ownerPartyId)
        ? exemption
        : null,
    licenceHeld: licences.length
      ? coversRequired &&
        licences.every(
          (c) => !c.p.paused && assess(c.p, c.current, c.verified, c.ownerIds, c.today).verified,
        )
      : null,
  }
})

export const syncEpc = Effect.fn("Compliance.syncEpc")(function* (c: Case) {
  const propertyId = c.p.propertyId
  if (!propertyId || c.def.certificateType !== "epc") return
  const db = yield* Database
  const cert = c.verified?.data.certificate
  const energy = cert?.energy
  const exemption = energy?.exemption
  const active =
    exemption &&
    !c.verified?.data.exemptionInvalidatedAt &&
    c.ownerIds.includes(exemption.ownerPartyId)
  const fields = {
    registerRef: exemption?.registerRef,
    exemptionType: exemption?.exemptionType,
    registeredOn: exemption?.registeredOn,
    expiresOn: exemption?.expiresOn,
  }
  yield* db
    .update(properties)
    .set({ meesExemption: active ? fields : null })
    .where(and(eq(properties.id, propertyId), eq(properties.organisationId, c.p.organisationId)))
    .pipe(Effect.orDie)
  const capability = "epc:manual"
  if (cert && energy) {
    const value = {
      band: energy.band,
      currentRating: energy.currentRating,
      potentialRating: energy.potentialRating,
      certificateNumber: energy.certificateNumber,
      lodgedOn: cert.inspectionDate,
      expiresOn: cert.expiry,
      floorAreaSqM: null,
    }
    const update = {
      value,
      provider: "compliance",
      fetchedAt: c.at,
      expiresAt: null,
      manual: true,
      attribution: null,
    }
    yield* db
      .insert(propertyIntelligence)
      .values({ propertyId, capability, ...update })
      .onConflictDoUpdate({
        target: [propertyIntelligence.propertyId, propertyIntelligence.capability],
        set: update,
      })
      .pipe(Effect.orDie)
  } else {
    yield* db
      .delete(propertyIntelligence)
      .where(
        and(
          eq(propertyIntelligence.propertyId, propertyId),
          eq(propertyIntelligence.capability, capability),
          eq(propertyIntelligence.provider, "compliance"),
        ),
      )
      .pipe(Effect.orDie)
  }
  const outbox = yield* Outbox
  yield* outbox.enqueue({
    organisationId: c.p.organisationId,
    branchId: c.p.branchId,
    entity: "property",
    entityId: propertyId,
    topic: "property.epc_status.recorded",
  })
})
