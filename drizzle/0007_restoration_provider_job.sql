CREATE TYPE "public"."restoration_provider" AS ENUM('fake', 'replicate', 'gemini');--> statement-breakpoint
ALTER TABLE "restorations" ADD COLUMN "provider_job_id" text;--> statement-breakpoint
ALTER TABLE "restorations" ADD COLUMN "provider" "restoration_provider";--> statement-breakpoint
ALTER TABLE "restorations" ADD COLUMN "polling_until" timestamp with time zone;