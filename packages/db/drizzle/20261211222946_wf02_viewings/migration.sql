CREATE TABLE "diary_events" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text NOT NULL,
	"assigned_user_id" text NOT NULL,
	"kind" text NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"busy" boolean NOT NULL,
	"status" text NOT NULL,
	"key_set_id" text,
	"access_blocked_reason" text,
	CONSTRAINT "diary_slot" CHECK ("end_at" > "start_at")
);
--> statement-breakpoint
CREATE TABLE "interested_applicants" (
	"listing_id" text,
	"applicant_party_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "interested_applicants_pkey" PRIMARY KEY("listing_id","applicant_party_id")
);
--> statement-breakpoint
CREATE TABLE "key_checkouts" (
	"id" text PRIMARY KEY,
	"key_set_id" text NOT NULL,
	"diary_event_id" text,
	"viewing_id" text,
	"holder_user_id" text,
	"work_order_id" text,
	"contractor_id" text,
	"decant_id" text,
	"holder_party_id" text,
	"expected_return_at" timestamp with time zone NOT NULL,
	"checked_out_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by_user_id" text,
	"lost" boolean DEFAULT false NOT NULL,
	CONSTRAINT "custody_source" CHECK (num_nonnulls("viewing_id","work_order_id","decant_id") = 1 and ("viewing_id" is null) = ("diary_event_id" is null) and ("viewing_id" is null) = ("holder_user_id" is null) and ("work_order_id" is null) = ("contractor_id" is null) and ("decant_id" is null) = ("holder_party_id" is null))
);
--> statement-breakpoint
CREATE TABLE "key_sets" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text,
	"block_id" text,
	"tag" text NOT NULL,
	"status" text DEFAULT 'checked_in' NOT NULL,
	"lost_at" timestamp with time zone,
	"reported_by_user_id" text,
	"last_holder_user_id" text,
	"incident_viewing_id" text,
	"incident_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "key_target" CHECK (num_nonnulls("property_id", "block_id") = 1),
	CONSTRAINT "key_status" CHECK ("status" in ('checked_in','checked_out','lost'))
);
--> statement-breakpoint
CREATE TABLE "property_matches" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"requirement_id" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "requirements" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"applicant_party_id" text NOT NULL,
	"kind" text NOT NULL,
	"qualification" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "viewing_defaults" (
	"listing_id" text PRIMARY KEY,
	"access" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "viewing_feedback" (
	"viewing_id" text PRIMARY KEY,
	"feedback" jsonb NOT NULL,
	"owner_report" jsonb,
	"shared_with_owner_at" timestamp with time zone,
	"shared_by_user_id" text,
	"owner_viewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "viewing_site_visits" (
	"id" text PRIMARY KEY,
	"listing_id" text NOT NULL,
	"viewing_mode" text NOT NULL,
	"max_capacity" integer,
	"access" jsonb NOT NULL,
	"tenancy_id" text,
	"affected_occupier_party_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"occupant_notice_sent_at" timestamp with time zone,
	"occupant_notice_channel" text,
	"notice_proof" text,
	"notice_waiver_party_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"occupant_confirmed_at" timestamp with time zone,
	"occupant_confirmed_by" text,
	"occupant_access_mode" text,
	"occupant_access_refused" boolean DEFAULT false NOT NULL,
	"agent_confirmed_at" timestamp with time zone,
	"agent_confirmed_by" text,
	"reschedule_request" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "viewing_tokens" (
	"digest" text PRIMARY KEY,
	"viewing_id" text NOT NULL,
	"diary_event_id" text NOT NULL,
	"party_id" text NOT NULL,
	"role" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "viewings" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"property_id" text NOT NULL,
	"listing_kind" text NOT NULL,
	"applicant_party_id" text NOT NULL,
	"requirement_id" text,
	"match_id" text,
	"source" text NOT NULL,
	"enquiry_id" text,
	"diary_event_id" text NOT NULL,
	"parent_viewing_id" text,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"provisional" boolean NOT NULL,
	"status" text NOT NULL,
	"listing_status_at_booking" text NOT NULL,
	"guard_overridden_by_user_id" text,
	"guard_override_reason" text,
	"notify_applicant" boolean NOT NULL,
	"notify_property_owner" boolean NOT NULL,
	"applicant_confirmed_at" timestamp with time zone,
	"applicant_confirmed_by" text,
	"reschedule_request" text,
	"attended_at" timestamp with time zone,
	"no_show_at" timestamp with time zone,
	"recorded_by_user_id" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" text,
	"cancellation_reason" text,
	"follow_up_days" integer,
	"follow_up_due_at" timestamp with time zone,
	"outcome" text DEFAULT 'awaiting_follow_up' NOT NULL,
	"converted_offer_id" text,
	"conversion_fingerprint" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "viewing_slot" CHECK ("end_at" > "start_at"),
	CONSTRAINT "viewing_outcome" CHECK ("outcome" IN ('awaiting_follow_up','not_known','further_viewing','made_offer','not_interested','no_show','requested_more_info','under_consideration','consulting_with_partner','shortlisted','left_message')),
	CONSTRAINT "viewing_status" CHECK ("status" IN ('provisional','awaiting_tenant_notice','awaiting_confirmation','confirmed','attended','no_show','cancelled')),
	CONSTRAINT "viewing_converted" CHECK ("converted_offer_id" IS NULL OR ("status"='attended' AND "outcome"='made_offer' AND "conversion_fingerprint" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "strict_diary_overlap_block" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "allow_unaccompanied_viewings" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "manager_viewing_override" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "diary_events_organisation_id_assigned_user_id_start_at_index" ON "diary_events" ("organisation_id","assigned_user_id","start_at");--> statement-breakpoint
CREATE INDEX "diary_events_property_id_start_at_index" ON "diary_events" ("property_id","start_at");--> statement-breakpoint
CREATE INDEX "diary_events_key_set_id_start_at_index" ON "diary_events" ("key_set_id","start_at");--> statement-breakpoint
CREATE UNIQUE INDEX "key_checkouts_key_set_id_index" ON "key_checkouts" ("key_set_id") WHERE "closed_at" is null;--> statement-breakpoint
CREATE INDEX "key_checkouts_diary_event_id_index" ON "key_checkouts" ("diary_event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "key_sets_organisation_id_branch_id_tag_index" ON "key_sets" ("organisation_id","branch_id","tag");--> statement-breakpoint
CREATE INDEX "key_sets_property_id_index" ON "key_sets" ("property_id");--> statement-breakpoint
CREATE UNIQUE INDEX "property_matches_listing_id_requirement_id_index" ON "property_matches" ("listing_id","requirement_id");--> statement-breakpoint
CREATE INDEX "requirements_organisation_id_applicant_party_id_kind_index" ON "requirements" ("organisation_id","applicant_party_id","kind");--> statement-breakpoint
CREATE INDEX "viewing_site_visits_listing_id_index" ON "viewing_site_visits" ("listing_id");--> statement-breakpoint
CREATE INDEX "viewing_site_visits_tenancy_id_index" ON "viewing_site_visits" ("tenancy_id");--> statement-breakpoint
CREATE INDEX "viewing_tokens_viewing_id_role_index" ON "viewing_tokens" ("viewing_id","role");--> statement-breakpoint
CREATE INDEX "viewing_tokens_diary_event_id_role_index" ON "viewing_tokens" ("diary_event_id","role");--> statement-breakpoint
CREATE INDEX "viewings_organisation_id_branch_id_start_at_index" ON "viewings" ("organisation_id","branch_id","start_at");--> statement-breakpoint
CREATE INDEX "viewings_listing_id_start_at_index" ON "viewings" ("listing_id","start_at");--> statement-breakpoint
CREATE INDEX "viewings_diary_event_id_index" ON "viewings" ("diary_event_id");--> statement-breakpoint
CREATE INDEX "viewings_applicant_party_id_no_show_at_index" ON "viewings" ("applicant_party_id","no_show_at");--> statement-breakpoint
CREATE INDEX "viewings_organisation_id_branch_id_follow_up_due_at_index" ON "viewings" ("organisation_id","branch_id","follow_up_due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "viewings_organisation_id_enquiry_id_index" ON "viewings" ("organisation_id","enquiry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "viewings_organisation_id_listing_kind_converted_offer_id_index" ON "viewings" ("organisation_id","listing_kind","converted_offer_id");--> statement-breakpoint
ALTER TABLE "diary_events" ADD CONSTRAINT "diary_events_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "diary_events" ADD CONSTRAINT "diary_events_key_set_id_key_sets_id_fkey" FOREIGN KEY ("key_set_id") REFERENCES "key_sets"("id");--> statement-breakpoint
ALTER TABLE "interested_applicants" ADD CONSTRAINT "interested_applicants_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id");--> statement-breakpoint
ALTER TABLE "interested_applicants" ADD CONSTRAINT "interested_applicants_applicant_party_id_parties_id_fkey" FOREIGN KEY ("applicant_party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "key_checkouts" ADD CONSTRAINT "key_checkouts_key_set_id_key_sets_id_fkey" FOREIGN KEY ("key_set_id") REFERENCES "key_sets"("id");--> statement-breakpoint
ALTER TABLE "key_checkouts" ADD CONSTRAINT "key_checkouts_diary_event_id_diary_events_id_fkey" FOREIGN KEY ("diary_event_id") REFERENCES "diary_events"("id");--> statement-breakpoint
ALTER TABLE "key_checkouts" ADD CONSTRAINT "key_checkouts_viewing_id_viewings_id_fkey" FOREIGN KEY ("viewing_id") REFERENCES "viewings"("id");--> statement-breakpoint
ALTER TABLE "key_sets" ADD CONSTRAINT "key_sets_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "property_matches" ADD CONSTRAINT "property_matches_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id");--> statement-breakpoint
ALTER TABLE "property_matches" ADD CONSTRAINT "property_matches_requirement_id_requirements_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id");--> statement-breakpoint
ALTER TABLE "requirements" ADD CONSTRAINT "requirements_applicant_party_id_parties_id_fkey" FOREIGN KEY ("applicant_party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "viewing_defaults" ADD CONSTRAINT "viewing_defaults_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id");--> statement-breakpoint
ALTER TABLE "viewing_feedback" ADD CONSTRAINT "viewing_feedback_viewing_id_viewings_id_fkey" FOREIGN KEY ("viewing_id") REFERENCES "viewings"("id");--> statement-breakpoint
ALTER TABLE "viewing_site_visits" ADD CONSTRAINT "viewing_site_visits_id_diary_events_id_fkey" FOREIGN KEY ("id") REFERENCES "diary_events"("id");--> statement-breakpoint
ALTER TABLE "viewing_site_visits" ADD CONSTRAINT "viewing_site_visits_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id");--> statement-breakpoint
ALTER TABLE "viewing_tokens" ADD CONSTRAINT "viewing_tokens_viewing_id_viewings_id_fkey" FOREIGN KEY ("viewing_id") REFERENCES "viewings"("id");--> statement-breakpoint
ALTER TABLE "viewing_tokens" ADD CONSTRAINT "viewing_tokens_diary_event_id_diary_events_id_fkey" FOREIGN KEY ("diary_event_id") REFERENCES "diary_events"("id");--> statement-breakpoint
ALTER TABLE "viewing_tokens" ADD CONSTRAINT "viewing_tokens_party_id_parties_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "viewings" ADD CONSTRAINT "viewings_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id");--> statement-breakpoint
ALTER TABLE "viewings" ADD CONSTRAINT "viewings_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "viewings" ADD CONSTRAINT "viewings_applicant_party_id_parties_id_fkey" FOREIGN KEY ("applicant_party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "viewings" ADD CONSTRAINT "viewings_requirement_id_requirements_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id");--> statement-breakpoint
ALTER TABLE "viewings" ADD CONSTRAINT "viewings_match_id_property_matches_id_fkey" FOREIGN KEY ("match_id") REFERENCES "property_matches"("id");--> statement-breakpoint
ALTER TABLE "viewings" ADD CONSTRAINT "viewings_diary_event_id_viewing_site_visits_id_fkey" FOREIGN KEY ("diary_event_id") REFERENCES "viewing_site_visits"("id");