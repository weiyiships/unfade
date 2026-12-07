import { getRounds } from "bcryptjs";
import { describe, expect, it } from "vitest";
import {
  BCRYPT_COST,
  DUMMY_HASH,
  hashPassword,
  verifyPassword,
} from "./password";

describe("password hashing (FR-7)", () => {
  it("hashes with bcrypt at cost 12, never storing the password", async () => {
    const hash = await hashPassword("correct horse");

    expect(BCRYPT_COST).toBe(12);
    expect(hash).toMatch(/^\$2[aby]\$12\$/);
    expect(getRounds(hash)).toBe(12);
    expect(hash).not.toContain("correct horse");
  });

  it("salts each hash", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });

  it("verifies the right password and rejects a wrong one", async () => {
    const hash = await hashPassword("correct horse");

    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("correct horsf", hash)).toBe(false);
  });

  it("has a dummy hash at the same cost that no password matches, for unknown emails", async () => {
    expect(getRounds(DUMMY_HASH)).toBe(BCRYPT_COST);
    expect(await verifyPassword("", DUMMY_HASH)).toBe(false);
    expect(await verifyPassword("password", DUMMY_HASH)).toBe(false);
  });

  it("treats a malformed stored hash as a mismatch instead of throwing", async () => {
    expect(await verifyPassword("x", "not-a-hash")).toBe(false);
  });
});
