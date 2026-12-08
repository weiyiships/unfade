import { describe, expect, it } from "vitest";
import {
  retentionCutoff,
  staleUnreferenced,
  storedPathname,
  uploadedBefore,
  VISITOR_RETENTION_MS,
} from "./retention";

const NOW = new Date("2026-12-07T09:00:00.000Z");
const CUTOFF = new Date("2026-12-06T09:00:00.000Z");

describe("retentionCutoff", () => {
  it("keeps visitor data for 24 hours", () => {
    expect(VISITOR_RETENTION_MS).toBe(24 * 60 * 60 * 1000);
    expect(retentionCutoff(NOW)).toEqual(CUTOFF);
  });
});

describe("staleUnreferenced", () => {
  const blob = (name: string, uploadedAt: Date) => ({
    url: `https://store.test/originals/${name}.jpg`,
    uploadedAt,
  });
  const justBefore = new Date(CUTOFF.getTime() - 1);

  it("returns blobs uploaded before the cutoff that nothing points to", () => {
    const old = blob("old", justBefore);
    expect(staleUnreferenced([old], new Set(), CUTOFF)).toEqual([old]);
  });

  it("keeps blobs uploaded at or after the cutoff, such as an upload being saved now", () => {
    const atCutoff = blob("at", CUTOFF);
    const fresh = blob("fresh", NOW);
    expect(staleUnreferenced([atCutoff, fresh], new Set(), CUTOFF)).toEqual([]);
  });

  it("keeps old blobs a row still points to, matched by pathname", () => {
    const saved = blob("saved", justBefore);
    const orphan = blob("orphan", justBefore);
    expect(
      staleUnreferenced(
        [saved, orphan],
        new Set(["originals/saved.jpg"]),
        CUTOFF,
      ),
    ).toEqual([orphan]);
  });
});

describe("storedPathname", () => {
  it("is the blob's path in the store, whatever the host, query, or fragment", () => {
    for (const url of [
      "https://abc.private.blob.vercel-storage.com/originals/a.jpg",
      "https://other.example/originals/a.jpg?download=1",
      "https://abc.private.blob.vercel-storage.com/originals/a.jpg#x",
    ]) {
      expect(storedPathname(url)).toBe("originals/a.jpg");
    }
  });
});

describe("uploadedBefore", () => {
  it("is true only strictly before the cutoff", () => {
    expect(
      uploadedBefore({ uploadedAt: new Date(CUTOFF.getTime() - 1) }, CUTOFF),
    ).toBe(true);
    expect(uploadedBefore({ uploadedAt: CUTOFF }, CUTOFF)).toBe(false);
  });
});
