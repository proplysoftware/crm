CREATE TABLE "maintenance_appointments" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"issue_id" text NOT NULL,
	"work_order_id" text NOT NULL,
	"contractor_id" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"access" text NOT NULL,
	"key_set_id" text,
	"custody" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "maintenance_appointment_window" CHECK ("ends_at" > "starts_at")
);
--> statement-breakpoint
CREATE TABLE "maintenance_documents" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"issue_id" text,
	"draft_id" text,
	"name" text NOT NULL,
	"media_type" text NOT NULL,
	"content" text NOT NULL,
	"sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "maintenance_document_owner" CHECK (num_nonnulls("issue_id","draft_id")=1)
);
--> statement-breakpoint
CREATE TABLE "maintenance_drafts" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"target_id" text NOT NULL,
	"target_version" integer NOT NULL,
	"party_id" text NOT NULL,
	"state" jsonb NOT NULL,
	"outcome" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "maintenance_grants" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"token_hash" text NOT NULL UNIQUE,
	"kind" text NOT NULL,
	"party_id" text NOT NULL,
	"subject_id" text,
	"issue_id" text,
	"target_id" text NOT NULL,
	"target_version" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"used_at" timestamp with time zone,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "maintenance_issues" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text,
	"block_id" text,
	"tenancy_id" text,
	"reference" text NOT NULL,
	"source" text NOT NULL,
	"source_id" text NOT NULL,
	"request_hash" text NOT NULL,
	"original_order_id" text,
	"status" text NOT NULL,
	"version" integer NOT NULL,
	"state" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"next_check_at" timestamp with time zone,
	CONSTRAINT "maintenance_issue_xor" CHECK (num_nonnulls("property_id", "block_id") = 1 AND ("block_id" IS NULL OR "tenancy_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "maintenance_limits" (
	"organisation_id" text,
	"branch_id" text,
	"user_id" text,
	"pence" bigint NOT NULL,
	CONSTRAINT "maintenance_limits_pkey" PRIMARY KEY("organisation_id","branch_id","user_id"),
	CONSTRAINT "maintenance_nonnegative_limit" CHECK ("pence" >= 0)
);
--> statement-breakpoint
CREATE TABLE "maintenance_postings" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"issue_id" text NOT NULL,
	"work_order_id" text NOT NULL,
	"tenancy_id" text,
	"contractor_id" text NOT NULL,
	"invoice_number" text,
	"actor_id" text NOT NULL,
	"state" jsonb NOT NULL,
	"tenant_pence" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"posted_at" timestamp with time zone,
	"accounting_id" text,
	"tenant_invoice_id" text,
	CONSTRAINT "maintenance_posting_ack" CHECK (("accounting_id" IS NULL) = ("posted_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "maintenance_requests" (
	"organisation_id" text,
	"actor_id" text,
	"key" text,
	"request_hash" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "maintenance_requests_pkey" PRIMARY KEY("organisation_id","actor_id","key")
);
--> statement-breakpoint
CREATE TABLE "maintenance_suppliers" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"state" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "maintenance_targets" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text,
	"block_id" text,
	"label" text NOT NULL,
	"state" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "maintenance_target_xor" CHECK (num_nonnulls("property_id", "block_id") = 1)
);
--> statement-breakpoint
CREATE INDEX "maintenance_appointments_organisation_id_branch_id_starts_at_index" ON "maintenance_appointments" ("organisation_id","branch_id","starts_at");--> statement-breakpoint
CREATE INDEX "maintenance_appointments_work_order_id_index" ON "maintenance_appointments" ("work_order_id");--> statement-breakpoint
CREATE INDEX "maintenance_documents_issue_id_index" ON "maintenance_documents" ("issue_id");--> statement-breakpoint
CREATE INDEX "maintenance_documents_draft_id_index" ON "maintenance_documents" ("draft_id");--> statement-breakpoint
CREATE INDEX "maintenance_drafts_created_at_index" ON "maintenance_drafts" ("created_at");--> statement-breakpoint
CREATE INDEX "maintenance_grants_issue_id_index" ON "maintenance_grants" ("issue_id");--> statement-breakpoint
CREATE INDEX "maintenance_grants_target_id_index" ON "maintenance_grants" ("target_id");--> statement-breakpoint
CREATE INDEX "maintenance_grants_user_id_index" ON "maintenance_grants" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_issues_organisation_id_source_source_id_index" ON "maintenance_issues" ("organisation_id","source","source_id");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_issues_organisation_id_reference_index" ON "maintenance_issues" ("organisation_id","reference");--> statement-breakpoint
CREATE INDEX "maintenance_issues_organisation_id_branch_id_updated_at_index" ON "maintenance_issues" ("organisation_id","branch_id","updated_at");--> statement-breakpoint
CREATE INDEX "maintenance_issues_property_id_index" ON "maintenance_issues" ("property_id");--> statement-breakpoint
CREATE INDEX "maintenance_issues_block_id_index" ON "maintenance_issues" ("block_id");--> statement-breakpoint
CREATE INDEX "maintenance_issues_next_check_at_index" ON "maintenance_issues" ("next_check_at");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_postings_organisation_id_contractor_id_invoice_number_index" ON "maintenance_postings" ("organisation_id","contractor_id","invoice_number");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_post_once" ON "maintenance_postings" ("work_order_id") WHERE "invoice_number" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "maintenance_postings_organisation_id_branch_id_tenancy_id_posted_at_index" ON "maintenance_postings" ("organisation_id","branch_id","tenancy_id","posted_at");--> statement-breakpoint
CREATE INDEX "maintenance_suppliers_organisation_id_branch_id_index" ON "maintenance_suppliers" ("organisation_id","branch_id");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_targets_property_id_index" ON "maintenance_targets" ("property_id");--> statement-breakpoint
CREATE UNIQUE INDEX "maintenance_targets_block_id_index" ON "maintenance_targets" ("block_id");--> statement-breakpoint
CREATE INDEX "maintenance_targets_organisation_id_branch_id_index" ON "maintenance_targets" ("organisation_id","branch_id");--> statement-breakpoint
ALTER TABLE "maintenance_appointments" ADD CONSTRAINT "maintenance_appointments_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "maintenance_appointments" ADD CONSTRAINT "maintenance_appointments_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "maintenance_appointments" ADD CONSTRAINT "maintenance_appointments_issue_id_maintenance_issues_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "maintenance_issues"("id");--> statement-breakpoint
ALTER TABLE "maintenance_appointments" ADD CONSTRAINT "maintenance_appointments_5g28aTpRfOiA_fkey" FOREIGN KEY ("contractor_id") REFERENCES "maintenance_suppliers"("id");--> statement-breakpoint
ALTER TABLE "maintenance_appointments" ADD CONSTRAINT "maintenance_appointments_key_set_id_key_sets_id_fkey" FOREIGN KEY ("key_set_id") REFERENCES "key_sets"("id");--> statement-breakpoint
ALTER TABLE "maintenance_documents" ADD CONSTRAINT "maintenance_documents_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "maintenance_documents" ADD CONSTRAINT "maintenance_documents_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "maintenance_documents" ADD CONSTRAINT "maintenance_documents_issue_id_maintenance_issues_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "maintenance_issues"("id");--> statement-breakpoint
ALTER TABLE "maintenance_documents" ADD CONSTRAINT "maintenance_documents_draft_id_maintenance_drafts_id_fkey" FOREIGN KEY ("draft_id") REFERENCES "maintenance_drafts"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "maintenance_drafts" ADD CONSTRAINT "maintenance_drafts_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "maintenance_drafts" ADD CONSTRAINT "maintenance_drafts_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "maintenance_drafts" ADD CONSTRAINT "maintenance_drafts_target_id_maintenance_targets_id_fkey" FOREIGN KEY ("target_id") REFERENCES "maintenance_targets"("id");--> statement-breakpoint
ALTER TABLE "maintenance_grants" ADD CONSTRAINT "maintenance_grants_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "maintenance_grants" ADD CONSTRAINT "maintenance_grants_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "maintenance_grants" ADD CONSTRAINT "maintenance_grants_issue_id_maintenance_issues_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "maintenance_issues"("id");--> statement-breakpoint
ALTER TABLE "maintenance_grants" ADD CONSTRAINT "maintenance_grants_target_id_maintenance_targets_id_fkey" FOREIGN KEY ("target_id") REFERENCES "maintenance_targets"("id");--> statement-breakpoint
ALTER TABLE "maintenance_issues" ADD CONSTRAINT "maintenance_issues_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "maintenance_issues" ADD CONSTRAINT "maintenance_issues_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "maintenance_issues" ADD CONSTRAINT "maintenance_issues_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "maintenance_issues" ADD CONSTRAINT "maintenance_issues_block_id_compliance_blocks_id_fkey" FOREIGN KEY ("block_id") REFERENCES "compliance_blocks"("id");--> statement-breakpoint
ALTER TABLE "maintenance_issues" ADD CONSTRAINT "maintenance_issues_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "maintenance_limits" ADD CONSTRAINT "maintenance_limits_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "maintenance_limits" ADD CONSTRAINT "maintenance_limits_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "maintenance_postings" ADD CONSTRAINT "maintenance_postings_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "maintenance_postings" ADD CONSTRAINT "maintenance_postings_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "maintenance_postings" ADD CONSTRAINT "maintenance_postings_issue_id_maintenance_issues_id_fkey" FOREIGN KEY ("issue_id") REFERENCES "maintenance_issues"("id");--> statement-breakpoint
ALTER TABLE "maintenance_postings" ADD CONSTRAINT "maintenance_postings_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "maintenance_postings" ADD CONSTRAINT "maintenance_postings_wDtLE3vQ3NFv_fkey" FOREIGN KEY ("contractor_id") REFERENCES "maintenance_suppliers"("id");--> statement-breakpoint
ALTER TABLE "maintenance_requests" ADD CONSTRAINT "maintenance_requests_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "maintenance_suppliers" ADD CONSTRAINT "maintenance_suppliers_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "maintenance_suppliers" ADD CONSTRAINT "maintenance_suppliers_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "maintenance_targets" ADD CONSTRAINT "maintenance_targets_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "maintenance_targets" ADD CONSTRAINT "maintenance_targets_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "maintenance_targets" ADD CONSTRAINT "maintenance_targets_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "maintenance_targets" ADD CONSTRAINT "maintenance_targets_block_id_compliance_blocks_id_fkey" FOREIGN KEY ("block_id") REFERENCES "compliance_blocks"("id");