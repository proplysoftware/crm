CREATE TABLE "accounting_rent_abatements" (
	"organisation_id" text,
	"branch_id" text,
	"tenancy_id" text NOT NULL,
	"decant_id" text,
	"start_date" date NOT NULL,
	"end_date" date,
	"percent_bps" integer NOT NULL,
	"permanent" boolean DEFAULT false NOT NULL,
	CONSTRAINT "accounting_rent_abatements_pkey" PRIMARY KEY("organisation_id","branch_id","decant_id"),
	CONSTRAINT "abatement_window" CHECK ("percent_bps" between 1 and 10000 and ("end_date" is null or "end_date" >= "start_date"))
);
--> statement-breakpoint
CREATE INDEX "accounting_rent_abatements_tenancy_id_index" ON "accounting_rent_abatements" ("tenancy_id");--> statement-breakpoint
ALTER TABLE "accounting_rent_abatements" ADD CONSTRAINT "accounting_rent_abatements_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");--> statement-breakpoint
ALTER TABLE "accounting_rent_abatements" ADD CONSTRAINT "accounting_rent_abatements_tenancy_id_tenancies_id_fkey" FOREIGN KEY ("tenancy_id") REFERENCES "tenancies"("id");