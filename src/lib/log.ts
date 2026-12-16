import "server-only";

/**
 * The places that log. A fixed list, so each line has a stable name to search
 * for in Vercel's runtime logs.
 */
export type LogEvent =
  | "auth.signup"
  | "auth.login"
  | "restorations.start"
  | "restorations.start_job"
  | "restorations.poll"
  | "restorations.delete"
  | "photos.restorations"
  | "images.photo"
  | "images.restoration"
  | "uploads.token"
  | "uploads.photo"
  | "downloads.restoration"
  | "cron.cleanup";

// Names and codes are written only if they look like identifiers, so nothing
// shaped like an email, URL, or file name can get through.
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const CODE = /^[A-Z0-9_]{2,32}$/; // Postgres "42P01", Node "ECONNREFUSED"

function nameOf(value: unknown): string {
  if (value instanceof Error)
    return NAME.test(value.name) ? value.name : "Error";
  return value === null ? "null" : typeof value;
}

function codeOf(value: unknown): string | undefined {
  const code = (value as { code?: unknown } | null | undefined)?.code;
  return typeof code === "string" && CODE.test(code) ? code : undefined;
}

/**
 * Logs an unexpected error as one JSON line on stderr (CLAUDE.md conventions).
 *
 * Only the error's name, its cause's name, and an error code are written:
 * never the message or stack. Drizzle puts the query and its parameters in the
 * message, and other errors can carry URLs, file names, or emails, none of
 * which may be logged (CLAUDE.md Don'ts).
 */
export function logError(event: LogEvent, error: unknown): void {
  const cause = error instanceof Error ? error.cause : undefined;
  const code = codeOf(cause) ?? codeOf(error);
  const line: Record<string, string> = {
    level: "error",
    event,
    errorName: nameOf(error),
  };
  if (cause instanceof Error) line.causeName = nameOf(cause);
  if (code) line.code = code;
  // The one sanctioned console call: Vercel captures stderr as runtime logs.
  console.error(JSON.stringify(line));
}
