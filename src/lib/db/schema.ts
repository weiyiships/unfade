import { sql } from "drizzle-orm";
import type { RestorationOptions } from "@/lib/domain/restoration-options";
import { RATE_LIMIT_BUCKETS } from "@/lib/domain/rate-limits";
import { RESTORATION_STATUSES } from "@/lib/domain/restoration-status";
import { PROVIDER_NAMES } from "@/lib/restoration/provider-names";
import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  "users",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_email_lower_idx").on(sql`lower(${t.email})`)],
);

export const photos = pgTable(
  "photos",
  {
    id: id(),
    // Null for visitor uploads (PRD FR-6).
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    // The visitor session (signed cookie) that owns a visitor upload. Null for
    // account photos (CLAUDE.md decision 7, #9).
    visitorSessionId: uuid("visitor_session_id"),
    originalUrl: text("original_url").notNull(),
    fileName: text("file_name").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("photos_width_positive", sql`${t.width} > 0`),
    check("photos_height_positive", sql`${t.height} > 0`),
    // A photo belongs to exactly one account user or one visitor session.
    check(
      "photos_exactly_one_owner",
      sql`num_nonnulls(${t.userId}, ${t.visitorSessionId}) = 1`,
    ),
    // Postgres doesn't index FK columns. Serves the users → photos cascade,
    // FR-6 history by user, and the visitor cleanup (user_id IS NULL, created_at < cutoff).
    index("photos_user_id_created_at_idx").on(t.userId, t.createdAt),
    // Serves a visitor's own photos and the #18 cleanup of visitor uploads by age.
    index("photos_visitor_session_id_created_at_idx").on(
      t.visitorSessionId,
      t.createdAt,
    ),
    // One stored image becomes at most one photo, so finalizing an upload
    // twice (a replay, or a second owner) fails instead of sharing it (#8).
    uniqueIndex("photos_original_url_idx").on(t.originalUrl),
  ],
);

export const restorationStatus = pgEnum(
  "restoration_status",
  RESTORATION_STATUSES,
);

export const restorationProvider = pgEnum(
  "restoration_provider",
  PROVIDER_NAMES,
);

export const restorations = pgTable(
  "restorations",
  {
    id: id(),
    photoId: uuid("photo_id")
      .notNull()
      .references(() => photos.id, { onDelete: "cascade" }),
    optionsJson: jsonb("options_json").$type<RestorationOptions>().notNull(),
    status: restorationStatus("status").notNull().default("queued"),
    resultUrl: text("result_url"),
    error: text("error"),
    createdAt: createdAt(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    // Set when the provider job starts (#11). Chained providers replace the
    // id as each step starts. `provider` keeps old jobs on their own adapter
    // after RESTORATION_PROVIDER changes (#7).
    providerJobId: text("provider_job_id"),
    provider: restorationProvider("provider"),
    // Poll lease: only the request that set it may call getStatus until it
    // passes (CLAUDE.md decision 2).
    pollingUntil: timestamp("polling_until", { withTimezone: true }),
  },
  (t) => [
    // Serves the photos → restorations cascade (one lookup per deleted photo)
    // and the FR-6 history join.
    index("restorations_photo_id_created_at_idx").on(t.photoId, t.createdAt),
  ],
);

export const rateLimitBucket = pgEnum("rate_limit_bucket", RATE_LIMIT_BUCKETS);

/**
 * Sliding-window rate limits (#19). One row per bucket and key. `key_hash` is
 * an HMAC of the IP, user id, or email, never the raw value. `hits` holds only
 * the timestamps still inside the window, so at most `limit` of them.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    bucket: rateLimitBucket("bucket").notNull(),
    keyHash: text("key_hash").notNull(),
    hits: timestamp("hits", { withTimezone: true }).array().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.bucket, t.keyHash] })],
);
