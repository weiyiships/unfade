import { describe, expect, it, vi } from "vitest";
import { BlobImageStore } from "./blob-image-store";
import { FakeImageStore } from "./fake-image-store";
import { selectImageStore } from "./select-image-store";

const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

describe("FakeImageStore", () => {
  it("reads back a seeded image, as a stream", async () => {
    const store = new FakeImageStore();
    store.seed("https://blob.example/originals/a.jpg", bytes, "image/jpeg");

    const image = await store.read("https://blob.example/originals/a.jpg");

    expect(image?.contentType).toBe("image/jpeg");
    expect(
      new Uint8Array(await new Response(image?.body).arrayBuffer()),
    ).toEqual(bytes);
  });

  it("returns null for an unknown URL", async () => {
    expect(
      await new FakeImageStore().read("https://blob.example/missing.jpg"),
    ).toBeNull();
  });
});

describe("FakeImageStore writes (#11)", () => {
  const stream = (data: Uint8Array) =>
    new Blob([new Uint8Array(data)]).stream();

  it("stores a streamed image under its key and returns a URL to read it", async () => {
    const store = new FakeImageStore();

    const url = await store.put("results/r1.png", stream(bytes), "image/png");
    const image = await store.read(url);

    expect(url).toContain("results/r1.png");
    expect(image?.contentType).toBe("image/png");
    expect(
      new Uint8Array(await new Response(image?.body).arrayBuffer()),
    ).toEqual(bytes);
  });

  it("gives the provider a URL that differs from the stored URL", async () => {
    const store = new FakeImageStore();
    const stored = "https://blob.example/originals/a.jpg";
    store.seed(stored, bytes, "image/jpeg");

    const url = await store.providerUrl(stored);

    expect(url).not.toBe(stored);
    expect(new URL(url).protocol).toBe("https:");
  });
});

describe("FakeImageStore stat (#8)", () => {
  const stream = (data: Uint8Array) =>
    new Blob([new Uint8Array(data)]).stream();

  it("describes an uploaded image by its pathname without reading it", async () => {
    const store = new FakeImageStore();
    const url = await store.put(
      "originals/u1.jpg",
      stream(bytes),
      "image/jpeg",
    );

    expect(await store.stat("originals/u1.jpg")).toEqual({
      url,
      size: bytes.byteLength,
      contentType: "image/jpeg",
    });
  });

  it("returns null for a pathname nothing was uploaded to", async () => {
    expect(await new FakeImageStore().stat("originals/never.jpg")).toBeNull();
  });
});

describe("FakeImageStore list and delete (#18)", () => {
  const ORIGIN = "https://blob.example/";
  const old = new Date("2026-12-01T00:00:00Z");

  async function listAll(
    store: FakeImageStore,
    prefix: "originals/" | "results/",
  ) {
    const found: { url: string; uploadedAt: Date }[] = [];
    for await (const blob of store.list(prefix)) found.push(blob);
    return found;
  }

  it("lists only the images under a prefix, with when each was uploaded", async () => {
    const store = new FakeImageStore();
    store.seed(`${ORIGIN}originals/a.jpg`, bytes, "image/jpeg", old);
    store.seed(`${ORIGIN}results/r.png`, bytes, "image/png", old);

    expect(await listAll(store, "originals/")).toEqual([
      { url: `${ORIGIN}originals/a.jpg`, uploadedAt: old },
    ]);
    expect(await listAll(store, "results/")).toEqual([
      { url: `${ORIGIN}results/r.png`, uploadedAt: old },
    ]);
  });

  it("dates images stored with put at the time they were stored", async () => {
    const store = new FakeImageStore();
    const before = Date.now();

    await store.put("results/r1.png", new Blob([bytes]).stream(), "image/png");

    const [blob] = await listAll(store, "results/");
    expect(blob.uploadedAt.getTime()).toBeGreaterThanOrEqual(before);
  });

  it("deletes the listed images and ignores ones already gone", async () => {
    const store = new FakeImageStore();
    store.seed(`${ORIGIN}originals/a.jpg`, bytes, "image/jpeg");
    store.seed(`${ORIGIN}originals/b.jpg`, bytes, "image/jpeg");

    await store.delete([
      `${ORIGIN}originals/a.jpg`,
      `${ORIGIN}originals/gone.jpg`,
    ]);

    expect(await store.read(`${ORIGIN}originals/a.jpg`)).toBeNull();
    expect(await store.read(`${ORIGIN}originals/b.jpg`)).not.toBeNull();
  });
});

describe("selectImageStore", () => {
  it("returns one shared fake store for IMAGE_STORE=fake", () => {
    const a = selectImageStore({ IMAGE_STORE: "fake" });

    expect(a).toBeInstanceOf(FakeImageStore);
    expect(selectImageStore({ IMAGE_STORE: "fake" })).toBe(a);
  });

  it("shares the fake store across separate copies of this module (#20)", async () => {
    // `next dev` bundles each route on its own, so the upload route and
    // POST /api/photos each load their own copy of this module. They must
    // still see the same images.
    vi.resetModules();
    const first = await import("./select-image-store");
    vi.resetModules();
    const second = await import("./select-image-store");

    expect(first).not.toBe(second);
    expect(second.selectImageStore({ IMAGE_STORE: "fake" })).toBe(
      first.selectImageStore({ IMAGE_STORE: "fake" }),
    );
  });

  it("uses the private Vercel Blob store by default and for IMAGE_STORE=blob (#8)", () => {
    expect(selectImageStore({})).toBeInstanceOf(BlobImageStore);
    expect(selectImageStore({ IMAGE_STORE: "blob" })).toBeInstanceOf(
      BlobImageStore,
    );
  });

  it("rejects an unknown store name", () => {
    expect(() => selectImageStore({ IMAGE_STORE: "s3" })).toThrow(
      /IMAGE_STORE/,
    );
  });
});
