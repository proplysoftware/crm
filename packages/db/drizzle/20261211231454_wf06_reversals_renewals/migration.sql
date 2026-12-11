CREATE TABLE "maintenance_renewals" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"contractor_id" text NOT NULL,
	"kind" text NOT NULL,
	"credential_hash" text NOT NULL,
	"token_hash" text NOT NULL UNIQUE,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	"state" jsonb,
	"content" text,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" text,
	"decision" text,
	"reason" text,
	CONSTRAINT "maintenance_renewal_evidence" CHECK (num_nonnulls("submitted_at","state","content") IN (0, 3)),
	CONSTRAINT "maintenance_renewal_decision" CHECK (num_nonnulls("reviewed_at","reviewed_by","decision","reason") IN (0, 4))
);
--> statement-breakpoint
DROP INDEX "maintenance_post_once";--> statement-breakpoint
ALTER TABLE "maintenance_postings" ADD COLUMN "reversed_by" text;--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_active_invoice" ON "maintenance_postings" ("work_order_id") WHERE "invoice_number" IS NOT NULL AND "reversed_by" IS NULL;--> statement-breakpoint
CREATE INDEX "maintenance_renewals_organisation_id_branch_id_reviewed_at_index" ON "maintenance_renewals" ("organisation_id","branch_id","reviewed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_pending_credential" ON "maintenance_renewals" ("contractor_id","kind") WHERE "submitted_at" IS NOT NULL AND "reviewed_at" IS NULL;--> statement-breakpoint
ALTER TABLE "maintenance_renewals" ADD CONSTRAINT "maintenance_renewals_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "maintenance_renewals" ADD CONSTRAINT "maintenance_renewals_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "maintenance_renewals" ADD CONSTRAINT "maintenance_renewals_TFm7fWcueyEX_fkey" FOREIGN KEY ("contractor_id") REFERENCES "maintenance_suppliers"("id");