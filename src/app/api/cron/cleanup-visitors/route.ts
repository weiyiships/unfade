import type { NextRequest } from "next/server";
import { cleanupVisitorData } from "@/lib/cleanup/cleanup-visitors";
import { checkCronAuth } from "@/lib/cron/cron-auth";
import { getDb } from "@/lib/db/client";
import { logError } from "@/lib/log";
import { selectImageStore } from "@/lib/storage/select-image-store";

// One daily run; the job's per-run limits keep it well inside this.
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };

const errorResponse = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status, headers: NO_STORE });

class CronSecretNotConfiguredError extends Error {
  constructor() {
    super("CRON_SECRET is not set or is not letters and digits");
    this.name = "CronSecretNotConfiguredError";
  }
}

/**
 * The daily visitor cleanup, called by Vercel Cron (vercel.json, #18). Thin:
 * check the cron secret, run the job, report its counts.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const auth = checkCronAuth(request.headers.get("authorization"), process.env);
  if (!auth.ok && auth.reason === "not_configured") {
    logError("cron.cleanup", new CronSecretNotConfiguredError());
    return errorResponse(500, "not_configured", "Cleanup is not configured");
  }
  if (!auth.ok) return errorResponse(401, "unauthorized", "Unauthorized");

  try {
    const report = await cleanupVisitorData({
      db: getDb(),
      store: selectImageStore(process.env),
      now: new Date(),
    });
    return Response.json(report, { headers: NO_STORE });
  } catch (error) {
    logError("cron.cleanup", error);
    return errorResponse(500, "internal_error", "Something went wrong");
  }
}
