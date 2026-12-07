-- Custom migration (#9): visitor photos uploaded before visitor_session_id
-- existed get a fresh, random owner so the exactly-one-owner check in 0006 can
-- apply. No cookie carries these ids, so the photos become unreachable and the
-- #18 cleanup removes them after 24 hours like any other visitor upload.
UPDATE "photos"
SET "visitor_session_id" = gen_random_uuid()
WHERE "user_id" IS NULL AND "visitor_session_id" IS NULL;
