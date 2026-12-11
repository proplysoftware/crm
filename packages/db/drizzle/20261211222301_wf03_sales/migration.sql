CREATE TABLE "property_sales" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"property_id" text NOT NULL,
	"buyer_party_id" text NOT NULL,
	"currency_code" text NOT NULL,
	"status" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"offer_id" text NOT NULL UNIQUE,
	"agreed_price_pence" bigint NOT NULL,
	"progression" jsonb NOT NULL,
	"contracts_exchanged_at" date,
	"completed_at" date,
	"fallen_through_date" date,
	"fallen_through_reason" text,
	CONSTRAINT "sale_price_positive" CHECK ("agreed_price_pence" > 0),
	CONSTRAINT "sale_status_dates" CHECK (
    "status" in ('in_progress','exchanged','completed','fallen_through')
    and ("status" = 'completed') = ("completed_at" is not null)
    and ("status" = 'fallen_through') = ("fallen_through_date" is not null)
    and ("status" = 'fallen_through') = ("fallen_through_reason" is not null)
    and ("status" = 'fallen_through' or ("status" = 'in_progress') = ("contracts_exchanged_at" is null)))
);
--> statement-breakpoint
CREATE TABLE "sale_chain_members" (
	"id" text PRIMARY KEY,
	"property_sale_id" text NOT NULL,
	"position" integer NOT NULL,
	"is_subject_anchor" boolean NOT NULL,
	"linked_property_sale_id" text,
	"external_chain_id" text,
	"details" jsonb,
	CONSTRAINT "sale_anchor_link" CHECK (
    ("is_subject_anchor" and "position"=0 and "linked_property_sale_id" is not null and "linked_property_sale_id"="property_sale_id" and "details" is null)
    or (not "is_subject_anchor" and "position"<>0 and "linked_property_sale_id" is null and "details" is not null))
);
--> statement-breakpoint
CREATE TABLE "sale_price_adjustments" (
	"id" text PRIMARY KEY,
	"property_sale_id" text NOT NULL,
	"previous_price_pence" bigint NOT NULL,
	"new_price_pence" bigint NOT NULL,
	"delta_pence" bigint NOT NULL,
	"reason" text NOT NULL,
	"effective_date" date NOT NULL,
	"deed_of_variation_ref" text,
	"approved_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_adjustment_delta" CHECK ("delta_pence"="new_price_pence"-"previous_price_pence" and "delta_pence" <> 0)
);
--> statement-breakpoint
CREATE TABLE "sales_deliveries" (
	"id" text PRIMARY KEY,
	"document_id" text NOT NULL,
	"email" text,
	"status" text NOT NULL,
	"reference" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_documents" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"offer_id" text NOT NULL,
	"property_sale_id" text,
	"kind" text NOT NULL,
	"version" integer NOT NULL,
	"recipient" text NOT NULL,
	"name" text NOT NULL,
	"pdf" text NOT NULL,
	"sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_offers" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"property_id" text NOT NULL,
	"buyer_party_id" text NOT NULL,
	"currency_code" text NOT NULL,
	"status" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"amount_pence" bigint NOT NULL,
	"viewing_id" text,
	"parent_offer_id" text,
	"thread_root_offer_id" text NOT NULL,
	"revision_number" integer NOT NULL,
	"terms" jsonb NOT NULL,
	CONSTRAINT "sales_offer_positive" CHECK ("amount_pence" >= 100),
	CONSTRAINT "sales_offer_status" CHECK ("status" in ('pending','relayed_to_vendor','countered','revised','financially_verified','accepted','declined','withdrawn','contracts_exchanged'))
);
--> statement-breakpoint
CREATE TABLE "sales_requests" (
	"organisation_id" text,
	"branch_id" text NOT NULL,
	"request_key" text,
	"fingerprint" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_requests_pkey" PRIMARY KEY("organisation_id","request_key")
);
--> statement-breakpoint
CREATE TABLE "solicitor_contacts" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"firm_key" text NOT NULL,
	"firm_name" text NOT NULL,
	"contact_name" text NOT NULL,
	"address" text NOT NULL,
	"phone" text,
	"email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "solicitor_reachable" CHECK ("phone" is not null or "email" is not null)
);
--> statement-breakpoint
CREATE INDEX "property_sales_organisation_id_branch_id_created_at_index" ON "property_sales" ("organisation_id","branch_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "one_live_sale_per_listing" ON "property_sales" ("listing_id") WHERE "status" in ('in_progress','exchanged','completed');--> statement-breakpoint
CREATE UNIQUE INDEX "sale_chain_position" ON "sale_chain_members" ("property_sale_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_chain_external" ON "sale_chain_members" ("property_sale_id","external_chain_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_chain_anchor" ON "sale_chain_members" ("property_sale_id") WHERE "is_subject_anchor";--> statement-breakpoint
CREATE INDEX "sale_price_adjustments_property_sale_id_index" ON "sale_price_adjustments" ("property_sale_id");--> statement-breakpoint
CREATE INDEX "sales_deliveries_status_next_attempt_at_index" ON "sales_deliveries" ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "sales_deliveries_document_id_index" ON "sales_deliveries" ("document_id");--> statement-breakpoint
CREATE INDEX "sales_documents_offer_id_index" ON "sales_documents" ("offer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_document_version" ON "sales_documents" ("property_sale_id","kind","version","recipient");--> statement-breakpoint
CREATE INDEX "sales_offers_organisation_id_branch_id_created_at_index" ON "sales_offers" ("organisation_id","branch_id","created_at");--> statement-breakpoint
CREATE INDEX "sales_offers_listing_id_status_index" ON "sales_offers" ("listing_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_viewing_once" ON "sales_offers" ("organisation_id","viewing_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_thread_revision" ON "sales_offers" ("thread_root_offer_id","revision_number");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_single_child" ON "sales_offers" ("parent_offer_id");--> statement-breakpoint
CREATE INDEX "solicitor_contacts_organisation_id_firm_key_index" ON "solicitor_contacts" ("organisation_id","firm_key");--> statement-breakpoint
ALTER TABLE "property_sales" ADD CONSTRAINT "property_sales_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id");--> statement-breakpoint
ALTER TABLE "property_sales" ADD CONSTRAINT "property_sales_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "property_sales" ADD CONSTRAINT "property_sales_buyer_party_id_parties_id_fkey" FOREIGN KEY ("buyer_party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "property_sales" ADD CONSTRAINT "property_sales_offer_id_sales_offers_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "sales_offers"("id");--> statement-breakpoint
ALTER TABLE "sale_chain_members" ADD CONSTRAINT "sale_chain_members_property_sale_id_property_sales_id_fkey" FOREIGN KEY ("property_sale_id") REFERENCES "property_sales"("id");--> statement-breakpoint
ALTER TABLE "sale_chain_members" ADD CONSTRAINT "sale_chain_members_BkEYEWpTrUXK_fkey" FOREIGN KEY ("linked_property_sale_id") REFERENCES "property_sales"("id");--> statement-breakpoint
ALTER TABLE "sale_price_adjustments" ADD CONSTRAINT "sale_price_adjustments_property_sale_id_property_sales_id_fkey" FOREIGN KEY ("property_sale_id") REFERENCES "property_sales"("id");--> statement-breakpoint
ALTER TABLE "sales_deliveries" ADD CONSTRAINT "sales_deliveries_document_id_sales_documents_id_fkey" FOREIGN KEY ("document_id") REFERENCES "sales_documents"("id");--> statement-breakpoint
ALTER TABLE "sales_documents" ADD CONSTRAINT "sales_documents_offer_id_sales_offers_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "sales_offers"("id");--> statement-breakpoint
ALTER TABLE "sales_documents" ADD CONSTRAINT "sales_documents_property_sale_id_property_sales_id_fkey" FOREIGN KEY ("property_sale_id") REFERENCES "property_sales"("id");--> statement-breakpoint
ALTER TABLE "sales_offers" ADD CONSTRAINT "sales_offers_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id");--> statement-breakpoint
ALTER TABLE "sales_offers" ADD CONSTRAINT "sales_offers_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "sales_offers" ADD CONSTRAINT "sales_offers_buyer_party_id_parties_id_fkey" FOREIGN KEY ("buyer_party_id") REFERENCES "parties"("id");