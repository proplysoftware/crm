CREATE TABLE "arrears_bank_checks" (
	"organisation_id" text,
	"branch_id" text,
	"bank_account_id" text,
	"day" date,
	"confirmed_at" timestamp with time zone,
	"actor_id" text,
	"evidence" text,
	"aborted" boolean DEFAULT false NOT NULL,
	CONSTRAINT "arrears_bank_checks_pkey" PRIMARY KEY("organisation_id","branch_id","bank_account_id","day")
);
--> statement-breakpoint
CREATE TABLE "arrears_base_rates" (
	"organisation_id" text,
	"branch_id" text,
	"effective_date" date,
	"verified_through" date NOT NULL,
	"base_rate_bps" integer NOT NULL,
	"actor_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "arrears_base_rates_pkey" PRIMARY KEY("organisation_id","branch_id","effective_date")
);
--> statement-breakpoint
CREATE TABLE "arrears_cases" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"tenancy_id" text NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"state" jsonb NOT NULL,
	"policy" jsonb NOT NULL,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "arrears_commands" (
	"organisation_id" text,
	"branch_id" text NOT NULL,
	"command_key" text,
	"digest" text NOT NULL,
	"actor_id" text NOT NULL,
	"target_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "arrears_commands_pkey" PRIMARY KEY("organisation_id","command_key")
);
--> statement-breakpoint
CREATE TABLE "arrears_cycles" (
	"id" text PRIMARY KEY,
	"case_id" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "arrears_deliveries" (
	"id" text PRIMARY KEY,
	"case_id" text NOT NULL,
	"dedupe_key" text NOT NULL UNIQUE,
	"party_id" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"channel" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"purpose" text NOT NULL,
	"destination" text,
	"fingerprint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"day" date NOT NULL,
	"delivered_at" timestamp with time zone,
	"receipt" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "arrears_postings" (
	"id" text PRIMARY KEY,
	"case_id" text NOT NULL,
	"cycle_id" text NOT NULL,
	"posting" jsonb NOT NULL,
	"journal_id" text NOT NULL,
	"dedupe_key" text NOT NULL UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "arrears_residents" (
	"case_id" text,
	"party_id" text,
	"user_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "arrears_residents_pkey" PRIMARY KEY("case_id","party_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "arrears_cases_organisation_id_tenancy_id_index" ON "arrears_cases" ("organisation_id","tenancy_id");--> statement-breakpoint
CREATE INDEX "arrears_cases_organisation_id_branch_id_id_index" ON "arrears_cases" ("organisation_id","branch_id","id");--> statement-breakpoint
CREATE INDEX "arrears_cases_reviewed_at_index" ON "arrears_cases" ("reviewed_at");--> statement-breakpoint
CREATE INDEX "arrears_cycles_case_id_index" ON "arrears_cycles" ("case_id");--> statement-breakpoint
CREATE INDEX "arrears_deliveries_case_id_status_index" ON "arrears_deliveries" ("case_id","status");--> statement-breakpoint
CREATE INDEX "arrears_deliveries_status_next_attempt_at_index" ON "arrears_deliveries" ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "arrears_postings_case_id_cycle_id_index" ON "arrears_postings" ("case_id","cycle_id");--> statement-breakpoint
CREATE INDEX "arrears_residents_user_id_index" ON "arrears_residents" ("user_id");--> statement-breakpoint
ALTER TABLE "arrears_bank_checks" ADD CONSTRAINT "arrears_bank_checks_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "arrears_base_rates" ADD CONSTRAINT "arrears_base_rates_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "arrears_cases" ADD CONSTRAINT "arrears_cases_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "arrears_cases" ADD CONSTRAINT "arrears_cases_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "arrears_commands" ADD CONSTRAINT "arrears_commands_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "arrears_cycles" ADD CONSTRAINT "arrears_cycles_case_id_arrears_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "arrears_cases"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "arrears_deliveries" ADD CONSTRAINT "arrears_deliveries_case_id_arrears_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "arrears_cases"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "arrears_postings" ADD CONSTRAINT "arrears_postings_case_id_arrears_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "arrears_cases"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "arrears_residents" ADD CONSTRAINT "arrears_residents_case_id_arrears_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "arrears_cases"("id") ON DELETE CASCADE;