import { describe, expect, it } from "vitest";
import { parseSessionEnv } from "./session-env";

describe("parseSessionEnv", () => {
  it("returns the secret as key bytes", () => {
    const { secret } = parseSessionEnv({ SESSION_SECRET: "s".repeat(32) });

    expect(secret).toBeInstanceOf(Uint8Array);
    expect(secret).toHaveLength(32);
  });

  it("names SESSION_SECRET when it is missing", () => {
    expect(() => parseSessionEnv({})).toThrow(/SESSION_SECRET/);
  });

  it("rejects a secret shorter than 32 characters without echoing it", () => {
    const short = "too-short-secret-value";

    expect(() => parseSessionEnv({ SESSION_SECRET: short })).toThrow(
      /at least 32/,
    );
    try {
      parseSessionEnv({ SESSION_SECRET: short });
    } catch (error) {
      expect(String(error)).not.toContain(short);
    }
  });
});
