CREATE TABLE "compliance_access_attempts" (
	"event_id" text,
	"attempt_number" integer,
	"attempted_at" timestamp with time zone NOT NULL,
	"channel" text NOT NULL,
	"notice_hours_given" integer NOT NULL,
	"outcome" text NOT NULL,
	"formal_notice" boolean NOT NULL,
	"evidence_id" text NOT NULL,
	"actor_id" text NOT NULL,
	CONSTRAINT "compliance_access_attempts_pkey" PRIMARY KEY("event_id","attempt_number")
);
--> statement-breakpoint
CREATE TABLE "compliance_blocks" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"label" text NOT NULL,
	"cost_code" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compliance_programme_defs" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"code" text NOT NULL,
	"settings" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compliance_tenant_service" (
	"event_id" text,
	"document_id" text,
	"tenancy_id" text,
	"party_id" text,
	"served_at" timestamp with time zone NOT NULL,
	"channel" text NOT NULL,
	"proof" text NOT NULL,
	"actor_id" text NOT NULL,
	CONSTRAINT "compliance_tenant_service_pkey" PRIMARY KEY("event_id","document_id","tenancy_id","party_id")
);
--> statement-breakpoint
CREATE TABLE "compliance_documents" (
	"id" text PRIMARY KEY,
	"event_id" text NOT NULL,
	"name" text NOT NULL,
	"media_type" text NOT NULL,
	"digest" text NOT NULL,
	"contents" bytea NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compliance_events" (
	"id" text PRIMARY KEY,
	"programme_id" text NOT NULL,
	"cycle_number" integer NOT NULL,
	"status" text NOT NULL,
	"due_date" date NOT NULL,
	"instruction_date" date NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "compliance_event_status" CHECK ("status" IN ('pending','instruction_requested','awaiting_approval','in_progress','awaiting_review','remedials_raised','completed_remedials_raised','complete','cancelled')),
	CONSTRAINT "compliance_instruction_window" CHECK ("instruction_date" <= "due_date" AND "cycle_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "compliance_grants" (
	"token_hash" text PRIMARY KEY,
	"event_id" text NOT NULL,
	"purpose" text NOT NULL,
	"party_id" text NOT NULL,
	"tenancy_id" text,
	"document_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compliance_programmes" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"programme_def_id" text NOT NULL,
	"property_id" text,
	"block_id" text,
	"service_level" text NOT NULL,
	"wal_override_pence" bigint,
	"preferred_contractor_id" text,
	"compliance_state" text DEFAULT 'missing' NOT NULL,
	"alert_band" text DEFAULT 'none' NOT NULL,
	"most_recent_event_id" text NOT NULL,
	"most_recent_compliant_event_id" text,
	"current_expiry_date" date,
	"not_applicable" jsonb,
	"hse_defence_status" text DEFAULT 'none' NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"last_sweep_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "compliance_target_xor" CHECK (num_nonnulls("property_id","block_id") = 1),
	CONSTRAINT "compliance_nonnegative_wal" CHECK ("wal_override_pence" >= 0)
);
--> statement-breakpoint
CREATE TABLE "compliance_receipts" (
	"organisation_id" text,
	"request_id" text,
	"actor_id" text NOT NULL,
	"digest" text NOT NULL,
	"programme_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "compliance_receipts_pkey" PRIMARY KEY("organisation_id","request_id")
);
--> statement-breakpoint
CREATE TABLE "compliance_block_units" (
	"property_id" text PRIMARY KEY,
	"block_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compliance_work_requests" (
	"source_id" text PRIMARY KEY,
	"event_id" text NOT NULL,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"kind" text NOT NULL,
	"intake" jsonb NOT NULL,
	"status" text NOT NULL,
	"issue_id" text,
	"work_order_id" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"completed_at" timestamp with time zone,
	"completion_document_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_access_attempts_event_id_evidence_id_index" ON "compliance_access_attempts" ("event_id","evidence_id");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_access_attempts_event_id_attempted_at_index" ON "compliance_access_attempts" ("event_id","attempted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_blocks_branch_id_label_index" ON "compliance_blocks" ("branch_id","label");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_programme_defs_organisation_id_code_index" ON "compliance_programme_defs" ("organisation_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_documents_event_id_digest_index" ON "compliance_documents" ("event_id","digest");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_events_programme_id_cycle_number_index" ON "compliance_events" ("programme_id","cycle_number");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_one_open_cycle" ON "compliance_events" ("programme_id") WHERE "status" NOT IN ('complete', 'cancelled');--> statement-breakpoint
CREATE INDEX "compliance_events_status_instruction_date_index" ON "compliance_events" ("status","instruction_date");--> statement-breakpoint
CREATE INDEX "compliance_grants_event_id_purpose_index" ON "compliance_grants" ("event_id","purpose");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_programmes_property_id_programme_def_id_index" ON "compliance_programmes" ("property_id","programme_def_id");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_programmes_block_id_programme_def_id_index" ON "compliance_programmes" ("block_id","programme_def_id");--> statement-breakpoint
CREATE INDEX "compliance_programmes_organisation_id_branch_id_current_expiry_date_index" ON "compliance_programmes" ("organisation_id","branch_id","current_expiry_date");--> statement-breakpoint
CREATE INDEX "compliance_programmes_last_sweep_at_id_index" ON "compliance_programmes" ("last_sweep_at","id");--> statement-breakpoint
CREATE INDEX "compliance_block_units_block_id_index" ON "compliance_block_units" ("block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "compliance_work_requests_event_id_kind_index" ON "compliance_work_requests" ("event_id","kind");--> statement-breakpoint
CREATE INDEX "compliance_work_requests_status_next_attempt_at_index" ON "compliance_work_requests" ("status","next_attempt_at");--> statement-breakpoint
ALTER TABLE "compliance_access_attempts" ADD CONSTRAINT "compliance_access_attempts_event_id_compliance_events_id_fkey" FOREIGN KEY ("event_id") REFERENCES "compliance_events"("id");--> statement-breakpoint
ALTER TABLE "compliance_access_attempts" ADD CONSTRAINT "compliance_access_attempts_ZmlaL88gWx9m_fkey" FOREIGN KEY ("evidence_id") REFERENCES "compliance_documents"("id");--> statement-breakpoint
ALTER TABLE "compliance_blocks" ADD CONSTRAINT "compliance_blocks_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "compliance_blocks" ADD CONSTRAINT "compliance_blocks_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "compliance_programme_defs" ADD CONSTRAINT "compliance_programme_defs_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "compliance_tenant_service" ADD CONSTRAINT "compliance_tenant_service_event_id_compliance_events_id_fkey" FOREIGN KEY ("event_id") REFERENCES "compliance_events"("id");--> statement-breakpoint
ALTER TABLE "compliance_tenant_service" ADD CONSTRAINT "compliance_tenant_service_R7IK1nEeYdMv_fkey" FOREIGN KEY ("document_id") REFERENCES "compliance_documents"("id");--> statement-breakpoint
ALTER TABLE "compliance_tenant_service" ADD CONSTRAINT "compliance_tenant_service_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "compliance_documents" ADD CONSTRAINT "compliance_documents_event_id_compliance_events_id_fkey" FOREIGN KEY ("event_id") REFERENCES "compliance_events"("id");--> statement-breakpoint
ALTER TABLE "compliance_events" ADD CONSTRAINT "compliance_events_programme_id_compliance_programmes_id_fkey" FOREIGN KEY ("programme_id") REFERENCES "compliance_programmes"("id");--> statement-breakpoint
ALTER TABLE "compliance_grants" ADD CONSTRAINT "compliance_grants_event_id_compliance_events_id_fkey" FOREIGN KEY ("event_id") REFERENCES "compliance_events"("id");--> statement-breakpoint
ALTER TABLE "compliance_grants" ADD CONSTRAINT "compliance_grants_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "compliance_grants" ADD CONSTRAINT "compliance_grants_document_id_compliance_documents_id_fkey" FOREIGN KEY ("document_id") REFERENCES "compliance_documents"("id");--> statement-breakpoint
ALTER TABLE "compliance_programmes" ADD CONSTRAINT "compliance_programmes_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "compliance_programmes" ADD CONSTRAINT "compliance_programmes_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "compliance_programmes" ADD CONSTRAINT "compliance_programmes_TuLepYOB3oQE_fkey" FOREIGN KEY ("programme_def_id") REFERENCES "compliance_programme_defs"("id");--> statement-breakpoint
ALTER TABLE "compliance_programmes" ADD CONSTRAINT "compliance_programmes_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "compliance_programmes" ADD CONSTRAINT "compliance_programmes_block_id_compliance_blocks_id_fkey" FOREIGN KEY ("block_id") REFERENCES "compliance_blocks"("id");--> statement-breakpoint
ALTER TABLE "compliance_receipts" ADD CONSTRAINT "compliance_receipts_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "compliance_receipts" ADD CONSTRAINT "compliance_receipts_programme_id_compliance_programmes_id_fkey" FOREIGN KEY ("programme_id") REFERENCES "compliance_programmes"("id");--> statement-breakpoint
ALTER TABLE "compliance_block_units" ADD CONSTRAINT "compliance_block_units_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "compliance_block_units" ADD CONSTRAINT "compliance_block_units_block_id_compliance_blocks_id_fkey" FOREIGN KEY ("block_id") REFERENCES "compliance_blocks"("id");--> statement-breakpoint
ALTER TABLE "compliance_work_requests" ADD CONSTRAINT "compliance_work_requests_event_id_compliance_events_id_fkey" FOREIGN KEY ("event_id") REFERENCES "compliance_events"("id");--> statement-breakpoint
ALTER TABLE "compliance_work_requests" ADD CONSTRAINT "compliance_work_requests_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "compliance_work_requests" ADD CONSTRAINT "compliance_work_requests_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");