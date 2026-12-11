CREATE TABLE "tenancies" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text NOT NULL,
	"instruction_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"application_id" text UNIQUE,
	"room_id" text,
	"landlord_party_id" text NOT NULL,
	"lead_tenant_id" text NOT NULL,
	"reference" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"jurisdiction" text DEFAULT 'england' NOT NULL,
	"tenancy_type" text NOT NULL,
	"is_hmo" boolean DEFAULT false NOT NULL,
	"service_level" text NOT NULL,
	"management_authority" text DEFAULT 'landlord_self_managed' NOT NULL,
	"start_date" date NOT NULL,
	"original_term_start_date" date NOT NULL,
	"term_months" integer,
	"end_date" date,
	"last_rent_increase_effective_date" date,
	"notice_served_date" date,
	"vacate_date" date,
	"break_clause_date" date,
	"renewal_reminder_date" date,
	"next_inspection_date" date,
	"rent_pence" bigint NOT NULL,
	"rent_frequency_count" integer DEFAULT 1 NOT NULL,
	"rent_frequency_unit" text NOT NULL,
	"first_rent_due_date" date NOT NULL,
	"next_rent_due_date" date,
	"tenant_bank_reference" text,
	"initial_fee_pence" bigint DEFAULT 0 NOT NULL,
	"management_fee_type" text,
	"management_fee_value" bigint,
	"vat_type" text DEFAULT 'exc_vat' NOT NULL,
	"landlord_statement_frequency" text DEFAULT 'monthly' NOT NULL,
	"next_statement_due_date" date,
	"next_pay_landlord_due_date" date,
	"letting_minimum_balance_pence" bigint DEFAULT 0 NOT NULL,
	"landlord_wal_pence" bigint,
	"deposit_pence" bigint NOT NULL,
	"deposit_held_by" text NOT NULL,
	"deposit_payer_party_id" text,
	"deposit_received_at" timestamp with time zone,
	"deposit_protected_at" timestamp with time zone,
	"prescribed_info_served_at" timestamp with time zone,
	"tdp_scheme" text DEFAULT 'none' NOT NULL,
	"tdp_reference" text,
	"tdp_deadline_at" date,
	"tdp_statutory_breach" boolean DEFAULT false NOT NULL,
	"section21_blocked" boolean DEFAULT false NOT NULL,
	"activated_at" timestamp with time zone,
	"terminated_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "tenancy_amounts" CHECK ("rent_pence" >= 0 AND "deposit_pence" >= 0 AND "initial_fee_pence" >= 0 AND "letting_minimum_balance_pence" >= 0 AND "management_fee_value" >= 0 AND "landlord_wal_pence" >= 0),
	CONSTRAINT "tenancy_interval" CHECK ("rent_frequency_count" > 0 AND "rent_frequency_unit" IN ('weekly','monthly') AND "first_rent_due_date" >= "original_term_start_date"),
	CONSTRAINT "tenancy_term" CHECK ("end_date" >= "start_date" AND "term_months" > 0),
	CONSTRAINT "tenancy_refs" CHECK (char_length("tenant_bank_reference") <= 40 AND char_length("tdp_reference") <= 40),
	CONSTRAINT "tenancy_room" CHECK ("room_id" IS NULL OR "is_hmo")
);
--> statement-breakpoint
CREATE TABLE "tenancy_parties" (
	"tenancy_id" text,
	"party_id" text,
	"role" text NOT NULL,
	"date_of_birth" date,
	"moved_in_date" date,
	"moved_out_date" date,
	"share_bps" integer,
	CONSTRAINT "tenancy_parties_pkey" PRIMARY KEY("tenancy_id","party_id"),
	CONSTRAINT "tenancy_party_role" CHECK ("role" IN ('lead_tenant','tenant','guarantor','permitted_occupier'))
);
--> statement-breakpoint
CREATE TABLE "tenancy_terms" (
	"id" text PRIMARY KEY,
	"tenancy_id" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"rent_pence" bigint NOT NULL,
	"term_months" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "tenancy_reference" ON "tenancies" ("organisation_id","reference");--> statement-breakpoint
CREATE INDEX "tenancy_branch_status" ON "tenancies" ("organisation_id","branch_id","status");--> statement-breakpoint
CREATE INDEX "tenancy_occupancy" ON "tenancies" ("property_id","room_id","status","start_date");--> statement-breakpoint
CREATE INDEX "tenancy_rent_schedule" ON "tenancies" ("organisation_id","status","next_rent_due_date");--> statement-breakpoint
CREATE UNIQUE INDEX "one_tenancy_lead" ON "tenancy_parties" ("tenancy_id") WHERE "role" = 'lead_tenant' AND "moved_out_date" IS NULL;--> statement-breakpoint
CREATE INDEX "tenancy_party_directory" ON "tenancy_parties" ("party_id","tenancy_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tenancy_term_start" ON "tenancy_terms" ("tenancy_id","start_date");--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_instruction_id_instructions_id_fkey" FOREIGN KEY ("instruction_id") REFERENCES "instructions"("id");--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_listing_id_listings_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id");--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_landlord_party_id_parties_id_fkey" FOREIGN KEY ("landlord_party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_lead_tenant_id_parties_id_fkey" FOREIGN KEY ("lead_tenant_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_deposit_payer_party_id_parties_id_fkey" FOREIGN KEY ("deposit_payer_party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "tenancy_parties" ADD CONSTRAINT "tenancy_parties_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "tenancy_parties" ADD CONSTRAINT "tenancy_parties_party_id_parties_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "tenancy_terms" ADD CONSTRAINT "tenancy_terms_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id") ON DELETE CASCADE;