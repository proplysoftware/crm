CREATE TABLE "deposit_review_links" (
	"tenancy_id" text NOT NULL,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"token_hash" text PRIMARY KEY,
	"party_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "tenancy_lifecycle_events" (
	"tenancy_id" text,
	"organisation_id" text,
	"branch_id" text NOT NULL,
	"version" integer,
	"actor" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"topic" text NOT NULL,
	"command" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "tenancy_lifecycle_events_pkey" PRIMARY KEY("organisation_id","tenancy_id","version")
);
--> statement-breakpoint
CREATE TABLE "tenancy_lifecycles" (
	"tenancy_id" text,
	"organisation_id" text,
	"branch_id" text NOT NULL,
	"state" jsonb NOT NULL,
	"next_action_on" date,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "tenancy_lifecycles_pkey" PRIMARY KEY("organisation_id","tenancy_id")
);
--> statement-breakpoint
CREATE INDEX "deposit_review_links_organisation_id_tenancy_id_index" ON "deposit_review_links" ("organisation_id","tenancy_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wf05_once" ON "tenancy_lifecycle_events" ("organisation_id","tenancy_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "tenancy_lifecycles_next_action_on_tenancy_id_index" ON "tenancy_lifecycles" ("next_action_on","tenancy_id");--> statement-breakpoint
ALTER TABLE "deposit_review_links" ADD CONSTRAINT "deposit_review_links_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "tenancy_lifecycle_events" ADD CONSTRAINT "tenancy_lifecycle_events_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "tenancy_lifecycles" ADD CONSTRAINT "tenancy_lifecycles_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");