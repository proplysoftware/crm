CREATE TABLE "accounting_adjustments" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text,
	"tenancy_id" text,
	"invoice_id" text,
	"kind" text NOT NULL,
	"source_id" text NOT NULL,
	"amount_pence" bigint NOT NULL,
	"journal_entry_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "accounting_policies" (
	"branch_id" text PRIMARY KEY,
	"region" text DEFAULT 'england_wales' NOT NULL,
	"stage_from_receipt" boolean DEFAULT false NOT NULL,
	"manager_limit_pence" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "accounting_requests" (
	"organisation_id" text,
	"branch_id" text,
	"key" text,
	"digest" text NOT NULL,
	"result_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounting_requests_pkey" PRIMARY KEY("organisation_id","branch_id","key")
);
--> statement-breakpoint
CREATE TABLE "bank_accounts" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"account_type" text NOT NULL,
	"currency_code" text DEFAULT 'GBP' NOT NULL,
	"latest_feed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_type" CHECK ("account_type" in ('client_account','office_account','deposit_account') and "currency_code"='GBP')
);
--> statement-breakpoint
CREATE TABLE "bank_payments" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text,
	"tenancy_id" text,
	"bank_account_id" text NOT NULL,
	"direction" text NOT NULL,
	"kind" text NOT NULL,
	"amount_pence" bigint NOT NULL,
	"unallocated_pence" bigint DEFAULT 0 NOT NULL,
	"reference" text NOT NULL,
	"payment_date" date NOT NULL,
	"journal_entry_id" text NOT NULL,
	"original_receipt_id" text UNIQUE,
	"reconciliation_id" text,
	"reconciled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_amount" CHECK ("amount_pence">0 and "unallocated_pence" between 0 and "amount_pence" and "direction" in ('in','out'))
);
--> statement-breakpoint
CREATE TABLE "bank_reconciliations" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"bank_account_id" text NOT NULL,
	"statement_date" date NOT NULL,
	"opening_pence" bigint NOT NULL,
	"closing_pence" bigint NOT NULL,
	"payment_count" integer NOT NULL,
	"reconciled_at" timestamp with time zone NOT NULL,
	"reconciled_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_accounts" (
	"tenancy_id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"fee_bps" integer DEFAULT 0 NOT NULL,
	"vat_registered" boolean DEFAULT false NOT NULL,
	"auto_bill" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_terms" CHECK ( "fee_bps" between 0 and 10000)
);
--> statement-breakpoint
CREATE TABLE "complaint_events" (
	"id" text PRIMARY KEY,
	"complaint_id" text NOT NULL,
	"action" text NOT NULL,
	"actor_id" text,
	"detail" text NOT NULL,
	"document_id" text,
	"amount_pence" bigint DEFAULT 0 NOT NULL,
	"journal_entry_id" text,
	"alert_key" text UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "complaints" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"reference" text NOT NULL,
	"parent_complaint_id" text,
	"linked_entity_id" text,
	"contact" text NOT NULL,
	"category" text NOT NULL,
	"summary" text NOT NULL,
	"channel" text NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'logged' NOT NULL,
	"region" text NOT NULL,
	"from_receipt" boolean NOT NULL,
	"ack_due" date NOT NULL,
	"stage_due" date NOT NULL,
	"final_due" date NOT NULL,
	"referral_due" date,
	"investigator_user_id" text,
	"reviewer_user_id" text,
	"acknowledged_at" timestamp with time zone,
	"final_viewpoint_at" timestamp with time zone,
	"scheme" text,
	"case_id" text,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"title" text NOT NULL,
	"storage_key" text NOT NULL,
	"sha256" text NOT NULL,
	"category" text NOT NULL,
	"linked_entity_id" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "esign_envelopes" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"document_id" text NOT NULL UNIQUE,
	"routing_mode" text NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"reason" text,
	"signed_key" text,
	"audit_key" text,
	"post_sign_sha256" text,
	"audit_sha256" text,
	"last_attempt_at" timestamp with time zone,
	"failure" text,
	"triggered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "esign_signers" (
	"id" text PRIMARY KEY,
	"envelope_id" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"sign_order" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"token_hash" text UNIQUE,
	"copy_hash" text UNIQUE,
	"copy_expires_at" timestamp with time zone,
	"notified_at" timestamp with time zone,
	"viewed_at" timestamp with time zone,
	"viewed_ip" text,
	"viewed_agent" text,
	"signed_at" timestamp with time zone,
	"signed_ip" text,
	"signed_agent" text,
	"consent_version" text,
	"signature_key" text,
	"signature_hash" text,
	"pre_sign_sha256" text
);
--> statement-breakpoint
CREATE TABLE "journal_entries" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text,
	"tenancy_id" text,
	"entry_number" text NOT NULL,
	"entry_date" date NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text NOT NULL,
	"description" text NOT NULL,
	"posted_by_user_id" text,
	"posted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reverses_entry_id" text UNIQUE,
	"currency_code" text DEFAULT 'GBP' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "journal_lines" (
	"id" text PRIMARY KEY,
	"journal_entry_id" text NOT NULL,
	"account" text NOT NULL,
	"party_id" text,
	"bank_account_id" text,
	"tag" text,
	"debit_pence" bigint NOT NULL,
	"credit_pence" bigint NOT NULL,
	CONSTRAINT "journal_line_side" CHECK (("debit_pence">0 and "credit_pence"=0) or ("credit_pence">0 and "debit_pence"=0)),
	CONSTRAINT "journal_bank" CHECK (("account"='client_bank') = ("bank_account_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "ledger_accounts" (
	"system_key" text PRIMARY KEY,
	"category" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "letting_invoices" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text,
	"tenancy_id" text,
	"invoice_number" text NOT NULL,
	"kind" text NOT NULL,
	"party_id" text,
	"contractor_id" text,
	"linked_id" text,
	"paired_demand_id" text,
	"supplier_reference" text,
	"description" text NOT NULL,
	"issue_date" date NOT NULL,
	"period_start_date" date,
	"period_end_date" date,
	"due_date" date NOT NULL,
	"status" text DEFAULT 'unpaid' NOT NULL,
	"total_pence" bigint NOT NULL,
	"vat_pence" bigint NOT NULL,
	"balance_pence" bigint NOT NULL,
	"exclude_from_arrears" boolean DEFAULT false NOT NULL,
	"show_in_arrears_after_days" integer DEFAULT 0 NOT NULL,
	"journal_entry_id" text NOT NULL,
	"protected_at" timestamp with time zone,
	"tdp_reference" text,
	"tdp_scheme" text,
	"insured" boolean,
	"information_served_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_amount" CHECK ("total_pence">0 and "balance_pence" between 0 and "total_pence" and "vat_pence" between 0 and "total_pence")
);
--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" text PRIMARY KEY,
	"bank_payment_id" text NOT NULL,
	"invoice_id" text NOT NULL,
	"amount_pence" bigint NOT NULL,
	"journal_entry_id" text NOT NULL,
	"allocated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "allocation_positive" CHECK ("amount_pence">0)
);
--> statement-breakpoint
CREATE TABLE "accounting_statement_items" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"property_id" text,
	"tenancy_id" text,
	"kind" text NOT NULL,
	"amount_pence" bigint NOT NULL,
	"vat_pence" bigint NOT NULL,
	"invoice_id" text,
	"statement_id" text,
	"date" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "accounting_workflow_requests" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"kind" text NOT NULL,
	"linked_entity_id" text NOT NULL,
	"source_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acknowledged_at" timestamp with time zone,
	"result_id" text
);
--> statement-breakpoint
CREATE INDEX "accounting_adjustments_branch_id_source_id_index" ON "accounting_adjustments" ("branch_id","source_id");--> statement-breakpoint
CREATE INDEX "accounting_adjustments_invoice_id_index" ON "accounting_adjustments" ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_accounts_branch_id_account_type_index" ON "bank_accounts" ("branch_id","account_type");--> statement-breakpoint
CREATE INDEX "bank_payments_journal_entry_id_index" ON "bank_payments" ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "bank_payments_branch_id_tenancy_id_index" ON "bank_payments" ("branch_id","tenancy_id");--> statement-breakpoint
CREATE INDEX "bank_payments_bank_account_id_reconciliation_id_index" ON "bank_payments" ("bank_account_id","reconciliation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_reconciliations_bank_account_id_statement_date_index" ON "bank_reconciliations" ("bank_account_id","statement_date");--> statement-breakpoint
CREATE INDEX "billing_accounts_branch_id_index" ON "billing_accounts" ("branch_id");--> statement-breakpoint
CREATE INDEX "complaint_events_complaint_id_created_at_index" ON "complaint_events" ("complaint_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "complaints_organisation_id_reference_index" ON "complaints" ("organisation_id","reference");--> statement-breakpoint
CREATE INDEX "complaints_branch_id_status_index" ON "complaints" ("branch_id","status");--> statement-breakpoint
CREATE INDEX "complaints_linked_entity_id_index" ON "complaints" ("linked_entity_id");--> statement-breakpoint
CREATE INDEX "documents_branch_id_linked_entity_id_index" ON "documents" ("branch_id","linked_entity_id");--> statement-breakpoint
CREATE INDEX "esign_envelopes_branch_id_status_index" ON "esign_envelopes" ("branch_id","status");--> statement-breakpoint
CREATE INDEX "esign_envelopes_status_expires_at_index" ON "esign_envelopes" ("status","expires_at");--> statement-breakpoint
CREATE INDEX "esign_signers_envelope_id_index" ON "esign_signers" ("envelope_id");--> statement-breakpoint
CREATE UNIQUE INDEX "journal_entries_organisation_id_entry_number_index" ON "journal_entries" ("organisation_id","entry_number");--> statement-breakpoint
CREATE INDEX "journal_entries_branch_id_tenancy_id_index" ON "journal_entries" ("branch_id","tenancy_id");--> statement-breakpoint
CREATE INDEX "journal_entries_branch_id_property_id_index" ON "journal_entries" ("branch_id","property_id");--> statement-breakpoint
CREATE INDEX "journal_entries_source_type_source_id_index" ON "journal_entries" ("source_type","source_id");--> statement-breakpoint
CREATE INDEX "journal_lines_journal_entry_id_index" ON "journal_lines" ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "journal_lines_bank_account_id_index" ON "journal_lines" ("bank_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "letting_invoices_organisation_id_invoice_number_index" ON "letting_invoices" ("organisation_id","invoice_number");--> statement-breakpoint
CREATE INDEX "letting_invoices_branch_id_tenancy_id_status_due_date_index" ON "letting_invoices" ("branch_id","tenancy_id","status","due_date");--> statement-breakpoint
CREATE UNIQUE INDEX "one_period_demand" ON "letting_invoices" ("tenancy_id","period_start_date") WHERE "kind"='rent_demand' and "status"<>'cancelled';--> statement-breakpoint
CREATE UNIQUE INDEX "letting_invoices_branch_id_contractor_id_supplier_reference_index" ON "letting_invoices" ("branch_id","contractor_id","supplier_reference");--> statement-breakpoint
CREATE INDEX "payment_allocations_bank_payment_id_index" ON "payment_allocations" ("bank_payment_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_invoice_id_index" ON "payment_allocations" ("invoice_id");--> statement-breakpoint
CREATE INDEX "accounting_statement_items_branch_id_property_id_statement_id_index" ON "accounting_statement_items" ("branch_id","property_id","statement_id");--> statement-breakpoint
CREATE UNIQUE INDEX "accounting_workflow_requests_kind_source_id_index" ON "accounting_workflow_requests" ("kind","source_id");--> statement-breakpoint
CREATE INDEX "accounting_workflow_requests_acknowledged_at_index" ON "accounting_workflow_requests" ("acknowledged_at");--> statement-breakpoint
ALTER TABLE "accounting_adjustments" ADD CONSTRAINT "accounting_adjustments_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "accounting_adjustments" ADD CONSTRAINT "accounting_adjustments_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "accounting_adjustments" ADD CONSTRAINT "accounting_adjustments_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "accounting_adjustments" ADD CONSTRAINT "accounting_adjustments_invoice_id_letting_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "letting_invoices"("id");--> statement-breakpoint
ALTER TABLE "accounting_adjustments" ADD CONSTRAINT "accounting_adjustments_journal_entry_id_journal_entries_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id");--> statement-breakpoint
ALTER TABLE "accounting_policies" ADD CONSTRAINT "accounting_policies_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "accounting_requests" ADD CONSTRAINT "accounting_requests_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "bank_payments" ADD CONSTRAINT "bank_payments_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "bank_payments" ADD CONSTRAINT "bank_payments_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "bank_payments" ADD CONSTRAINT "bank_payments_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "bank_payments" ADD CONSTRAINT "bank_payments_bank_account_id_bank_accounts_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id");--> statement-breakpoint
ALTER TABLE "bank_payments" ADD CONSTRAINT "bank_payments_journal_entry_id_journal_entries_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id");--> statement-breakpoint
ALTER TABLE "bank_payments" ADD CONSTRAINT "bank_payments_reconciliation_id_bank_reconciliations_id_fkey" FOREIGN KEY ("reconciliation_id") REFERENCES "bank_reconciliations"("id");--> statement-breakpoint
ALTER TABLE "bank_reconciliations" ADD CONSTRAINT "bank_reconciliations_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "bank_reconciliations" ADD CONSTRAINT "bank_reconciliations_bank_account_id_bank_accounts_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id");--> statement-breakpoint
ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_accounts_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_accounts_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "complaint_events" ADD CONSTRAINT "complaint_events_complaint_id_complaints_id_fkey" FOREIGN KEY ("complaint_id") REFERENCES "complaints"("id");--> statement-breakpoint
ALTER TABLE "complaint_events" ADD CONSTRAINT "complaint_events_document_id_documents_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id");--> statement-breakpoint
ALTER TABLE "complaint_events" ADD CONSTRAINT "complaint_events_journal_entry_id_journal_entries_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id");--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "esign_envelopes" ADD CONSTRAINT "esign_envelopes_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "esign_envelopes" ADD CONSTRAINT "esign_envelopes_document_id_documents_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id");--> statement-breakpoint
ALTER TABLE "esign_signers" ADD CONSTRAINT "esign_signers_envelope_id_esign_envelopes_id_fkey" FOREIGN KEY ("envelope_id") REFERENCES "esign_envelopes"("id");--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_journal_entry_id_journal_entries_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id");--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_ledger_accounts_system_key_fkey" FOREIGN KEY ("account") REFERENCES "ledger_accounts"("system_key");--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_bank_account_id_bank_accounts_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id");--> statement-breakpoint
ALTER TABLE "letting_invoices" ADD CONSTRAINT "letting_invoices_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "letting_invoices" ADD CONSTRAINT "letting_invoices_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "letting_invoices" ADD CONSTRAINT "letting_invoices_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "letting_invoices" ADD CONSTRAINT "letting_invoices_journal_entry_id_journal_entries_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id");--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_bank_payment_id_bank_payments_id_fkey" FOREIGN KEY ("bank_payment_id") REFERENCES "bank_payments"("id");--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_invoice_id_letting_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "letting_invoices"("id");--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_journal_entry_id_journal_entries_id_fkey" FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id");--> statement-breakpoint
ALTER TABLE "accounting_statement_items" ADD CONSTRAINT "accounting_statement_items_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "accounting_statement_items" ADD CONSTRAINT "accounting_statement_items_property_id_properties_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id");--> statement-breakpoint
ALTER TABLE "accounting_statement_items" ADD CONSTRAINT "accounting_statement_items_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");--> statement-breakpoint
ALTER TABLE "accounting_statement_items" ADD CONSTRAINT "accounting_statement_items_invoice_id_letting_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "letting_invoices"("id");--> statement-breakpoint
ALTER TABLE "accounting_workflow_requests" ADD CONSTRAINT "accounting_workflow_requests_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");
INSERT INTO ledger_accounts(system_key,category) VALUES
('client_bank','asset'),('tenant_receivable','asset'),('landlord_payable','liability'),
('contractor_payable','liability'),('deposit_held','liability'),('agency_commission','income'),
('vat_control','liability'),('suspense','liability'),('agency_expense','expense'),
('bad_debt','expense'),('rgi_subrogation','liability'),('former_tenant_debt','asset'),
('insurer_receivable','asset'),('tenant_reimbursement_payable','liability'),
('office_float','asset'),('sales_receivable','asset'),('block_receivable','asset'),('late_interest','income');

ALTER TABLE journal_entries ADD COLUMN posting_transaction xid8 NOT NULL DEFAULT pg_current_xact_id();
ALTER TABLE journal_entries ADD CONSTRAINT original_entry_fk FOREIGN KEY (reverses_entry_id) REFERENCES journal_entries(id);
ALTER TABLE bank_payments ADD CONSTRAINT original_receipt_fk FOREIGN KEY (original_receipt_id) REFERENCES bank_payments(id);
CREATE FUNCTION enforce_balanced_journal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM journal_lines WHERE journal_entry_id=NEW.id HAVING count(*)>=2 AND sum(debit_pence)=sum(credit_pence)) THEN
  RAISE EXCEPTION 'Unbalanced journal' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER balanced_journal AFTER INSERT ON journal_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_balanced_journal();
CREATE FUNCTION seal_accounting_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' AND TG_TABLE_NAME='journal_lines' THEN
  IF EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_entry_id AND j.posting_transaction=pg_current_xact_id()) THEN RETURN NEW; END IF;
 ELSIF TG_OP='UPDATE' AND TG_TABLE_NAME='bank_payments' THEN
  IF OLD.reconciliation_id IS NULL AND
    (to_jsonb(OLD)-ARRAY['reconciliation_id','reconciled_at','unallocated_pence'])=(to_jsonb(NEW)-ARRAY['reconciliation_id','reconciled_at','unallocated_pence'])
    AND NEW.unallocated_pence<=OLD.unallocated_pence AND (NEW.reconciliation_id IS NULL)=(NEW.reconciled_at IS NULL)
    AND (NEW.unallocated_pence=OLD.unallocated_pence OR NOT EXISTS(SELECT FROM payment_allocations a JOIN accounting_statement_items i ON i.id=a.id WHERE a.bank_payment_id=OLD.id AND i.statement_id IS NOT NULL))
    THEN RETURN NEW; END IF;
 ELSIF TG_OP='UPDATE' AND TG_TABLE_NAME='accounting_statement_items' THEN
  IF OLD.statement_id IS NULL AND (to_jsonb(OLD)-'statement_id')=(to_jsonb(NEW)-'statement_id') THEN RETURN NEW; END IF;
 ELSIF TG_OP='UPDATE' AND TG_TABLE_NAME='complaints' THEN
  IF OLD.closed_at IS NULL THEN RETURN NEW; END IF;
 ELSIF TG_OP='UPDATE' AND TG_TABLE_NAME='esign_envelopes' THEN
  IF OLD.status IN ('created','in_progress') OR (OLD.status='completed' AND OLD.signed_key IS NULL)
   OR (OLD.status='completed' AND (to_jsonb(OLD)-ARRAY['triggered_at','last_attempt_at','failure'])=(to_jsonb(NEW)-ARRAY['triggered_at','last_attempt_at','failure'])) THEN RETURN NEW; END IF;
 END IF;
 RAISE EXCEPTION 'Immutable accounting record' USING ERRCODE='23514';
END $$;
CREATE TRIGGER sealed_entries BEFORE UPDATE OR DELETE ON journal_entries FOR EACH ROW EXECUTE FUNCTION seal_accounting_record();
CREATE TRIGGER sealed_lines BEFORE INSERT OR UPDATE OR DELETE ON journal_lines FOR EACH ROW EXECUTE FUNCTION seal_accounting_record();
CREATE TRIGGER sealed_payments BEFORE UPDATE OR DELETE ON bank_payments FOR EACH ROW EXECUTE FUNCTION seal_accounting_record();
CREATE TRIGGER sealed_allocations BEFORE UPDATE OR DELETE ON payment_allocations FOR EACH ROW EXECUTE FUNCTION seal_accounting_record();
CREATE TRIGGER sealed_adjustments BEFORE UPDATE OR DELETE ON accounting_adjustments FOR EACH ROW EXECUTE FUNCTION seal_accounting_record();
CREATE TRIGGER sealed_claims BEFORE UPDATE OR DELETE ON accounting_statement_items FOR EACH ROW EXECUTE FUNCTION seal_accounting_record();
CREATE TRIGGER sealed_reconciliation BEFORE UPDATE OR DELETE ON bank_reconciliations FOR EACH ROW EXECUTE FUNCTION seal_accounting_record();
CREATE TRIGGER sealed_documents BEFORE UPDATE OR DELETE ON documents FOR EACH ROW EXECUTE FUNCTION seal_accounting_record();
CREATE TRIGGER sealed_envelopes BEFORE UPDATE OR DELETE ON esign_envelopes FOR EACH ROW EXECUTE FUNCTION seal_accounting_record();
CREATE TRIGGER sealed_complaints BEFORE UPDATE OR DELETE ON complaints FOR EACH ROW EXECUTE FUNCTION seal_accounting_record();
CREATE TRIGGER sealed_complaint_events BEFORE UPDATE OR DELETE ON complaint_events FOR EACH ROW EXECUTE FUNCTION seal_accounting_record();
CREATE TRIGGER sealed_audits BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW WHEN (OLD.entity_type IN ('ledger','complaint','document')) EXECUTE FUNCTION seal_accounting_record();
