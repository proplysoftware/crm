CREATE TABLE "accounting_privacy_actions" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"party_id" text NOT NULL,
	"user_id" text NOT NULL,
	"basis" text NOT NULL,
	"keys" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempted_at" timestamp with time zone,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "accounting_privacy_actions_organisation_id_party_id_index" ON "accounting_privacy_actions" ("organisation_id","party_id");--> statement-breakpoint
CREATE INDEX "accounting_privacy_actions_completed_at_attempted_at_index" ON "accounting_privacy_actions" ("completed_at","attempted_at");--> statement-breakpoint
ALTER TABLE "accounting_privacy_actions" ADD CONSTRAINT "accounting_privacy_actions_branch_id_branches_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id");
--> statement-breakpoint
CREATE TRIGGER sealed_privacy_audits BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW WHEN (OLD.action='person.anonymised') EXECUTE FUNCTION seal_accounting_record();--> statement-breakpoint
CREATE FUNCTION protect_accounting_privacy_action() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.completed_at IS NULL AND (to_jsonb(OLD)-ARRAY['attempted_at','completed_at'])=(to_jsonb(NEW)-ARRAY['attempted_at','completed_at']) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Immutable privacy request' USING ERRCODE='23514';
END $$;
--> statement-breakpoint
CREATE TRIGGER sealed_privacy_requests BEFORE UPDATE OR DELETE ON accounting_privacy_actions FOR EACH ROW EXECUTE FUNCTION protect_accounting_privacy_action();
