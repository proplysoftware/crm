CREATE TABLE "accounting_demand_pricing" (
	"invoice_id" text PRIMARY KEY,
	"revision_id" text NOT NULL,
	"effective_pence" bigint NOT NULL,
	"fee_pence" bigint NOT NULL,
	"vat_pence" bigint NOT NULL,
	CONSTRAINT "demand_pricing_nonnegative" CHECK ("effective_pence">=0 and "fee_pence">=0 and "vat_pence">=0)
);
--> statement-breakpoint
CREATE TABLE "accounting_invoice_links" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"invoice_id" text NOT NULL,
	"token_hash" text NOT NULL UNIQUE,
	"storage_key" text NOT NULL,
	"sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "accounting_invoice_links_invoice_id_index" ON "accounting_invoice_links" ("invoice_id");--> statement-breakpoint
ALTER TABLE "accounting_demand_pricing" ADD CONSTRAINT "accounting_demand_pricing_invoice_id_letting_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "letting_invoices"("id");--> statement-breakpoint
ALTER TABLE "accounting_invoice_links" ADD CONSTRAINT "accounting_invoice_links_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "accounting_invoice_links" ADD CONSTRAINT "accounting_invoice_links_invoice_id_letting_invoices_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "letting_invoices"("id");