CREATE TABLE "audit_events" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"actor_user_id" text,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"action" text NOT NULL,
	"detail" text,
	"restricted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "branches" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"email" text,
	"auto_send_pre_valuation_pack" boolean DEFAULT true NOT NULL,
	"proposal_approval" text DEFAULT 'on_risk' NOT NULL,
	"allow_self_approval" boolean DEFAULT false NOT NULL,
	"lone_worker_checks_enabled" boolean DEFAULT true NOT NULL,
	"manual_aml_four_eyes" boolean DEFAULT false NOT NULL,
	"minimum_sales_fee_percent" double precision,
	"minimum_lettings_fee_percent" double precision,
	"sender_name" text,
	"reply_to_email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brands" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"name" text NOT NULL,
	"logo_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comparable_evidence" (
	"id" text PRIMARY KEY,
	"valuation_id" text NOT NULL,
	"leg_kind" text NOT NULL,
	"market_transaction_id" text,
	"kind" text NOT NULL,
	"source" text NOT NULL,
	"provider_name" text,
	"address" text NOT NULL,
	"postcode" text NOT NULL,
	"property_type" text,
	"bedrooms" integer,
	"floor_area_sq_ft" integer,
	"amount_pence" bigint NOT NULL,
	"rent_frequency" text,
	"transacted_on" date NOT NULL,
	"distance_metres" integer,
	"adjustment_pence" bigint DEFAULT 0 NOT NULL,
	"adjustment_reason" text,
	"attribution" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compliance_holds" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"instruction_id" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"reported_by_user_id" text NOT NULL,
	"report_text" text NOT NULL,
	"decision" text,
	"decision_note" text,
	"consent_requested_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "file_notes" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"kind" text NOT NULL,
	"body" text NOT NULL,
	"restricted" boolean DEFAULT false NOT NULL,
	"author_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "instructions" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"reference" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"property_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"valuation_id" text,
	"owner_party_ids" text[] NOT NULL,
	"terms" jsonb NOT NULL,
	"hmo_licensed" boolean DEFAULT false NOT NULL,
	"company_let" boolean DEFAULT false NOT NULL,
	"has_section21_personal_interest" boolean DEFAULT false NOT NULL,
	"signing_channel" text,
	"owner_is_consumer" boolean DEFAULT true NOT NULL,
	"signed_at" timestamp with time zone,
	"cooling_off_ends_at" timestamp with time zone,
	"early_start_waiver_signed_at" timestamp with time zone,
	"owner_compliance_cleared_at" timestamp with time zone,
	"ownership_verified_at" timestamp with time zone,
	"finance_setup" jsonb,
	"finance_setup_completed_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revocation_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "listings" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"instruction_id" text NOT NULL,
	"property_id" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'instructed' NOT NULL,
	"on_market" boolean DEFAULT false NOT NULL,
	"market_from" date,
	"market_to" date,
	"price_pence" bigint,
	"material_info" jsonb NOT NULL,
	"primary_photo_media_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_capability_status" (
	"capability" text PRIMARY KEY,
	"provider" text,
	"last_success_at" timestamp with time zone,
	"last_error" text,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"disabled_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "market_import_runs" (
	"id" text PRIMARY KEY,
	"source" text NOT NULL,
	"file_key" text NOT NULL UNIQUE,
	"rows_applied" integer DEFAULT 0 NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_transactions" (
	"id" text PRIMARY KEY,
	"organisation_id" text,
	"source" text NOT NULL,
	"provider_name" text,
	"source_record_id" text NOT NULL,
	"kind" text NOT NULL,
	"address" text NOT NULL,
	"postcode" text NOT NULL,
	"outward_code" text NOT NULL,
	"latitude" double precision,
	"longitude" double precision,
	"property_type" text,
	"tenure" text,
	"new_build" boolean,
	"bedrooms" integer,
	"floor_area_sq_ft" integer,
	"amount_pence" bigint NOT NULL,
	"rent_frequency" text,
	"transacted_on" date NOT NULL,
	"attribution" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organisations" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"eur_gbp_rate" double precision,
	"eur_gbp_rate_set_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_messages" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"channel" text NOT NULL,
	"to_address" text NOT NULL,
	"template" text NOT NULL,
	"subject" text,
	"body" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"related_entity" text,
	"related_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "outbox_events" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text,
	"topic" text NOT NULL,
	"audience" text DEFAULT 'branch' NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "pack_templates" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"valuation_type" text NOT NULL,
	"block_order" text[] NOT NULL,
	"disabled_blocks" text[] DEFAULT '{}'::text[] NOT NULL,
	"intro_copy" text NOT NULL,
	"marketing_copy" text NOT NULL,
	"management_copy" text NOT NULL,
	"next_steps_copy" text NOT NULL,
	"show_indicative_range" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "parties" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"kind" text NOT NULL,
	"display_name" text NOT NULL,
	"email" text,
	"phone" text,
	"marketing_consent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pre_valuation_packs" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"valuation_id" text NOT NULL,
	"version" integer NOT NULL,
	"status" text NOT NULL,
	"token" text NOT NULL UNIQUE,
	"channels" text[] DEFAULT '{}'::text[] NOT NULL,
	"sent_at" timestamp with time zone,
	"first_viewed_at" timestamp with time zone,
	"last_viewed_at" timestamp with time zone,
	"view_count" integer DEFAULT 0 NOT NULL,
	"sections_viewed" text[] DEFAULT '{}'::text[] NOT NULL,
	"questionnaire" jsonb,
	"questionnaire_completed_at" timestamp with time zone,
	"uploaded_document_names" text[] DEFAULT '{}'::text[] NOT NULL,
	"rebook_requested_at" timestamp with time zone,
	"rebook_preferred_times" text,
	"reminder_sent_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"revoked_reason" text,
	"superseded_by_id" text,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "properties" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text NOT NULL,
	"line1" text NOT NULL,
	"line2" text,
	"town" text NOT NULL,
	"county" text,
	"postcode" text NOT NULL,
	"uprn" text,
	"latitude" double precision,
	"longitude" double precision,
	"property_type" text,
	"bedrooms" integer,
	"tenure" text DEFAULT 'unknown' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "property_change_log" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"property_id" text NOT NULL,
	"listing_id" text,
	"user_id" text,
	"field" text NOT NULL,
	"old_value" text,
	"new_value" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "property_intelligence" (
	"property_id" text,
	"capability" text,
	"value" jsonb,
	"provider" text NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone,
	"attribution" text,
	"manual" boolean DEFAULT false NOT NULL,
	CONSTRAINT "property_intelligence_pkey" PRIMARY KEY("property_id","capability")
);
--> statement-breakpoint
CREATE TABLE "property_media" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"property_id" text NOT NULL,
	"kind" text NOT NULL,
	"visibility" text DEFAULT 'internal' NOT NULL,
	"storage_key" text,
	"file_name" text NOT NULL,
	"captured_during_valuation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "property_owners" (
	"property_id" text,
	"party_id" text,
	"share_percent" double precision,
	"role" text DEFAULT 'owner' NOT NULL,
	CONSTRAINT "property_owners_pkey" PRIMARY KEY("property_id","party_id")
);
--> statement-breakpoint
CREATE TABLE "reference_sequences" (
	"organisation_id" text,
	"name" text,
	"value" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "reference_sequences_pkey" PRIMARY KEY("organisation_id","name")
);
--> statement-breakpoint
CREATE TABLE "report_view_events" (
	"id" text PRIMARY KEY,
	"report_version_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff_memberships" (
	"user_id" text,
	"organisation_id" text,
	"role" text NOT NULL,
	"branch_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"permissions" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_memberships_pkey" PRIMARY KEY("user_id","organisation_id")
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"branch_id" text,
	"kind" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"title" text NOT NULL,
	"detail" text,
	"due_at" timestamp with time zone NOT NULL,
	"urgent" boolean DEFAULT false NOT NULL,
	"assignee_user_id" text,
	"valuation_id" text,
	"instruction_id" text,
	"leg_kind" text,
	"dedupe_key" text UNIQUE,
	"completed_at" timestamp with time zone,
	"completion_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "testimonials" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"text" text NOT NULL,
	"attribution" text NOT NULL,
	"given_on" date NOT NULL,
	"consent_recorded" boolean NOT NULL,
	"staff_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "valuation_appointments" (
	"id" text PRIMARY KEY,
	"valuation_id" text NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"valuer_user_ids" text[] NOT NULL,
	"status" text NOT NULL,
	"no_show_reason" text,
	"cancellation_reason" text,
	"arrived_at" timestamp with time zone,
	"departed_at" timestamp with time zone,
	"recorded_by_user_id" text,
	"lone_worker_alerted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "valuation_legs" (
	"id" text PRIMARY KEY,
	"valuation_id" text NOT NULL,
	"kind" text NOT NULL,
	"valuer_user_id" text,
	"leg_status" text DEFAULT 'pending' NOT NULL,
	"terms" jsonb NOT NULL,
	"intro_message" text,
	"no_comparables_reason" text,
	"deferred_until" date,
	"deferral_reason" text,
	"cancellation_reason" text,
	"lost_detail" jsonb,
	"competitor_listing" jsonb,
	"converted_instruction_id" text,
	"estimated_annual_rent_pence" bigint,
	"estimated_gross_yield_bps" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "valuation_owners" (
	"valuation_id" text,
	"party_id" text,
	CONSTRAINT "valuation_owners_pkey" PRIMARY KEY("valuation_id","party_id")
);
--> statement-breakpoint
CREATE TABLE "valuation_report_versions" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"valuation_id" text NOT NULL,
	"version_number" integer NOT NULL,
	"mode" text NOT NULL,
	"status" text NOT NULL,
	"token" text UNIQUE,
	"content" jsonb NOT NULL,
	"risk_codes" text[] DEFAULT '{}'::text[] NOT NULL,
	"author_user_id" text NOT NULL,
	"approver_user_id" text,
	"approved_at" timestamp with time zone,
	"return_comment" text,
	"published_at" timestamp with time zone,
	"proposal_opened_at" timestamp with time zone,
	"last_viewed_at" timestamp with time zone,
	"view_count" integer DEFAULT 0 NOT NULL,
	"superseded_by_id" text,
	"revoked_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "valuation_visits" (
	"valuation_id" text PRIMARY KEY,
	"version" integer DEFAULT 1 NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "valuations" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"reference" text NOT NULL,
	"branch_id" text NOT NULL,
	"brand_id" text NOT NULL,
	"property_id" text NOT NULL,
	"valuation_type" text NOT NULL,
	"appointment_status" text NOT NULL,
	"overall_outcome" text DEFAULT 'open' NOT NULL,
	"lead_source" text NOT NULL,
	"move_reason" text,
	"desired_move_timeframe" text,
	"years_owned" integer,
	"no_show_count" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "valuer_profiles" (
	"user_id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"display_name" text NOT NULL,
	"photo_url" text,
	"bio" text,
	"qualifications" text[] DEFAULT '{}'::text[] NOT NULL,
	"languages" text[] DEFAULT '{}'::text[] NOT NULL,
	"years_in_area" integer,
	"areas_covered" text[] DEFAULT '{}'::text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" text PRIMARY KEY,
	"organisation_id" text NOT NULL,
	"party_id" text NOT NULL,
	"subject_role" text NOT NULL,
	"instruction_id" text,
	"use" text NOT NULL,
	"provider" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"identity" text DEFAULT 'pending' NOT NULL,
	"sanctions" text DEFAULT 'pending' NOT NULL,
	"pep_flag" boolean DEFAULT false NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"provider_session_id" text,
	"link_url" text,
	"link_expires_at" timestamp with time zone,
	"reminders_sent" integer DEFAULT 0 NOT NULL,
	"completed_at" timestamp with time zone,
	"expires_on" date,
	"override_reason" text,
	"provider_summary" text,
	"report_document_name" text,
	"recorded_by_user_id" text,
	"confirmed_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "audit_events_entity_type_entity_id_index" ON "audit_events" ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "comparable_evidence_valuation_id_leg_kind_index" ON "comparable_evidence" ("valuation_id","leg_kind");--> statement-breakpoint
CREATE INDEX "compliance_holds_instruction_id_status_index" ON "compliance_holds" ("instruction_id","status");--> statement-breakpoint
CREATE INDEX "file_notes_entity_type_entity_id_index" ON "file_notes" ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "instructions_organisation_id_reference_index" ON "instructions" ("organisation_id","reference");--> statement-breakpoint
CREATE INDEX "instructions_property_id_index" ON "instructions" ("property_id");--> statement-breakpoint
CREATE UNIQUE INDEX "listings_instruction_id_index" ON "listings" ("instruction_id");--> statement-breakpoint
CREATE INDEX "listings_property_id_index" ON "listings" ("property_id");--> statement-breakpoint
CREATE UNIQUE INDEX "market_transactions_source_source_record_id_index" ON "market_transactions" ("source","source_record_id");--> statement-breakpoint
CREATE INDEX "market_transactions_outward_code_transacted_on_index" ON "market_transactions" ("outward_code","transacted_on");--> statement-breakpoint
CREATE INDEX "market_transactions_organisation_id_index" ON "market_transactions" ("organisation_id");--> statement-breakpoint
CREATE INDEX "outbound_messages_status_created_at_index" ON "outbound_messages" ("status","created_at");--> statement-breakpoint
CREATE INDEX "outbox_events_published_at_created_at_index" ON "outbox_events" ("published_at","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pack_templates_brand_id_valuation_type_index" ON "pack_templates" ("brand_id","valuation_type");--> statement-breakpoint
CREATE INDEX "parties_organisation_id_email_index" ON "parties" ("organisation_id","email");--> statement-breakpoint
CREATE INDEX "parties_organisation_id_phone_index" ON "parties" ("organisation_id","phone");--> statement-breakpoint
CREATE INDEX "pre_valuation_packs_valuation_id_index" ON "pre_valuation_packs" ("valuation_id");--> statement-breakpoint
CREATE INDEX "properties_organisation_id_postcode_index" ON "properties" ("organisation_id","postcode");--> statement-breakpoint
CREATE INDEX "properties_organisation_id_uprn_index" ON "properties" ("organisation_id","uprn");--> statement-breakpoint
CREATE INDEX "report_view_events_report_version_id_created_at_index" ON "report_view_events" ("report_version_id","created_at");--> statement-breakpoint
CREATE INDEX "staff_memberships_user_id_index" ON "staff_memberships" ("user_id");--> statement-breakpoint
CREATE INDEX "tasks_organisation_id_status_due_at_index" ON "tasks" ("organisation_id","status","due_at");--> statement-breakpoint
CREATE INDEX "tasks_valuation_id_index" ON "tasks" ("valuation_id");--> statement-breakpoint
CREATE INDEX "valuation_appointments_valuation_id_index" ON "valuation_appointments" ("valuation_id");--> statement-breakpoint
CREATE INDEX "valuation_appointments_status_end_at_index" ON "valuation_appointments" ("status","end_at");--> statement-breakpoint
CREATE UNIQUE INDEX "valuation_legs_valuation_id_kind_index" ON "valuation_legs" ("valuation_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "valuation_report_versions_valuation_id_version_number_index" ON "valuation_report_versions" ("valuation_id","version_number");--> statement-breakpoint
CREATE UNIQUE INDEX "valuations_organisation_id_reference_index" ON "valuations" ("organisation_id","reference");--> statement-breakpoint
CREATE INDEX "valuations_organisation_id_branch_id_appointment_status_index" ON "valuations" ("organisation_id","branch_id","appointment_status");--> statement-breakpoint
CREATE INDEX "valuations_property_id_index" ON "valuations" ("property_id");--> statement-breakpoint
CREATE INDEX "verifications_instruction_id_index" ON "verifications" ("instruction_id");--> statement-breakpoint
CREATE INDEX "verifications_party_id_index" ON "verifications" ("party_id");--> statement-breakpoint
CREATE UNIQUE INDEX "verifications_provider_provider_session_id_index" ON "verifications" ("provider","provider_session_id");