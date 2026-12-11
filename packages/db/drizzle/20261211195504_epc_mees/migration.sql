ALTER TABLE "properties" ADD COLUMN "epc_commissioned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "mees_exemption" jsonb;