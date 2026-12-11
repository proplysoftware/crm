import { Effect, Layer } from "effect"

import {
  BranchId,
  type EpcBand,
  IsoDate,
  type LegKind,
  type LettingsTermsPatch,
  type MaterialInfoPartA,
  OrganisationId,
  Pence,
  Postcode,
  type SalesTermsPatch,
  type StaffActor,
  type StaffPermission,
  type StaffRole,
  UserId,
  type ValuationType,
} from "@proply/contracts/appraisal"
import {
  branches,
  comparableEvidence,
  Database,
  eq,
  instructions,
  propertyIntelligence,
  propertyMedia,
  staffMemberships,
} from "@proply/db"

import { VerificationProviders } from "../../integrations/verification"
import type { VerificationProvider } from "../../integrations/verification"
import { addLondonDays, londonDate } from "../domain"
import { listingUpdateMaterialInfo } from "./listings"
import { ServicesTest, slotFrom, type TestOrganisation, withOrganisation } from "./test-fixtures"
import {
  valuationBook,
  valuationComplete,
  valuationConvertToInstructions,
  valuationUpdateLettingsLeg,
  valuationUpdateSalesLeg,
} from "./valuations"

export const providersLayer = (extra: ReadonlyArray<VerificationProvider> = []) =>
  Layer.succeed(
    VerificationProviders,
    VerificationProviders.fromProviders(extra, "manual", null, false),
  )

export const ScenarioServices = (extra: ReadonlyArray<VerificationProvider> = []) =>
  Layer.mergeAll(ServicesTest, providersLayer(extra))

export const withScenarioOrganisation = <A, E, R>(
  use: (organisation: TestOrganisation) => Effect.Effect<A, E, R>,
) =>
  withOrganisation((organisation) =>
    use(organisation).pipe(
      Effect.ensuring(
        Effect.gen(function* () {
          const db = yield* Database
          const sql = db.$client
          yield* sql`DELETE FROM report_view_events WHERE report_version_id IN (SELECT id FROM valuation_report_versions WHERE organisation_id = ${organisation.organisationId})`
        }).pipe(Effect.orDie),
      ),
    ),
  )

export const staffActor = (
  organisation: TestOrganisation,
  key: string,
  role: StaffRole,
  permissions: ReadonlyArray<StaffPermission> = [],
): Effect.Effect<StaffActor, never, Database> =>
  Effect.gen(function* () {
    const db = yield* Database
    const userId = `usr_${key}_${organisation.organisationId}`
    yield* db
      .insert(staffMemberships)
      .values({
        userId,
        organisationId: organisation.organisationId,
        role,
        branchIds: [organisation.branchId],
        permissions: [...permissions],
      })
      .onConflictDoNothing()
      .pipe(Effect.orDie)
    return {
      userId: UserId.make(userId),
      organisationId: OrganisationId.make(organisation.organisationId),
      role,
      branchIds: [BranchId.make(organisation.branchId)],
      permissions: [...permissions],
    }
  })

export const setBranch = (
  organisation: TestOrganisation,
  changes: Partial<typeof branches.$inferInsert>,
) =>
  Effect.gen(function* () {
    const db = yield* Database
    yield* db
      .update(branches)
      .set(changes)
      .where(eq(branches.id, organisation.branchId))
      .pipe(Effect.orDie)
  })

const SALES_TERMS: SalesTermsPatch = {
  recommendedAmountPence: Pence.make(45_000_000),
  lowAmountPence: Pence.make(43_000_000),
  highAmountPence: Pence.make(47_000_000),
  priceQualifier: "guide_price",
  agencyType: "sole",
  feeType: "percentage",
  feeValue: 1.5,
  vatType: "inc_vat",
  contractLengthWeeks: 12,
  noticePeriodDays: 14,
}

const LETTINGS_TERMS: LettingsTermsPatch = {
  recommendedRentPence: Pence.make(200_000),
  lowRentPence: Pence.make(190_000),
  highRentPence: Pence.make(210_000),
  rentFrequency: "monthly",
  proposedServiceLevel: "fully_managed",
  managementFeeType: "percentage",
  managementFeeValue: 12,
  vatType: "inc_vat",
}

export interface PricedValuation {
  readonly valuationId: string
  readonly propertyId: string
  readonly ownerPartyId: string
  readonly version: number
}

export const pricedValuation = (
  organisation: TestOrganisation,
  options: {
    readonly valuationType?: ValuationType
    readonly sales?: SalesTermsPatch
    readonly lettings?: LettingsTermsPatch
    readonly ownerEmail?: string
  } = {},
) =>
  Effect.gen(function* () {
    const actor = organisation.actor
    const valuationType = options.valuationType ?? "sales"
    const booked = yield* valuationBook(actor, {
      branchId: BranchId.make(organisation.branchId),
      brandId: organisation.brandId,
      propertyId: null,
      newProperty: {
        address: {
          line1: `${Math.floor(Math.random() * 900) + 10} Scenario Road`,
          line2: null,
          town: "London",
          county: null,
          postcode: Postcode.make("N1 2HR"),
          uprn: null,
        },
        propertyType: "terraced",
        bedrooms: 3,
        tenure: "freehold",
      },
      owners: [
        {
          existingPartyId: null,
          kind: "person",
          displayName: "Olive Owner",
          email: options.ownerEmail ?? `olive.${organisation.organisationId}@example.test`,
          phone: null,
          marketingConsent: false,
          sharePercent: 100,
          role: "owner",
        },
      ],
      valuationType,
      provisional: false,
      slot: slotFrom(48, organisation.valuerId),
      lettingsValuerUserId: null,
      leadSource: "phone",
      moveReason: null,
      desiredMoveTimeframe: null,
      acknowledgeDuplicates: true,
    })
    let current = yield* valuationComplete(actor, booked.id, booked.version)
    if (valuationType !== "lettings") {
      current = yield* valuationUpdateSalesLeg(actor, {
        valuationId: booked.id,
        expectedVersion: current.version,
        terms: { ...SALES_TERMS, ...options.sales },
      })
    }
    if (valuationType !== "sales") {
      current = yield* valuationUpdateLettingsLeg(actor, {
        valuationId: booked.id,
        expectedVersion: current.version,
        terms: { ...LETTINGS_TERMS, ...options.lettings },
      })
    }
    const owner = current.owners[0]
    if (owner === undefined) return yield* Effect.die("Scenario valuation has no owner")
    const priced: PricedValuation = {
      valuationId: current.id,
      propertyId: current.property.id,
      ownerPartyId: owner.id,
      version: current.version,
    }
    return priced
  })

export const addComparables = (
  valuationId: string,
  legKind: LegKind,
  amounts: ReadonlyArray<number>,
) =>
  Effect.gen(function* () {
    const db = yield* Database
    if (amounts.length === 0) return
    yield* db
      .insert(comparableEvidence)
      .values(
        amounts.map((amountPence, index) => ({
          id: `cmp_${valuationId}_${legKind}_${index}`,
          valuationId,
          legKind,
          kind: legKind === "sales" ? "sold" : "let",
          source: "manual",
          address: `${index + 1} Nearby Street`,
          postcode: "N1 2HS",
          amountPence,
          rentFrequency: legKind === "lettings" ? "monthly" : null,
          transactedOn: "2026-06-01",
          attribution: legKind === "sales" ? "Source: manual entry." : null,
        })),
      )
      .pipe(Effect.orDie)
  })

export const instruct = (
  organisation: TestOrganisation,
  priced: PricedValuation,
  legs: ReadonlyArray<LegKind>,
) =>
  Effect.gen(function* () {
    const created = yield* valuationConvertToInstructions(organisation.actor, {
      valuationId: priced.valuationId,
      expectedVersion: priced.version,
      legs,
    })
    const byKind = (kind: LegKind) =>
      created.find((instruction) => instruction.kind === kind)?.id ?? null
    return { sales: byKind("sales"), lettings: byKind("lettings") }
  })

export const setEpc = (
  propertyId: string,
  epc: { readonly band: EpcBand; readonly currentRating: number; readonly expiresOn: string },
) =>
  Effect.gen(function* () {
    const db = yield* Database
    const value = {
      band: epc.band,
      currentRating: epc.currentRating,
      potentialRating: null,
      certificateNumber: null,
      lodgedOn: null,
      expiresOn: epc.expiresOn,
      floorAreaSqM: null,
    }
    yield* db
      .insert(propertyIntelligence)
      .values({
        propertyId,
        capability: "epc",
        value,
        provider: "manual",
        fetchedAt: new Date(),
        manual: true,
      })
      .onConflictDoUpdate({
        target: [propertyIntelligence.propertyId, propertyIntelligence.capability],
        set: { value },
      })
      .pipe(Effect.orDie)
  })

export const addPhoto = (organisation: TestOrganisation, propertyId: string) =>
  Effect.gen(function* () {
    const db = yield* Database
    const id = `med_${propertyId}_${Math.random().toString(36).slice(2, 8)}`
    yield* db
      .insert(propertyMedia)
      .values({
        id,
        organisationId: organisation.organisationId,
        propertyId,
        kind: "photo",
        visibility: "internal",
        fileName: "front.jpg",
      })
      .pipe(Effect.orDie)
    return id
  })

export const materialInfoFor = (kind: LegKind): MaterialInfoPartA =>
  kind === "sales"
    ? {
        priceOrRentPence: Pence.make(45_000_000),
        priceQualifier: "guide_price",
        councilTaxBand: "D",
        tenure: "freehold",
        leaseYearsRemaining: null,
        groundRentPence: null,
        serviceChargePence: null,
        depositPence: null,
        rentFrequency: null,
      }
    : {
        priceOrRentPence: Pence.make(200_000),
        priceQualifier: null,
        councilTaxBand: "D",
        tenure: "freehold",
        leaseYearsRemaining: null,
        groundRentPence: null,
        serviceChargePence: null,
        depositPence: Pence.make(230_000),
        rentFrequency: "monthly",
      }

export const prepareListing = (
  organisation: TestOrganisation,
  instructionId: string,
  kind: LegKind,
  propertyId: string,
) =>
  Effect.gen(function* () {
    const db = yield* Database
    const listing = yield* db.query.listings
      .findFirst({ where: { instructionId } })
      .pipe(Effect.orDie)
    if (listing === undefined) return yield* Effect.die("Scenario listing is missing")
    const photo = yield* addPhoto(organisation, propertyId)
    return yield* listingUpdateMaterialInfo(organisation.actor, {
      listingId: listing.id,
      materialInfo: materialInfoFor(kind),
      primaryPhotoMediaId: photo,
    })
  })

export const epcValidFor = (years: number) =>
  addLondonDays(londonDate(new Date()), Math.round(years * 365))

export const isoDate = (value: string) => IsoDate.make(value)

export const instructionRow = (instructionId: string) =>
  Effect.gen(function* () {
    const db = yield* Database
    const row = yield* db.query.instructions
      .findFirst({ where: { id: instructionId } })
      .pipe(Effect.orDie)
    if (row === undefined) return yield* Effect.die("Scenario instruction is missing")
    return row
  })

export const backdateInstruction = (
  instructionId: string,
  changes: Partial<typeof instructions.$inferInsert>,
) =>
  Effect.gen(function* () {
    const db = yield* Database
    yield* db
      .update(instructions)
      .set(changes)
      .where(eq(instructions.id, instructionId))
      .pipe(Effect.orDie)
  })
