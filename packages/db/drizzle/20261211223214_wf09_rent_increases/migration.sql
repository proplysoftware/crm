CREATE TABLE "rent_increase_cases" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"tenancy_id" text NOT NULL,
	"version" integer NOT NULL,
	"status" text NOT NULL,
	"source" jsonb NOT NULL,
	"state" jsonb NOT NULL,
	"effective_date" date,
	"current_rent_pence" bigint NOT NULL,
	"proposed_rent_pence" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rent_increase_positive_rent" CHECK ("current_rent_pence" > 0 AND "proposed_rent_pence" > 0),
	CONSTRAINT "rent_increase_consistent_state" CHECK ("status" = "state"->>'status' AND "version" > 0)
);
--> statement-breakpoint
CREATE TABLE "rent_increase_commands" (
	"scope" text,
	"key" text,
	"digest" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rent_increase_commands_pkey" PRIMARY KEY("scope","key")
);
--> statement-breakpoint
CREATE TABLE "rent_increase_documents" (
	"id" text PRIMARY KEY,
	"case_id" text NOT NULL,
	"kind" text NOT NULL,
	"hash" text NOT NULL,
	"base64" text NOT NULL,
	"voided" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rent_increase_history" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "rent_increase_history_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"case_id" text NOT NULL,
	"event" text NOT NULL,
	"actor" text,
	"note" text,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rent_increase_links" (
	"token_hash" text PRIMARY KEY,
	"case_id" text NOT NULL,
	"party_id" text NOT NULL,
	"audience" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"responded_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rent_increase_requests" (
	"id" text PRIMARY KEY,
	"case_id" text NOT NULL,
	"version" integer NOT NULL,
	"kind" text NOT NULL,
	"due" date NOT NULL,
	"payload" jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"retry_at" timestamp with time zone,
	"acknowledged_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rent_increase_revisions" (
	"id" text PRIMARY KEY,
	"case_id" text NOT NULL,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"tenancy_id" text NOT NULL,
	"version" integer NOT NULL,
	"change" jsonb NOT NULL,
	"effective_date" date NOT NULL,
	"reverses" text UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rent_increase_settings" (
	"organisation_id" text,
	"branch_id" text NOT NULL,
	"tenancy_id" text,
	"settings" jsonb NOT NULL,
	"next_review" date,
	"updated_by" text NOT NULL,
	"lifecycle_version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rent_increase_settings_pkey" PRIMARY KEY("organisation_id","tenancy_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "rent_increase_one_open" ON "rent_increase_cases" ("tenancy_id") WHERE "status" NOT IN ('LandlordDeclined','WithdrawnByLandlord','Invalidated','EffectiveAndApplied');--> statement-breakpoint
CREATE INDEX "rent_increase_cases_organisation_id_branch_id_id_index" ON "rent_increase_cases" ("organisation_id","branch_id","id");--> statement-breakpoint
CREATE INDEX "rent_increase_cases_tenancy_id_index" ON "rent_increase_cases" ("tenancy_id");--> statement-breakpoint
CREATE INDEX "rent_increase_cases_status_effective_date_index" ON "rent_increase_cases" ("status","effective_date");--> statement-breakpoint
CREATE INDEX "rent_increase_documents_case_id_index" ON "rent_increase_documents" ("case_id");--> statement-breakpoint
CREATE INDEX "rent_increase_history_case_id_id_index" ON "rent_increase_history" ("case_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_increase_active_link" ON "rent_increase_links" ("case_id","party_id") WHERE "revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "rent_increase_requests_due_retry_at_index" ON "rent_increase_requests" ("due","retry_at") WHERE "acknowledged_at" IS NULL AND "cancelled_at" IS NULL;--> statement-breakpoint
CREATE INDEX "rent_increase_requests_case_id_index" ON "rent_increase_requests" ("case_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rent_increase_revisions_case_id_version_index" ON "rent_increase_revisions" ("case_id","version");--> statement-breakpoint
CREATE INDEX "rent_increase_revisions_tenancy_id_effective_date_index" ON "rent_increase_revisions" ("tenancy_id","effective_date");--> statement-breakpoint
CREATE INDEX "rent_increase_settings_next_review_index" ON "rent_increase_settings" ("next_review");--> statement-breakpoint
ALTER TABLE "rent_increase_documents" ADD CONSTRAINT "rent_increase_documents_case_id_rent_increase_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "rent_increase_cases"("id");--> statement-breakpoint
ALTER TABLE "rent_increase_history" ADD CONSTRAINT "rent_increase_history_case_id_rent_increase_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "rent_increase_cases"("id");--> statement-breakpoint
ALTER TABLE "rent_increase_links" ADD CONSTRAINT "rent_increase_links_case_id_rent_increase_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "rent_increase_cases"("id");--> statement-breakpoint
ALTER TABLE "rent_increase_requests" ADD CONSTRAINT "rent_increase_requests_case_id_rent_increase_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "rent_increase_cases"("id");--> statement-breakpoint
ALTER TABLE "rent_increase_revisions" ADD CONSTRAINT "rent_increase_revisions_case_id_rent_increase_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "rent_increase_cases"("id");