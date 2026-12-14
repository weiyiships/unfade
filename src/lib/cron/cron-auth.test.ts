import { describe, expect, it } from "vitest";
import { checkCronAuth } from "./cron-auth";

const SECRET = "cronSecret0123456789abcdef"; // gitleaks:allow -- test value, not a credential
const env = { CRON_SECRET: SECRET };

describe("checkCronAuth", () => {
  it("accepts the header Vercel Cron sends: Bearer and the secret", () => {
    expect(checkCronAuth(`Bearer ${SECRET}`, env)).toEqual({ ok: true });
  });

  it.each([
    ["no header", null],
    ["an empty header", ""],
    ["a wrong secret", "Bearer cronSecret0123456789abcdeX"],
    ["a shorter secret", `Bearer ${SECRET.slice(0, -1)}`],
    ["a longer secret", `Bearer ${SECRET}x`],
    ["the secret without Bearer", SECRET],
    ["another scheme", `Basic ${SECRET}`],
    ["lowercase bearer", `bearer ${SECRET}`],
  ])("rejects %s", (_, header) => {
    expect(checkCronAuth(header, env)).toEqual({
      ok: false,
      reason: "unauthorized",
    });
  });

  it.each([
    ["missing", {}],
    ["empty", { CRON_SECRET: "" }],
    ["shorter than 16 characters", { CRON_SECRET: "short123" }],
    // Vercel asks for letters and digits only; anything else always fails.
    ["not letters and digits", { CRON_SECRET: "has spaces in it 12345" }],
  ])(
    "reports a %s CRON_SECRET as not configured, whatever the header",
    (_, badEnv) => {
      expect(checkCronAuth("Bearer ", badEnv)).toEqual({
        ok: false,
        reason: "not_configured",
      });
      expect(checkCronAuth(`Bearer ${SECRET}`, badEnv)).toEqual({
        ok: false,
        reason: "not_configured",
      });
    },
  );
});
