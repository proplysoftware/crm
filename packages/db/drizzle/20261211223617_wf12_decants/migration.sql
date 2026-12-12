CREATE TABLE "decant_cases" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text NOT NULL,
	"tenancy_id" text NOT NULL,
	"reference" text NOT NULL,
	"search_text" text NOT NULL,
	"active" boolean NOT NULL,
	"marketing_hold" boolean NOT NULL,
	"version" integer NOT NULL,
	"state" jsonb NOT NULL,
	"next_check_at" timestamp with time zone,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "decant_changes" (
	"organisation_id" text NOT NULL,
	"case_id" text,
	"version" integer,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"body" jsonb NOT NULL,
	"digest" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"detail" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "decant_changes_pkey" PRIMARY KEY("case_id","version")
);
--> statement-breakpoint
CREATE TABLE "decant_handoffs" (
	"id" text PRIMARY KEY,
	"case_id" text NOT NULL,
	"version" integer NOT NULL,
	"topic" text NOT NULL,
	"payload" jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"acknowledged_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "decant_links" (
	"hash" text PRIMARY KEY,
	"case_id" text NOT NULL,
	"version" integer NOT NULL,
	"kind" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "decant_hold" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "decant_one_active_per_tenancy" ON "decant_cases" ("organisation_id","tenancy_id") WHERE "active";--> statement-breakpoint
CREATE UNIQUE INDEX "decant_reference" ON "decant_cases" ("organisation_id","reference");--> statement-breakpoint
CREATE INDEX "decant_queue" ON "decant_cases" ("organisation_id","branch_id","active","reference");--> statement-breakpoint
CREATE INDEX "decant_watch" ON "decant_cases" ("next_check_at");--> statement-breakpoint
CREATE INDEX "decant_property_holds" ON "decant_cases" ("property_id","marketing_hold");--> statement-breakpoint
CREATE UNIQUE INDEX "decant_request" ON "decant_changes" ("organisation_id","actor","idempotency_key");--> statement-breakpoint
CREATE INDEX "decant_handoff_due" ON "decant_handoffs" ("acknowledged_at","next_attempt_at");--> statement-breakpoint
CREATE UNIQUE INDEX "decant_handoff_source" ON "decant_handoffs" ("case_id","version","topic");--> statement-breakpoint
CREATE INDEX "decant_link_case" ON "decant_links" ("case_id","kind");--> statement-breakpoint
ALTER TABLE "decant_cases" ADD CONSTRAINT "decant_cases_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "decant_cases" ADD CONSTRAINT "decant_cases_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "decant_changes" ADD CONSTRAINT "decant_changes_case_id_decant_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "decant_cases"("id");--> statement-breakpoint
ALTER TABLE "decant_handoffs" ADD CONSTRAINT "decant_handoffs_case_id_decant_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "decant_cases"("id");--> statement-breakpoint
ALTER TABLE "decant_links" ADD CONSTRAINT "decant_links_case_id_decant_cases_id_fkey" FOREIGN KEY ("case_id") REFERENCES "decant_cases"("id");