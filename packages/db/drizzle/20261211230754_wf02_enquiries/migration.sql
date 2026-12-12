CREATE TABLE "viewing_enquiries" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"applicant_party_id" text NOT NULL,
	"requirement_id" text,
	"source" text NOT NULL,
	"reference" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "viewing_enquiry_source" CHECK ("source" in ('portal','enquiry'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "viewing_enquiries_organisation_id_source_reference_index" ON "viewing_enquiries" ("organisation_id","source","reference");--> statement-breakpoint
CREATE INDEX "viewing_enquiries_listing_id_created_at_index" ON "viewing_enquiries" ("listing_id","created_at");--> statement-breakpoint
ALTER TABLE "viewing_enquiries" ADD CONSTRAINT "viewing_enquiries_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id");--> statement-breakpoint
ALTER TABLE "viewing_enquiries" ADD CONSTRAINT "viewing_enquiries_applicant_party_id_parties_id_fkey" FOREIGN KEY ("applicant_party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "viewing_enquiries" ADD CONSTRAINT "viewing_enquiries_requirement_id_requirements_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id");