import { Effect } from "effect"
import type { SalesViewingInput } from "@proply/contracts/sales"
import { Database, parties, properties, propertyOwners, instructions, listings } from "@proply/db"
import { withOrganisation, type TestOrganisation } from "../appraisal/services/test-fixtures"
import { defaultSalesTerms } from "../appraisal/services/read-models"

export interface Scenario extends TestOrganisation {
  input: SalesViewingInput
  vendorId: string
  instructionId: string
}
export const scenario = <A, E, R>(test: (fixture: Scenario) => Effect.Effect<A, E, R>) =>
  withOrganisation((org) =>
    Effect.gen(function* () {
      const db = yield* Database
      const sql = db.$client
      const { organisationId, branchId, brandId } = org
      const propertyId = "prop_" + organisationId
      const instructionId = "ins_" + organisationId
      const listingId = "lst_" + organisationId
      const vendorId = "vendor_" + organisationId
      const applicantPartyId = "buyer_" + organisationId
      const input: SalesViewingInput = {
        organisationId,
        branchId,
        propertyId,
        listingId,
        applicantPartyId,
        viewingId: "view_" + organisationId,
        listingKind: "sale",
        amountPence: 25000000,
        currencyCode: "GBP",
        fundingType: "cash",
      }
      yield* db
        .insert(parties)
        .values([
          {
            id: vendorId,
            organisationId,
            displayName: "Vendor",
            kind: "person",
            email: "vendor@example.test",
          },
          {
            id: applicantPartyId,
            organisationId,
            displayName: "Buyer",
            kind: "person",
            email: "buyer@example.test",
          },
        ])
        .pipe(Effect.orDie)
      yield* db
        .insert(properties)
        .values({
          id: propertyId,
          organisationId,
          branchId,
          line1: "10 High Street",
          town: "London",
          postcode: "SW1A 1AA",
          tenure: "freehold",
        })
        .pipe(Effect.orDie)
      yield* db
        .insert(propertyOwners)
        .values({ propertyId, partyId: vendorId, role: "owner", sharePercent: 100 })
        .pipe(Effect.orDie)
      yield* db
        .insert(instructions)
        .values({
          id: instructionId,
          organisationId,
          branchId,
          brandId,
          reference: "S-11",
          kind: "sales",
          status: "active",
          propertyId,
          ownerPartyIds: [vendorId],
          terms: {
            ...defaultSalesTerms(),
            agencyType: "sole",
            feeType: "percentage",
            feeValue: 1.555,
            vatType: "exc_vat",
          },
        })
        .pipe(Effect.orDie)
      yield* db
        .insert(listings)
        .values({
          id: listingId,
          organisationId,
          propertyId,
          instructionId,
          kind: "sale",
          status: "available",
          onMarket: true,
          pricePence: 27000000,
          materialInfo: {
            priceOrRentPence: 27000000,
            priceQualifier: "asking_price",
            councilTaxBand: "D",
            tenure: "freehold",
            leaseYearsRemaining: null,
            groundRentPence: null,
            serviceChargePence: null,
            depositPence: null,
            rentFrequency: null,
          },
        })
        .pipe(Effect.orDie)
      return yield* test({ ...org, input, vendorId, instructionId }).pipe(
        Effect.ensuring(
          Effect.gen(function* () {
            yield* sql`delete from sales_deliveries where document_id in (select id from sales_documents where organisation_id=${organisationId})`
            yield* sql`delete from sales_documents where organisation_id=${organisationId}`
            yield* sql`delete from sale_price_adjustments where property_sale_id in (select id from property_sales where organisation_id=${organisationId})`
            yield* sql`delete from sale_chain_members where property_sale_id in (select id from property_sales where organisation_id=${organisationId})`
            yield* sql`delete from property_sales where organisation_id=${organisationId}`
            yield* sql`delete from sales_offers where organisation_id=${organisationId}`
            yield* sql`delete from sales_requests where organisation_id=${organisationId}`
            yield* sql`delete from solicitor_contacts where organisation_id=${organisationId}`
          }).pipe(Effect.orDie),
        ),
      )
    }),
  )
