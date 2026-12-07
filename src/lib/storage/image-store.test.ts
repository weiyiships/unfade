import { describe, expect, it } from "vitest";
import { FakeImageStore } from "./fake-image-store";
import { selectImageStore } from "./select-image-store";

const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

describe("FakeImageStore", () => {
  it("reads back what was put, as a stream", async () => {
    const store = new FakeImageStore();
    store.put("https://blob.example/originals/a.jpg", bytes, "image/jpeg");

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

describe("selectImageStore", () => {
  it("returns one shared fake store for IMAGE_STORE=fake", () => {
    const a = selectImageStore({ IMAGE_STORE: "fake" });

    expect(a).toBeInstanceOf(FakeImageStore);
    expect(selectImageStore({ IMAGE_STORE: "fake" })).toBe(a);
  });

  it("points at #8 while the Vercel Blob store isn't built", () => {
    expect(() => selectImageStore({})).toThrow(/#8/);
    expect(() => selectImageStore({ IMAGE_STORE: "blob" })).toThrow(/#8/);
  });

  it("rejects an unknown store name", () => {
    expect(() => selectImageStore({ IMAGE_STORE: "s3" })).toThrow(
      /IMAGE_STORE/,
    );
  });
});
