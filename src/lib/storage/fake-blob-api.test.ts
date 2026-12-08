import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  generateClientTokenFromReadWriteToken,
  put,
} from "@vercel/blob/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_UPLOAD_BYTES } from "@/lib/domain/upload-validation";
import { fakeBlobApiEnabled, handleFakeBlobPut } from "./fake-blob-api";
import { FakeImageStore } from "./fake-image-store";

const RW_TOKEN = "vercel_blob_rw_e2estore_e2e-only-not-a-real-token";
const API = "http://localhost:3100/api/test/blob";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

afterEach(() => {
  vi.unstubAllEnvs();
});

const newPathname = () => `originals/${randomUUID()}.jpg`;

/** A client token as POST /api/uploads issues it (upload-token.ts limits). */
function clientToken(
  pathname: string,
  overrides: { validUntil?: number; token?: string } = {},
) {
  return generateClientTokenFromReadWriteToken({
    token: overrides.token ?? RW_TOKEN,
    pathname,
    allowedContentTypes: ["image/jpeg", "image/png", "image/webp"],
    maximumSizeInBytes: MAX_UPLOAD_BYTES,
    addRandomSuffix: false,
    ...(overrides.validUntil ? { validUntil: overrides.validUntil } : {}),
  });
}

function putRequest(
  pathname: string,
  token: string | null,
  body: BodyInit = new Blob([JPEG]),
  contentType = "image/jpeg",
) {
  return new Request(
    `${API}/?${new URLSearchParams({ pathname }).toString()}`,
    {
      method: "PUT",
      body,
      headers: {
        "x-content-type": contentType,
        "x-vercel-blob-access": "private",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    },
  );
}

async function send(request: Request, store = new FakeImageStore()) {
  const response = await handleFakeBlobPut(request, {
    store,
    readWriteToken: RW_TOKEN,
  });
  return { response, store };
}

describe("fakeBlobApiEnabled", () => {
  it("is on only for the fake image store outside production and Vercel", () => {
    expect(
      fakeBlobApiEnabled({ IMAGE_STORE: "fake", NODE_ENV: "development" }),
    ).toBe(true);
  });

  it.each([
    ["the real Blob store", { IMAGE_STORE: "blob", NODE_ENV: "development" }],
    ["no IMAGE_STORE (Blob is the default)", { NODE_ENV: "development" }],
    ["a production build", { IMAGE_STORE: "fake", NODE_ENV: "production" }],
    [
      "a Vercel deployment",
      { IMAGE_STORE: "fake", NODE_ENV: "development", VERCEL: "1" },
    ],
  ])("is off for %s", (_, env) => {
    expect(fakeBlobApiEnabled(env)).toBe(false);
  });
});

describe("handleFakeBlobPut", () => {
  it("stores the upload where POST /api/photos will look for it", async () => {
    const pathname = newPathname();

    const { response, store } = await send(
      putRequest(pathname, await clientToken(pathname)),
    );

    expect(response.status).toBe(200);
    expect(await store.stat(pathname)).toEqual({
      url: expect.stringContaining(pathname),
      size: JPEG.byteLength,
      contentType: "image/jpeg",
    });
  });

  it("works with the real @vercel/blob client over HTTP", async () => {
    // In Node the client sends with undici, not globalThis.fetch, so it
    // talks to a real local server that runs this handler.
    const store = new FakeImageStore();
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === "string") headers.set(key, value);
      }
      const { response } = await send(
        new Request(`http://localhost${req.url}`, {
          method: req.method,
          headers,
          body: Buffer.concat(chunks),
        }),
        store,
      );
      res.writeHead(response.status, {
        "content-type": "application/json",
      });
      res.end(await response.text());
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    vi.stubEnv("VERCEL_BLOB_API_URL", `http://localhost:${port}/api/test/blob`);
    const pathname = newPathname();

    try {
      const result = await put(pathname, new Blob([JPEG]), {
        access: "private",
        token: await clientToken(pathname),
        contentType: "image/jpeg",
      });

      expect(result.pathname).toBe(pathname);
      expect(result.contentType).toBe("image/jpeg");
      expect((await store.stat(pathname))?.size).toBe(JPEG.byteLength);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it.each([
    ["no token", async () => null],
    ["a token that isn't a client token", async () => RW_TOKEN],
    [
      "a token signed with another secret",
      async (pathname: string) =>
        clientToken(pathname, {
          token: "vercel_blob_rw_e2estore_some-other-secret",
        }),
    ],
    [
      "an expired token",
      async (pathname: string) =>
        clientToken(pathname, { validUntil: Date.now() - 1000 }),
    ],
    ["a token for another pathname", async () => clientToken(newPathname())],
  ])("refuses %s and stores nothing", async (_, makeToken) => {
    const pathname = newPathname();

    const { response, store } = await send(
      putRequest(pathname, await makeToken(pathname)),
    );

    expect(response.status).toBe(403);
    expect(await store.stat(pathname)).toBeNull();
  });

  it("refuses a pathname outside originals/<uuid>.<ext>", async () => {
    const pathname = "results/anything.png";

    const { response, store } = await send(
      putRequest(pathname, await clientToken(pathname)),
    );

    expect(response.status).toBe(400);
    expect(await store.stat(pathname)).toBeNull();
  });

  it("refuses a content type the token doesn't allow", async () => {
    const pathname = newPathname();

    const { response } = await send(
      putRequest(
        pathname,
        await clientToken(pathname),
        new Blob(["GIF89a"]),
        "image/gif",
      ),
    );

    expect(response.status).toBe(400);
  });

  it("refuses a body over the token's size limit", async () => {
    const pathname = newPathname();

    const { response, store } = await send(
      putRequest(
        pathname,
        await clientToken(pathname),
        new Blob([new Uint8Array(MAX_UPLOAD_BYTES + 1)]),
      ),
    );

    expect(response.status).toBe(400);
    expect(await store.stat(pathname)).toBeNull();
  });
});
