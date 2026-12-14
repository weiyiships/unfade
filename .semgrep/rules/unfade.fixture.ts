// Semgrep test target for unfade.yml (semgrep --test). Not part of the app:
// tsc skips dot-folders, and .semgrepignore keeps it out of normal scans.
"use client";
import { jwtVerify, decodeJwt } from "jose";
import { sql } from "drizzle-orm";
// ruleid: unfade-provider-sdk-outside-adapter
import Replicate from "replicate";

// ruleid: unfade-edge-runtime
export const runtime = "edge";

export async function examples(name: string, token: string, key: Uint8Array) {
  // ruleid: unfade-drizzle-sql-raw
  const bad = sql.raw(`select * from ${name}`);
  // ok: unfade-drizzle-sql-raw
  const fine = sql.raw("now()");

  // ruleid: unfade-server-secret-in-client-component
  const secret = process.env.BLOB_READ_WRITE_TOKEN;
  // ok: unfade-server-secret-in-client-component
  const publicUrl = process.env.NEXT_PUBLIC_VERCEL_BLOB_API_URL;

  // ruleid: unfade-console-logging
  console.log("restored", name);

  // ruleid: unfade-jwt-decode-without-verify
  const claims = decodeJwt(token);

  // ruleid: unfade-jwt-weak-or-missing-audience
  await jwtVerify(token, key);
  // ruleid: unfade-jwt-weak-or-missing-audience
  await jwtVerify(token, key, { algorithms: ["HS256"] });
  // ok: unfade-jwt-weak-or-missing-audience
  await jwtVerify(token, key, {
    algorithms: ["HS256"],
    audience: "unfade:user",
  });

  return { bad, fine, secret, publicUrl, claims, Replicate };
}
