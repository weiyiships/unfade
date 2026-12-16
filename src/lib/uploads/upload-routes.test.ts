import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postPhoto } from "@/app/api/photos/route";
import { POST as postUploadToken } from "@/app/api/uploads/route";
import { photos } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import {
  ALLOWED_UPLOAD_TYPES,
  MAX_UPLOAD_BYTES,
} from "@/lib/domain/upload-validation";
import { getRequestOwner, VISITOR_COOKIE } from "@/lib/session/request-owner";
import type { FakeImageStore } from "@/lib/storage/fake-image-store";
import { selectImageStore } from "@/lib/storage/select-image-store";

const testDb = setupTestDb();

vi.mock("@/lib/db/client", () => ({ getDb: () => testDb() }));

// Never talk to real Blob: the SDK's handleUpload is replaced with a stub that
// runs our onBeforeGenerateToken and records what it returned.
const handleUpload = vi.hoisted(() => vi.fn());
vi.mock("@vercel/blob/client", () => ({ handleUpload }));

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "upload-route-test-secret-32-chars!!");
  vi.stubEnv("IMAGE_STORE", "fake");
  handleUpload.mockReset();
  handleUpload.mockImplementation(
    async (options: {
      body: { payload: { pathname: string; clientPayload: string | null } };
      onBeforeGenerateToken: (
        pathname: string,
        clientPayload: string | null,
        multipart: boolean,
      ) => Promise<unknown>;
    }) => {
      await options.onBeforeGenerateToken(
        options.body.payload.pathname,
        options.body.payload.clientPayload,
        false,
      );
      return { type: "blob.generate-client-token", clientToken: "fake-token" };
    },
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const fakeStore = () =>
  selectImageStore({ IMAGE_STORE: "fake" }) as FakeImageStore;

const PRIVATE_HOSTS = ["fake-store.test", "blob.vercel-storage.com"];

const newPathname = (ext = "jpg") => `originals/${randomUUID()}.${ext}`;

const tokenEvent = (pathname: string) => ({
  type: "blob.generate-client-token",
  payload: { pathname, clientPayload: null, multipart: false },
});

function cookieHeader(cookie?: string): Record<string, string> {
  return cookie ? { cookie: `${VISITOR_COOKIE}=${cookie}` } : {};
}

function requestToken(body: unknown, cookie?: string) {
  return postUploadToken(
    new NextRequest("http://localhost/api/uploads", {
      method: "POST",
      headers: { "content-type": "application/json", ...cookieHeader(cookie) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

function finalize(body: unknown, cookie?: string) {
  return postPhoto(
    new NextRequest("http://localhost/api/photos", {
      method: "POST",
      headers: { "content-type": "application/json", ...cookieHeader(cookie) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

function visitorCookieFrom(response: Response): string | undefined {
  const setCookie = response.headers.get("set-cookie") ?? "";
  return new RegExp(`${VISITOR_COOKIE}=([^;]+)`).exec(setCookie)?.[1];
}

async function visitorIdOf(cookie: string | undefined) {
  const owner = await getRequestOwner(
    new NextRequest("http://localhost/", { headers: cookieHeader(cookie) }),
  );
  return owner?.kind === "visitor" ? owner.visitorId : null;
}

async function json(response: Response) {
  const text = await response.text();
  for (const host of PRIVATE_HOSTS) expect(text).not.toContain(host);
  return JSON.parse(text);
}

/** The browser's direct upload, which never touches our routes. */
async function uploadToStore(pathname: string, contentType = "image/jpeg") {
  await fakeStore().put(
    pathname,
    new Blob([new Uint8Array([0xff, 0xd8, 0xff])]).stream(),
    contentType,
  );
}

describe("POST /api/uploads (client upload token)", () => {
  it("issues a token limited to JPEG, PNG, and WebP up to 10 MB", async () => {
    const response = await requestToken(tokenEvent(newPathname()));

    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({
      type: "blob.generate-client-token",
      clientToken: "fake-token",
    });
    const onBefore = handleUpload.mock.calls[0][0].onBeforeGenerateToken;
    expect(await onBefore(newPathname(), null, false)).toEqual({
      allowedContentTypes: [...ALLOWED_UPLOAD_TYPES],
      maximumSizeInBytes: MAX_UPLOAD_BYTES,
      addRandomSuffix: false,
    });
  });

  it("starts an httpOnly visitor session, so no account is needed", async () => {
    const response = await requestToken(tokenEvent(newPathname()));

    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${VISITOR_COOKIE}=`);
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(await visitorIdOf(visitorCookieFrom(response))).toMatch(
      /^[0-9a-f-]{36}$/,
    );
  });

  it("keeps a returning visitor's id", async () => {
    const first = visitorCookieFrom(
      await requestToken(tokenEvent(newPathname())),
    );

    const again = await requestToken(tokenEvent(newPathname()), first);

    expect(await visitorIdOf(visitorCookieFrom(again))).toBe(
      await visitorIdOf(first),
    );
  });

  it.each([
    ["a traversal pathname", "originals/../results/x.png"],
    ["a file-name pathname", "originals/grandma.jpg"],
    ["a GIF pathname", `originals/${randomUUID()}.gif`],
  ])("refuses %s without asking Blob for a token", async (_label, pathname) => {
    const response = await requestToken(tokenEvent(pathname));

    expect(response.status).toBe(400);
    expect((await json(response)).error.code).toBe("invalid_pathname");
    expect(handleUpload).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("refuses upload-completed webhooks, which this app doesn't use", async () => {
    const response = await requestToken({
      type: "blob.upload-completed",
      payload: { blob: {}, tokenPayload: null },
    });

    expect(response.status).toBe(400);
    expect(handleUpload).not.toHaveBeenCalled();
  });

  it("refuses a body that isn't JSON", async () => {
    const response = await requestToken("not json");

    expect(response.status).toBe(400);
    expect(handleUpload).not.toHaveBeenCalled();
  });

  it("hides SDK errors behind a generic 500", async () => {
    handleUpload.mockRejectedValueOnce(
      new Error(
        "Vercel Blob: Invalid `BLOB_READ_WRITE_TOKEN` blob.vercel-storage.com",
      ),
    );

    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await requestToken(tokenEvent(newPathname()));

    expect(response.status).toBe(500);
    expect(stderr).toHaveBeenCalledTimes(1);
    const line = String(stderr.mock.calls[0][0]);
    expect(JSON.parse(line)).toMatchObject({ event: "uploads.token" });
    expect(line).not.toContain("BLOB_READ_WRITE_TOKEN");
    stderr.mockRestore();
    expect(await json(response)).toEqual({
      error: {
        code: "internal_error",
        message:
          "We couldn't start your upload because of a problem on our side. Please try again.",
      },
    });
  });
});

describe("POST /api/photos (finalize an upload)", () => {
  async function visitorCookie() {
    return visitorCookieFrom(await requestToken(tokenEvent(newPathname())));
  }

  it("creates the visitor's photo and returns only its id", async () => {
    const cookie = await visitorCookie();
    const pathname = newPathname();
    await uploadToStore(pathname);

    const response = await finalize(
      { pathname, fileName: "Grandma 1952.jpg", width: 1200, height: 800 },
      cookie,
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await json(response);
    expect(Object.keys(body.photo)).toEqual(["id"]);
    const [photo] = await testDb()
      .select()
      .from(photos)
      .where(eq(photos.id, body.photo.id));
    expect(photo).toMatchObject({
      fileName: "Grandma 1952.jpg",
      width: 1200,
      height: 800,
      visitorSessionId: await visitorIdOf(cookie),
    });
  });

  it("404s without a visitor session and creates nothing", async () => {
    const pathname = newPathname();
    await uploadToStore(pathname);

    const response = await finalize({
      pathname,
      fileName: "a.jpg",
      width: 10,
      height: 10,
    });

    expect(response.status).toBe(404);
    expect((await json(response)).error).toEqual({
      code: "not_found",
      message:
        "We couldn't find your uploaded photo. Select Try again to upload it again.",
    });
    const url = (await fakeStore().stat(pathname))?.url ?? "";
    expect(
      await testDb().select().from(photos).where(eq(photos.originalUrl, url)),
    ).toEqual([]);
  });

  it("maps finalize errors to their status codes", async () => {
    const cookie = await visitorCookie();
    const gif = newPathname();
    await uploadToStore(gif, "image/gif");
    const twice = newPathname();
    await uploadToStore(twice);
    const ok = { fileName: "a.jpg", width: 10, height: 10 };
    await finalize({ pathname: twice, ...ok }, cookie);

    const responses = await Promise.all([
      finalize({ pathname: "originals/../x.jpg", ...ok }, cookie),
      finalize({ pathname: newPathname(), ...ok }, cookie),
      finalize({ pathname: gif, ...ok }, cookie),
      finalize({ pathname: twice, ...ok }, cookie),
      finalize("not json", cookie),
    ]);

    expect(responses.map((r) => r.status)).toEqual([400, 404, 400, 409, 400]);
    const codes = await Promise.all(
      responses.map(async (r) => (await json(r)).error.code),
    );
    expect(codes).toEqual([
      "invalid_upload",
      "not_found",
      "unsupported_type",
      "already_finalized",
      "invalid_upload",
    ]);
  });

  it("hides store errors behind a generic 500", async () => {
    const cookie = await visitorCookie();
    const stat = vi
      .spyOn(fakeStore(), "stat")
      .mockRejectedValueOnce(new Error("https://fake-store.test/originals/x"));
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await finalize(
      { pathname: newPathname(), fileName: "a.jpg", width: 10, height: 10 },
      cookie,
    );

    expect(response.status).toBe(500);
    expect(stderr).toHaveBeenCalledTimes(1);
    const line = String(stderr.mock.calls[0][0]);
    expect(JSON.parse(line)).toMatchObject({ event: "uploads.photo" });
    expect(line).not.toContain("fake-store.test");
    stderr.mockRestore();
    expect(await json(response)).toEqual({
      error: {
        code: "internal_error",
        message:
          "We couldn't save your photo because of a problem on our side. Please try again.",
      },
    });
    stat.mockRestore();
  });
});
