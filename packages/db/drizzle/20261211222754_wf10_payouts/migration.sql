CREATE TABLE "payout_banks" (
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"id" text PRIMARY KEY,
	"party_id" text NOT NULL,
	"sealed" text NOT NULL,
	"last_four" text NOT NULL,
	"status" text NOT NULL,
	"maker" text NOT NULL,
	"checker" text,
	"verified_at" timestamp with time zone,
	"cooldown_until" timestamp with time zone NOT NULL,
	"proof" text,
	"return_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_bank_dual_control" CHECK ("status"<>'verified' OR ("checker" IS NOT NULL AND "checker"<>"maker" AND "verified_at" IS NOT NULL AND "proof" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "payout_commands" (
	"organisation_id" text,
	"branch_id" text,
	"key" text,
	"actor_id" text NOT NULL,
	"digest" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_commands_pkey" PRIMARY KEY("organisation_id","branch_id","key")
);
--> statement-breakpoint
CREATE TABLE "payout_cycles" (
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"id" text PRIMARY KEY,
	"property_id" text NOT NULL,
	"cutoff" date NOT NULL,
	"final" boolean NOT NULL,
	"sources" jsonb NOT NULL,
	"locked_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payout_deductions" (
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text,
	"item_id" text,
	"fingerprint" text NOT NULL,
	"decision" text NOT NULL,
	"allowable" boolean NOT NULL,
	"evidence" text NOT NULL,
	"reviewer" text NOT NULL,
	CONSTRAINT "payout_deductions_pkey" PRIMARY KEY("property_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "payout_files" (
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"id" text,
	"kind" text,
	"name" text NOT NULL,
	"data" text NOT NULL,
	"sha256" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_files_pkey" PRIMARY KEY("id","kind")
);
--> statement-breakpoint
CREATE TABLE "payout_items" (
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"id" text PRIMARY KEY,
	"property_id" text NOT NULL,
	"run_id" text NOT NULL,
	"statement_id" text NOT NULL,
	"kind" text NOT NULL,
	"source_id" text NOT NULL,
	"party_id" text,
	"bank_id" text,
	"amount_pence" bigint DEFAULT 0 NOT NULL,
	"reference" text NOT NULL,
	"name" text NOT NULL,
	"replacement_for" text,
	"entry_id" text,
	"released_at" timestamp with time zone,
	CONSTRAINT "payout_item_positive" CHECK ("amount_pence">0)
);
--> statement-breakpoint
CREATE TABLE "payout_limits" (
	"organisation_id" text NOT NULL,
	"branch_id" text,
	"user_id" text,
	"limit_pence" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "payout_limits_pkey" PRIMARY KEY("branch_id","user_id"),
	CONSTRAINT "payout_limit_positive" CHECK ("limit_pence">=0)
);
--> statement-breakpoint
CREATE TABLE "payout_owners" (
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text,
	"party_id" text,
	"share_bps" integer NOT NULL,
	"tax" text NOT NULL,
	"exemption" text,
	"exempt_from" date,
	"held_float_pence" bigint DEFAULT 0 NOT NULL,
	"held_retention_pence" bigint DEFAULT 0 NOT NULL,
	"carry_pence" bigint DEFAULT 0 NOT NULL,
	"loss_pence" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "payout_owners_pkey" PRIMARY KEY("property_id","party_id"),
	CONSTRAINT "payout_owner_share_valid" CHECK ("share_bps" BETWEEN 1 AND 10000 AND "held_float_pence">=0 AND "held_retention_pence">=0 AND "loss_pence">=0)
);
--> statement-breakpoint
CREATE TABLE "payout_payees" (
	"organisation_id" text NOT NULL,
	"branch_id" text,
	"party_id" text,
	"name" text NOT NULL,
	"email" text,
	"phone" text,
	"portal_user" text,
	"bank_id" text,
	CONSTRAINT "payout_payees_pkey" PRIMARY KEY("branch_id","party_id")
);
--> statement-breakpoint
CREATE TABLE "payout_returns" (
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"id" text PRIMARY KEY,
	"item_id" text NOT NULL UNIQUE,
	"entry_id" text NOT NULL,
	"restore_entry_id" text NOT NULL,
	"code" text NOT NULL,
	"reference" text NOT NULL,
	"date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payout_runs" (
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"id" text PRIMARY KEY,
	"rail" text NOT NULL,
	"status" text NOT NULL,
	"total_pence" bigint DEFAULT 0 NOT NULL,
	"senior" boolean NOT NULL,
	"maker" text NOT NULL,
	"checker" text,
	"approved_at" timestamp with time zone,
	"sha256" text,
	"submitted_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"bank_reference" text,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_dual_control" CHECK ("total_pence">0 AND ("status" NOT IN ('exported','completed') OR ("checker" IS NOT NULL AND "checker"<>"maker" AND "sha256" IS NOT NULL)))
);
--> statement-breakpoint
CREATE TABLE "payout_schedules" (
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text PRIMARY KEY,
	"instruction_id" text NOT NULL,
	"service" text NOT NULL,
	"cadence" text NOT NULL,
	"region" text NOT NULL,
	"first_due" date NOT NULL,
	"due" date,
	"last_cutoff" date,
	"emit_zero" boolean NOT NULL,
	"minimum_balance_pence" bigint DEFAULT 0 NOT NULL,
	"threshold_pence" bigint DEFAULT 0 NOT NULL,
	"retention_pence" bigint DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_terms_valid" CHECK ("minimum_balance_pence">=0 AND "threshold_pence">0 AND "retention_pence">=0)
);
--> statement-breakpoint
CREATE TABLE "payout_statements" (
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"id" text PRIMARY KEY,
	"property_id" text NOT NULL,
	"cycle_id" text NOT NULL,
	"owner_id" text NOT NULL,
	"number" text,
	"cutoff" date NOT NULL,
	"status" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"revision" text NOT NULL,
	"hold" text,
	"payout_pence" bigint DEFAULT 0 NOT NULL,
	"top_up_pence" bigint,
	"carry_proof" text,
	"tax_entry_id" text,
	"sha256" text,
	"finalized_at" timestamp with time zone,
	"run_id" text,
	"sweep_id" text,
	"payment_id" text,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_statement_locked" CHECK (("status" IN ('draft','held','deleted') AND "number" IS NULL AND "finalized_at" IS NULL) OR ("status" IN ('finalized','settled_zero','paid','returned') AND "number" IS NOT NULL AND "finalized_at" IS NOT NULL AND "sha256" IS NOT NULL AND "hold" IS NULL AND "payout_pence">=0))
);
--> statement-breakpoint
CREATE INDEX "payout_banks_branch_id_party_id_index" ON "payout_banks" ("branch_id","party_id");--> statement-breakpoint
CREATE INDEX "payout_commands_created_at_index" ON "payout_commands" ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payout_open_cycle" ON "payout_cycles" ("property_id") WHERE "closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "payout_cycles_branch_id_cutoff_index" ON "payout_cycles" ("branch_id","cutoff");--> statement-breakpoint
CREATE INDEX "payout_files_archived_at_created_at_index" ON "payout_files" ("archived_at","created_at");--> statement-breakpoint
CREATE INDEX "payout_items_run_id_index" ON "payout_items" ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payout_item_claim" ON "payout_items" ("organisation_id","kind","source_id") WHERE "released_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payout_items_organisation_id_entry_id_index" ON "payout_items" ("organisation_id","entry_id");--> statement-breakpoint
CREATE INDEX "payout_owners_branch_id_party_id_index" ON "payout_owners" ("branch_id","party_id");--> statement-breakpoint
CREATE INDEX "payout_payees_portal_user_index" ON "payout_payees" ("portal_user");--> statement-breakpoint
CREATE UNIQUE INDEX "payout_returns_organisation_id_reference_index" ON "payout_returns" ("organisation_id","reference");--> statement-breakpoint
CREATE INDEX "payout_runs_branch_id_created_at_index" ON "payout_runs" ("branch_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payout_runs_organisation_id_bank_reference_index" ON "payout_runs" ("organisation_id","bank_reference");--> statement-breakpoint
CREATE INDEX "payout_schedules_organisation_id_branch_id_due_index" ON "payout_schedules" ("organisation_id","branch_id","due");--> statement-breakpoint
CREATE UNIQUE INDEX "payout_statements_organisation_id_number_index" ON "payout_statements" ("organisation_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "payout_statements_cycle_id_owner_id_index" ON "payout_statements" ("cycle_id","owner_id");--> statement-breakpoint
CREATE INDEX "payout_statements_branch_id_owner_id_index" ON "payout_statements" ("branch_id","owner_id");--> statement-breakpoint
CREATE INDEX "payout_statements_property_id_status_index" ON "payout_statements" ("property_id","status");--> statement-breakpoint
ALTER TABLE "payout_banks" ADD CONSTRAINT "payout_banks_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_banks" ADD CONSTRAINT "payout_banks_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_commands" ADD CONSTRAINT "payout_commands_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_commands" ADD CONSTRAINT "payout_commands_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_cycles" ADD CONSTRAINT "payout_cycles_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_cycles" ADD CONSTRAINT "payout_cycles_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_cycles" ADD CONSTRAINT "payout_cycles_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "payout_deductions" ADD CONSTRAINT "payout_deductions_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_deductions" ADD CONSTRAINT "payout_deductions_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_deductions" ADD CONSTRAINT "payout_deductions_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "payout_files" ADD CONSTRAINT "payout_files_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_files" ADD CONSTRAINT "payout_files_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_items" ADD CONSTRAINT "payout_items_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_items" ADD CONSTRAINT "payout_items_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_items" ADD CONSTRAINT "payout_items_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "payout_items" ADD CONSTRAINT "payout_items_run_id_payout_runs_id_fkey" FOREIGN KEY ("run_id") REFERENCES "payout_runs"("id");--> statement-breakpoint
ALTER TABLE "payout_items" ADD CONSTRAINT "payout_items_statement_id_payout_statements_id_fkey" FOREIGN KEY ("statement_id") REFERENCES "payout_statements"("id");--> statement-breakpoint
ALTER TABLE "payout_items" ADD CONSTRAINT "payout_items_bank_id_payout_banks_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "payout_banks"("id");--> statement-breakpoint
ALTER TABLE "payout_limits" ADD CONSTRAINT "payout_limits_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_limits" ADD CONSTRAINT "payout_limits_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_owners" ADD CONSTRAINT "payout_owners_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_owners" ADD CONSTRAINT "payout_owners_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_owners" ADD CONSTRAINT "payout_owners_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "payout_owners" ADD CONSTRAINT "payout_owners_property_id_payout_schedules_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "payout_schedules"("property_id");--> statement-breakpoint
ALTER TABLE "payout_payees" ADD CONSTRAINT "payout_payees_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_payees" ADD CONSTRAINT "payout_payees_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_returns" ADD CONSTRAINT "payout_returns_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_returns" ADD CONSTRAINT "payout_returns_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_returns" ADD CONSTRAINT "payout_returns_item_id_payout_items_id_fkey" FOREIGN KEY ("item_id") REFERENCES "payout_items"("id");--> statement-breakpoint
ALTER TABLE "payout_runs" ADD CONSTRAINT "payout_runs_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_runs" ADD CONSTRAINT "payout_runs_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_schedules" ADD CONSTRAINT "payout_schedules_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_schedules" ADD CONSTRAINT "payout_schedules_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_schedules" ADD CONSTRAINT "payout_schedules_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "payout_schedules" ADD CONSTRAINT "payout_schedules_instruction_id_instructions_id_fkey" FOREIGN KEY ("instruction_id") REFERENCES "instructions"("id");--> statement-breakpoint
ALTER TABLE "payout_statements" ADD CONSTRAINT "payout_statements_organisation_id_organisations_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id");--> statement-breakpoint
ALTER TABLE "payout_statements" ADD CONSTRAINT "payout_statements_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "payout_statements" ADD CONSTRAINT "payout_statements_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "payout_statements" ADD CONSTRAINT "payout_statements_cycle_id_payout_cycles_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "payout_cycles"("id");--> statement-breakpoint
ALTER TABLE "payout_statements" ADD CONSTRAINT "payout_statements_run_id_payout_runs_id_fkey" FOREIGN KEY ("run_id") REFERENCES "payout_runs"("id");--> statement-breakpoint
ALTER TABLE "payout_statements" ADD CONSTRAINT "payout_statements_sweep_id_payout_runs_id_fkey" FOREIGN KEY ("sweep_id") REFERENCES "payout_runs"("id");
CREATE FUNCTION payout_owner_total() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target text := COALESCE(NEW.property_id,OLD.property_id);
BEGIN
  IF EXISTS (SELECT FROM payout_schedules WHERE property_id=target)
    AND (SELECT COALESCE(sum(share_bps),0) FROM payout_owners WHERE property_id=target) <> 10000 THEN
    RAISE EXCEPTION 'Payout shares must total 10000 basis points';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER payout_owner_total AFTER INSERT OR UPDATE OR DELETE ON payout_owners DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION payout_owner_total();
CREATE CONSTRAINT TRIGGER payout_schedule_owners AFTER INSERT ON payout_schedules DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION payout_owner_total();
CREATE FUNCTION payout_lock_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.finalized_at IS NOT NULL AND (TG_OP='DELETE' OR
    (to_jsonb(NEW) - ARRAY['run_id','sweep_id','status','payment_id','settled_at'])
    IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['run_id','sweep_id','status','payment_id','settled_at'])) THEN
    RAISE EXCEPTION 'Finalized statement is immutable';
  END IF;
  RETURN COALESCE(NEW,OLD);
END $$;
CREATE TRIGGER payout_statement_immutable BEFORE UPDATE OR DELETE ON payout_statements FOR EACH ROW EXECUTE FUNCTION payout_lock_snapshot();
