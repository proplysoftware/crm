CREATE TABLE "viewing_lockboxes" (
	"listing_id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text NOT NULL,
	"sealed_code" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "viewing_lockboxes" ADD CONSTRAINT "viewing_lockboxes_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "viewing_lockboxes" ADD CONSTRAINT "viewing_lockboxes_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");