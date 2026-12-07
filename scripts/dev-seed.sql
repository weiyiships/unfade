-- Synthetic data for the local dev database (compose.yaml). Never run against Neon.
-- No real people or photos: names, emails, and URLs are generated placeholders.
--
--   docker exec -i unfade-dev-pg psql -U unfade -d unfade_dev < scripts/dev-seed.sql
--
-- Shape: 2,000 account users with 10 photos each, 10,000 visitor photos
-- (user_id null, a third older than 24 hours) owned by 2,000 visitor sessions of
-- 5 photos each, and 2 restorations per photo.

BEGIN;

TRUNCATE restorations, photos, users;

INSERT INTO users (name, email, password_hash, created_at)
SELECT
  'Seed User ' || g,
  'seed-user-' || g || '@example.test',
  '$2b$12$seedseedseedseedseedseOnotarealhashnotarealhashnotareal',
  now() - (g || ' minutes')::interval
FROM generate_series(1, 2000) AS g;

INSERT INTO photos (user_id, original_url, file_name, width, height, created_at)
SELECT
  u.id,
  'https://blob.example.test/originals/' || gen_random_uuid() || '.jpg',
  'seed-photo-' || p || '.jpg',
  1200,
  800,
  now() - ((random() * 90) || ' days')::interval
FROM users AS u
CROSS JOIN generate_series(1, 10) AS p;

WITH visitors AS (
  SELECT n, gen_random_uuid() AS session_id FROM generate_series(1, 2000) AS n
)
INSERT INTO photos (user_id, visitor_session_id, original_url, file_name, width, height, created_at)
SELECT
  NULL,
  v.session_id,
  'https://blob.example.test/originals/' || gen_random_uuid() || '.jpg',
  'visitor-photo-' || g || '.jpg',
  1024,
  768,
  now() - ((random() * 36) || ' hours')::interval
FROM generate_series(1, 10000) AS g
JOIN visitors AS v ON v.n = (g - 1) / 5 + 1;

INSERT INTO restorations (photo_id, options_json, status, result_url, created_at, completed_at)
SELECT
  ph.id,
  '{"restore": true, "faces": false, "colorize": false}'::jsonb,
  'succeeded',
  'https://blob.example.test/results/' || gen_random_uuid() || '.png',
  ph.created_at + interval '1 minute',
  ph.created_at + interval '2 minutes'
FROM photos AS ph
CROSS JOIN generate_series(1, 2);

ANALYZE;

COMMIT;
