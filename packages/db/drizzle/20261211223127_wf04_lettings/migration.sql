CREATE TABLE "tenancy_application_applicants" (
	"application_id" text,
	"party_id" text,
	"role" text NOT NULL,
	"date_of_birth" date,
	CONSTRAINT "tenancy_application_applicants_pkey" PRIMARY KEY("application_id","party_id")
);
--> statement-breakpoint
CREATE TABLE "holding_deposits" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"application_id" text NOT NULL UNIQUE,
	"property_id" text NOT NULL,
	"room_id" text,
	"amount_pence" bigint NOT NULL,
	"entry_id" text NOT NULL UNIQUE,
	"payment_reference" text NOT NULL,
	"received_on" date NOT NULL,
	"agreement_deadline_at" date NOT NULL,
	"extension_evidence" text,
	"status" text DEFAULT 'received' NOT NULL,
	"ground" text,
	"decision_on" date,
	"notice_due" date,
	"notice_sent_at" timestamp with time zone,
	"refund_due" date,
	"disposition_evidence" text,
	"disposed_at" timestamp with time zone,
	"settlement_id" text,
	CONSTRAINT "holding_amount" CHECK ("amount_pence">0)
);
--> statement-breakpoint
CREATE TABLE "letting_checks" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"subject_id" text NOT NULL,
	"party_id" text NOT NULL,
	"kind" text NOT NULL,
	"result" text NOT NULL,
	"evidence" text NOT NULL,
	"method" text,
	"checked_on" date NOT NULL,
	"expires_on" date,
	"follow_up_on" date,
	"annual_income_pence" bigint,
	"officer_id" text NOT NULL,
	"current" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "letting_move_ins" (
	"tenancy_id" text PRIMARY KEY,
	"agreement_id" text UNIQUE,
	"deed_id" text UNIQUE,
	"representative_id" text,
	"written_terms_proof" text,
	"replacement_proof" text,
	"licence_capacity" integer,
	"deposit_invoice_id" text,
	"rent_invoice_id" text,
	"fee_invoice_id" text,
	"deposit_proof" text,
	"pi_proof" text,
	"pi_recipients" text[],
	"inspection" jsonb,
	"keys_released_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "letting_reminders" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"subject_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"due_on" date NOT NULL,
	"urgent" boolean NOT NULL,
	"task_id" text,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "letting_requests" (
	"organisation_id" text,
	"branch_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"request_id" text,
	"digest" text NOT NULL,
	"entity_id" text NOT NULL,
	"entity_type" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "letting_requests_pkey" PRIMARY KEY("organisation_id","request_id")
);
--> statement-breakpoint
CREATE TABLE "lettings_offers" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"listing_id" text NOT NULL,
	"instruction_id" text NOT NULL,
	"property_id" text NOT NULL,
	"room_id" text,
	"is_hmo" boolean NOT NULL,
	"tenancy_type" text NOT NULL,
	"start_date" date NOT NULL,
	"term_months" integer,
	"rent_pence" bigint NOT NULL,
	"rent_frequency_unit" text NOT NULL,
	"rent_frequency_count" integer NOT NULL,
	"reference" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applicant_party_id" text NOT NULL,
	"viewing_id" text,
	"pets" boolean NOT NULL,
	"smokers" boolean NOT NULL,
	"conditions" text
);
--> statement-breakpoint
CREATE TABLE "tenancy_applications" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"listing_id" text NOT NULL,
	"instruction_id" text NOT NULL,
	"property_id" text NOT NULL,
	"room_id" text,
	"is_hmo" boolean NOT NULL,
	"tenancy_type" text NOT NULL,
	"start_date" date NOT NULL,
	"term_months" integer,
	"rent_pence" bigint NOT NULL,
	"rent_frequency_unit" text NOT NULL,
	"rent_frequency_count" integer NOT NULL,
	"reference" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"offer_id" text UNIQUE,
	"lead_tenant_id" text NOT NULL,
	"deposit_pence" bigint NOT NULL,
	"converted_tenancy_id" text UNIQUE,
	CONSTRAINT "application_link" CHECK (("status" = 'accepted') = ("converted_tenancy_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "application_one_lead" ON "tenancy_application_applicants" ("application_id") WHERE "role" = 'lead_tenant';--> statement-breakpoint
CREATE UNIQUE INDEX "holding_deposit_reservation" ON "holding_deposits" ("property_id",coalesce("room_id",'')) WHERE "disposed_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "current_letting_check" ON "letting_checks" ("subject_id","party_id","kind") WHERE "current";--> statement-breakpoint
CREATE INDEX "letting_due" ON "letting_reminders" ("due_on") WHERE "closed_at" IS NULL AND "task_id" IS NULL;--> statement-breakpoint
CREATE INDEX "letting_reminders_subject" ON "letting_reminders" ("subject_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "lettings_viewing_once" ON "lettings_offers" ("organisation_id","viewing_id");--> statement-breakpoint
CREATE INDEX "lettings_offers_queue" ON "lettings_offers" ("organisation_id","branch_id","status");--> statement-breakpoint
CREATE INDEX "lettings_offers_listing" ON "lettings_offers" ("listing_id");--> statement-breakpoint
CREATE INDEX "tenancy_application_queue" ON "tenancy_applications" ("organisation_id","branch_id","status");--> statement-breakpoint
CREATE INDEX "tenancy_application_occupancy" ON "tenancy_applications" ("property_id","room_id","status");--> statement-breakpoint
ALTER TABLE "tenancy_application_applicants" ADD CONSTRAINT "tenancy_application_applicants_0xbRZZcqNqAX_fkey" FOREIGN KEY ("application_id") REFERENCES "tenancy_applications"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tenancy_application_applicants" ADD CONSTRAINT "tenancy_application_applicants_party_id_parties_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "holding_deposits" ADD CONSTRAINT "holding_deposits_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "holding_deposits" ADD CONSTRAINT "holding_deposits_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "holding_deposits" ADD CONSTRAINT "holding_deposits_application_id_tenancy_applications_id_fkey" FOREIGN KEY ("application_id") REFERENCES "tenancy_applications"("id");--> statement-breakpoint
ALTER TABLE "holding_deposits" ADD CONSTRAINT "holding_deposits_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "letting_checks" ADD CONSTRAINT "letting_checks_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "letting_checks" ADD CONSTRAINT "letting_checks_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "letting_checks" ADD CONSTRAINT "letting_checks_party_id_parties_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "letting_move_ins" ADD CONSTRAINT "letting_move_ins_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "letting_move_ins" ADD CONSTRAINT "letting_move_ins_representative_id_parties_id_fkey" FOREIGN KEY ("representative_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "letting_reminders" ADD CONSTRAINT "letting_reminders_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "letting_reminders" ADD CONSTRAINT "letting_reminders_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "lettings_offers" ADD CONSTRAINT "lettings_offers_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "lettings_offers" ADD CONSTRAINT "lettings_offers_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "lettings_offers" ADD CONSTRAINT "lettings_offers_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id");--> statement-breakpoint
ALTER TABLE "lettings_offers" ADD CONSTRAINT "lettings_offers_instruction_id_instructions_id_fkey" FOREIGN KEY ("instruction_id") REFERENCES "instructions"("id");--> statement-breakpoint
ALTER TABLE "lettings_offers" ADD CONSTRAINT "lettings_offers_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "lettings_offers" ADD CONSTRAINT "lettings_offers_applicant_party_id_parties_id_fkey" FOREIGN KEY ("applicant_party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "tenancy_applications" ADD CONSTRAINT "tenancy_applications_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "tenancy_applications" ADD CONSTRAINT "tenancy_applications_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "tenancy_applications" ADD CONSTRAINT "tenancy_applications_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id");--> statement-breakpoint
ALTER TABLE "tenancy_applications" ADD CONSTRAINT "tenancy_applications_instruction_id_instructions_id_fkey" FOREIGN KEY ("instruction_id") REFERENCES "instructions"("id");--> statement-breakpoint
ALTER TABLE "tenancy_applications" ADD CONSTRAINT "tenancy_applications_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "tenancy_applications" ADD CONSTRAINT "tenancy_applications_offer_id_lettings_offers_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "lettings_offers"("id");--> statement-breakpoint
ALTER TABLE "tenancy_applications" ADD CONSTRAINT "tenancy_applications_lead_tenant_id_parties_id_fkey" FOREIGN KEY ("lead_tenant_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "tenancy_applications" ADD CONSTRAINT "tenancy_applications_converted_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("converted_tenancy_id") REFERENCES "tenancies"("id");