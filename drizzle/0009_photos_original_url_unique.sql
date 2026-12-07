-- IF NOT EXISTS: the shared Neon database already has this index from the
-- branch's earlier 0008 (applied before #19's 0008_rate_limits merged).
-- Everywhere else it is created here.
CREATE UNIQUE INDEX IF NOT EXISTS "photos_original_url_idx" ON "photos" USING btree ("original_url");
