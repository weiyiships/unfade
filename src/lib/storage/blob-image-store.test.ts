import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Tests never talk to real Blob: every SDK call is a stub.
const sdk = vi.hoisted(() => {
  class BlobNotFoundError extends Error {}
  return {
    BlobNotFoundError,
    get: vi.fn(),
    put: vi.fn(),
    head: vi.fn(),
    issueSignedToken: vi.fn(),
    presignUrl: vi.fn(),
    list: vi.fn(),
    del: vi.fn(),
  };
});
vi.mock("@vercel/blob", () => sdk);

import { BlobImageStore } from "./blob-image-store";

const STORED =
  "https://abc123.private.blob.vercel-storage.com/originals/3f2b8c1e-9a4d-4e7f-8b6a-1c2d3e4f5a6b.jpg";
const stream = () => new Blob([new Uint8Array([1, 2, 3])]).stream();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-07T12:00:00Z"));
  for (const fn of [
    sdk.get,
    sdk.put,
    sdk.head,
    sdk.issueSignedToken,
    sdk.presignUrl,
    sdk.list,
    sdk.del,
  ]) {
    fn.mockReset();
  }
});

afterEach(() => {
  vi.useRealTimers();
});

describe("BlobImageStore.read", () => {
  it("streams a private blob with its content type", async () => {
    const body = stream();
    sdk.get.mockResolvedValue({
      statusCode: 200,
      stream: body,
      blob: { contentType: "image/jpeg", size: 3 },
    });

    const image = await new BlobImageStore().read(STORED);

    expect(sdk.get).toHaveBeenCalledWith(STORED, { access: "private" });
    expect(image).toEqual({ body, contentType: "image/jpeg" });
  });

  it("returns null when the blob is gone", async () => {
    sdk.get.mockResolvedValue(null);

    expect(await new BlobImageStore().read(STORED)).toBeNull();
  });
});

describe("BlobImageStore.put", () => {
  it("stores privately under the exact key and returns the stored URL", async () => {
    const body = stream();
    sdk.put.mockResolvedValue({
      url: "https://abc123.private.blob.vercel-storage.com/results/r1.png",
    });

    const url = await new BlobImageStore().put(
      "results/r1.png",
      body,
      "image/png",
    );

    expect(url).toBe(
      "https://abc123.private.blob.vercel-storage.com/results/r1.png",
    );
    expect(sdk.put).toHaveBeenCalledWith("results/r1.png", body, {
      access: "private",
      contentType: "image/png",
      addRandomSuffix: false,
      // A retried poll re-copies the same restoration's result to the same key.
      allowOverwrite: true,
    });
  });
});

describe("BlobImageStore.stat", () => {
  it("returns the upload's URL, size, and real content type", async () => {
    sdk.head.mockResolvedValue({
      url: STORED,
      size: 2048,
      contentType: "image/jpeg",
      pathname: "originals/x.jpg",
    });

    const info = await new BlobImageStore().stat("originals/x.jpg");

    expect(sdk.head).toHaveBeenCalledWith("originals/x.jpg");
    expect(info).toEqual({
      url: STORED,
      size: 2048,
      contentType: "image/jpeg",
    });
  });

  it("returns null when nothing was uploaded there", async () => {
    sdk.head.mockRejectedValue(new sdk.BlobNotFoundError("not found"));

    expect(await new BlobImageStore().stat("originals/x.jpg")).toBeNull();
  });

  it("rethrows other Blob errors instead of calling them missing", async () => {
    sdk.head.mockRejectedValue(new Error("Vercel Blob: service unavailable"));

    await expect(new BlobImageStore().stat("originals/x.jpg")).rejects.toThrow(
      /unavailable/,
    );
  });
});

describe("BlobImageStore.providerUrl", () => {
  it("signs a read-only URL for that one blob, valid for 5 minutes", async () => {
    const token = { delegationToken: "d", clientSigningToken: "c" };
    sdk.issueSignedToken.mockResolvedValue({ ...token, validUntil: 0 });
    sdk.presignUrl.mockResolvedValue({
      presignedUrl: "https://abc123.private.blob.vercel-storage.com/signed",
    });
    const fiveMinutes = Date.parse("2026-12-07T12:05:00Z");

    const url = await new BlobImageStore().providerUrl(STORED);

    const pathname = "originals/3f2b8c1e-9a4d-4e7f-8b6a-1c2d3e4f5a6b.jpg";
    expect(sdk.issueSignedToken).toHaveBeenCalledWith({
      pathname,
      operations: ["get"],
      validUntil: fiveMinutes,
    });
    expect(sdk.presignUrl).toHaveBeenCalledWith(
      { ...token, validUntil: 0 },
      {
        operation: "get",
        pathname,
        access: "private",
        validUntil: fiveMinutes,
      },
    );
    expect(url).toBe("https://abc123.private.blob.vercel-storage.com/signed");
  });
});

describe("BlobImageStore.list (#18)", () => {
  const blob = (name: string) => ({
    url: `https://abc123.private.blob.vercel-storage.com/originals/${name}.jpg`,
    pathname: `originals/${name}.jpg`,
    downloadUrl: "https://abc123.private.blob.vercel-storage.com/d",
    size: 10,
    uploadedAt: new Date("2026-12-01T00:00:00Z"),
    etag: "e",
  });

  it("walks every page under the prefix and yields each URL and upload time", async () => {
    sdk.list
      .mockResolvedValueOnce({
        blobs: [blob("a")],
        cursor: "c1",
        hasMore: true,
      })
      .mockResolvedValueOnce({ blobs: [blob("b")], hasMore: false });

    const found: { url: string; uploadedAt: Date }[] = [];
    for await (const item of new BlobImageStore().list("originals/")) {
      found.push(item);
    }

    expect(sdk.list).toHaveBeenNthCalledWith(1, {
      prefix: "originals/",
      cursor: undefined,
    });
    expect(sdk.list).toHaveBeenNthCalledWith(2, {
      prefix: "originals/",
      cursor: "c1",
    });
    expect(found).toEqual([
      { url: blob("a").url, uploadedAt: blob("a").uploadedAt },
      { url: blob("b").url, uploadedAt: blob("b").uploadedAt },
    ]);
  });
});

describe("BlobImageStore.delete (#18)", () => {
  const url = (i: number) =>
    `https://abc123.private.blob.vercel-storage.com/originals/${i}.jpg`;

  it("deletes in chunks of at most 100 URLs", async () => {
    sdk.del.mockResolvedValue(undefined);
    const urls = Array.from({ length: 250 }, (_, i) => url(i));

    await new BlobImageStore().delete(urls);

    const chunks = sdk.del.mock.calls.map(([chunk]) => chunk as string[]);
    expect(chunks.map((chunk) => chunk.length)).toEqual([100, 100, 50]);
    expect(chunks.flat()).toEqual(urls);
  });

  it("does nothing for an empty list", async () => {
    await new BlobImageStore().delete([]);

    expect(sdk.del).not.toHaveBeenCalled();
  });

  it("treats blobs that are already gone as deleted, so a repeat run succeeds", async () => {
    sdk.del.mockRejectedValue(new sdk.BlobNotFoundError("not found"));

    await expect(
      new BlobImageStore().delete([url(1)]),
    ).resolves.toBeUndefined();
  });

  it("rethrows other Blob errors so the run reports a failure", async () => {
    sdk.del.mockRejectedValue(new Error("Vercel Blob: service unavailable"));

    await expect(new BlobImageStore().delete([url(1)])).rejects.toThrow(
      /unavailable/,
    );
  });
});
