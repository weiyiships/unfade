import { describe, expect, it } from "vitest";
import { photoRestorationsResponseSchema } from "./photo-restorations";

const ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";
const entry = {
  id: ID,
  options: { restore: true, faces: false, colorize: false },
  createdAt: "2026-12-12T10:00:00.000Z",
  resultImageUrl: `/api/restorations/${ID}/image`,
};

describe("photoRestorationsResponseSchema", () => {
  it("accepts succeeded results with options or null options", () => {
    const parsed = photoRestorationsResponseSchema.parse({
      restorations: [entry, { ...entry, options: null }],
    });
    expect(parsed.restorations).toHaveLength(2);
    expect(parsed.restorations[1]?.options).toBeNull();
  });

  it("rejects anything but our own image route", () => {
    const result = photoRestorationsResponseSchema.safeParse({
      restorations: [
        { ...entry, resultImageUrl: "https://store.blob.example/r.png" },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("rejects a time that isn't an ISO date", () => {
    const result = photoRestorationsResponseSchema.safeParse({
      restorations: [{ ...entry, createdAt: "yesterday" }],
    });
    expect(result.success).toBe(false);
  });
});
