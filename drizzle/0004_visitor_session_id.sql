ALTER TABLE "photos" ADD COLUMN "visitor_session_id" uuid;--> statement-breakpoint
CREATE INDEX "photos_visitor_session_id_created_at_idx" ON "photos" USING btree ("visitor_session_id","created_at");