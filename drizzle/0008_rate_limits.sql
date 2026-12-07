CREATE TYPE "public"."rate_limit_bucket" AS ENUM('restorations', 'login');--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"bucket" "rate_limit_bucket" NOT NULL,
	"key_hash" text NOT NULL,
	"hits" timestamp with time zone[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rate_limits_bucket_key_hash_pk" PRIMARY KEY("bucket","key_hash")
);
