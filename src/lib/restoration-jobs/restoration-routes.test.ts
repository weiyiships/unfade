import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/restorations/route";
import { GET } from "@/app/api/restorations/[id]/route";
import { GET as getResultImage } from "@/app/api/restorations/[id]/image/route";
import { ownerColumns } from "@/lib/db/ownership";
import { photos, restorations } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import { NO_OPTIONS_MESSAGE } from "@/lib/validation/restoration-options";
import { restorationLimitMessage } from "@/lib/domain/rate-limits";
import {
  ensureVisitorSession,
  VISITOR_COOKIE,
} from "@/lib/session/request-owner";
import type { FakeImageStore } from "@/lib/storage/fake-image-store";
import { selectImageStore } from "@/lib/storage/select-image-store";

const testDb = setupTestDb();

vi.mock("@/lib/db/client", () => ({ getDb: () => testDb() }));

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "route-test-secret-at-least-32-chars!!");
  vi.stubEnv("IMAGE_STORE", "fake");
  vi.stubEnv("RESTORATION_PROVIDER", "fake");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const fakeStore = () =>
  selectImageStore({ IMAGE_STORE: "fake" }) as FakeImageStore;

// Hosts that must never reach the client: our store, the seeded originals,
// and the fake provider's output.
const PRIVATE_HOSTS = ["fake-store.test", "blob.example", "fake.provider.test"];

async function visitorWithPhoto() {
  const { owner, cookie } = await ensureVisitorSession(
    new NextRequest("http://localhost/"),
  );
  const originalUrl = `https://store.blob.example/originals/${randomUUID()}.jpg`;
  fakeStore().seed(originalUrl, new Uint8Array([0xff, 0xd8]), "image/jpeg");
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl,
      fileName: "family.jpg",
      width: 10,
      height: 10,
      ...ownerColumns(owner),
    })
    .returning();
  return { cookie: cookie.value, photo };
}

function cookieHeader(cookie?: string): Record<string, string> {
  return cookie ? { cookie: `${VISITOR_COOKIE}=${cookie}` } : {};
}

function post(
  body: unknown,
  cookie?: string,
  extraHeaders: Record<string, string> = {},
) {
  return POST(
    new NextRequest("http://localhost/api/restorations", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...cookieHeader(cookie),
        ...extraHeaders,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

function get(id: string, cookie?: string) {
  return GET(
    new NextRequest(`http://localhost/api/restorations/${id}`, {
      headers: cookieHeader(cookie),
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function json(response: Response) {
  const text = await response.text();
  for (const host of PRIVATE_HOSTS) expect(text).not.toContain(host);
  return JSON.parse(text);
}

describe("POST /api/restorations and GET /api/restorations/[id]", () => {
  it("restores a photo from start to finish without exposing private URLs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { cookie, photo } = await visitorWithPhoto();

    const created = await post(
      { photoId: photo.id, options: { faces: true } },
      cookie,
    );
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    const { restoration } = await json(created);
    expect(restoration).toEqual({
      id: expect.any(String),
      status: "processing",
      error: null,
      resultImageUrl: null,
      steps: null,
    });

    const early = await get(restoration.id, cookie);
    expect(early.status).toBe(200);
    expect(early.headers.get("cache-control")).toBe("no-store");
    expect((await json(early)).restoration.status).toBe("processing");

    vi.advanceTimersByTime(5_000);
    const done = await json(await get(restoration.id, cookie));
    expect(done.restoration).toEqual({
      id: restoration.id,
      status: "succeeded",
      error: null,
      resultImageUrl: `/api/restorations/${restoration.id}/image`,
      // The fake provider has no per-step status (#73).
      steps: null,
    });

    const image = await getResultImage(
      new NextRequest(`http://localhost${done.restoration.resultImageUrl}`, {
        headers: cookieHeader(cookie),
      }),
      { params: Promise.resolve({ id: restoration.id }) },
    );
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
  });

  // The whole path: request body → restorationOptionsSchema → stored options
  // → orderOptions → provider → stored result. The fake's output is the
  // photo's size times the factor, so a dropped or changed factor shows up in
  // the result's pixel size (#70).
  it.each([
    [undefined, 10, 10],
    [2, 20, 20],
    [4, 40, 40],
  ] as const)(
    "carries upscale %s from the request to the result's pixel size",
    async (upscale, width, height) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const { cookie, photo } = await visitorWithPhoto();

      const { restoration } = await json(
        await post({ photoId: photo.id, options: { upscale } }, cookie),
      );
      vi.advanceTimersByTime(5_000);
      const done = await json(await get(restoration.id, cookie));
      expect(done.restoration.status).toBe("succeeded");

      const image = await getResultImage(
        new NextRequest(`http://localhost${done.restoration.resultImageUrl}`, {
          headers: cookieHeader(cookie),
        }),
        { params: Promise.resolve({ id: restoration.id }) },
      );
      const bytes = Buffer.from(await image.arrayBuffer());
      expect(await sharp(bytes).metadata()).toMatchObject({ width, height });
    },
  );

  it("saves the chosen options with general restoration on by default", async () => {
    const { cookie, photo } = await visitorWithPhoto();

    const { restoration } = await json(
      await post({ photoId: photo.id, options: { colorize: true } }, cookie),
    );

    const [row] = await testDb()
      .select()
      .from(restorations)
      .where(eq(restorations.id, restoration.id));
    expect(row.optionsJson).toEqual({
      restore: true,
      faces: false,
      colorize: true,
    });
    expect(row.provider).toBe("fake");
  });

  describe("POST validation", () => {
    it("returns 400 with the picker's message when no option is chosen", async () => {
      const { cookie, photo } = await visitorWithPhoto();

      const response = await post(
        {
          photoId: photo.id,
          options: { restore: false, faces: false, colorize: false },
        },
        cookie,
      );

      expect(response.status).toBe(400);
      expect(await json(response)).toEqual({
        error: { code: "invalid_request", message: NO_OPTIONS_MESSAGE },
      });
    });

    it.each([
      ["malformed JSON", "{"],
      ["a non-UUID photo id", { photoId: "photo-1", options: {} }],
      [
        "an unknown option",
        { photoId: randomUUID(), options: { sharpen: true } },
      ],
      ["an extra field", { photoId: randomUUID(), options: {}, userId: "x" }],
    ])("returns 400 for %s", async (_, body) => {
      const { cookie } = await visitorWithPhoto();
      const response = await post(body, cookie);
      expect(response.status).toBe(400);
      expect((await json(response)).error.code).toBe("invalid_request");
    });
  });

  describe("ownership", () => {
    it("returns the same 404 for no session, another visitor's photo, and a missing photo", async () => {
      const mine = await visitorWithPhoto();
      const other = await visitorWithPhoto();

      const responses = [
        await post({ photoId: mine.photo.id, options: {} }),
        await post({ photoId: mine.photo.id, options: {} }, other.cookie),
        await post({ photoId: randomUUID(), options: {} }, mine.cookie),
      ];

      for (const response of responses) {
        expect(response.status).toBe(404);
        expect(await json(response)).toEqual({
          error: { code: "not_found", message: "Photo not found" },
        });
      }
      expect(
        await testDb()
          .select()
          .from(restorations)
          .where(eq(restorations.photoId, mine.photo.id)),
      ).toEqual([]);
    });

    it("returns the same 404 for another visitor's, missing, and malformed restoration ids", async () => {
      const mine = await visitorWithPhoto();
      const other = await visitorWithPhoto();
      const { restoration } = await json(
        await post({ photoId: mine.photo.id, options: {} }, mine.cookie),
      );

      const responses = [
        await get(restoration.id, other.cookie),
        await get(restoration.id),
        await get(randomUUID(), mine.cookie),
        await get("not-a-uuid", mine.cookie),
      ];

      for (const response of responses) {
        expect(response.status).toBe(404);
        expect(await json(response)).toEqual({
          error: { code: "not_found", message: "Restoration not found" },
        });
      }
    });
  });

  it("returns a generic 500 without creating a row when the provider isn't configured", async () => {
    const { cookie, photo } = await visitorWithPhoto();
    vi.stubEnv("RESTORATION_PROVIDER", "replicate");
    vi.stubEnv("REPLICATE_API_TOKEN", "");

    const response = await post({ photoId: photo.id, options: {} }, cookie);

    expect(response.status).toBe(500);
    expect(await json(response)).toEqual({
      error: { code: "internal_error", message: "Something went wrong" },
    });
    expect(
      await testDb()
        .select()
        .from(restorations)
        .where(eq(restorations.photoId, photo.id)),
    ).toEqual([]);
  });

  describe("logging 500s (#45)", () => {
    function captureStderr() {
      return vi.spyOn(console, "error").mockImplementation(() => {});
    }

    it("logs a failed start once as restorations.start", async () => {
      const { cookie, photo } = await visitorWithPhoto();
      vi.stubEnv("RESTORATION_PROVIDER", "replicate");
      vi.stubEnv("REPLICATE_API_TOKEN", "");
      const stderr = captureStderr();

      await post({ photoId: photo.id, options: {} }, cookie);

      expect(stderr).toHaveBeenCalledTimes(1);
      const line = String(stderr.mock.calls[0][0]);
      expect(JSON.parse(line)).toMatchObject({
        level: "error",
        event: "restorations.start",
      });
      for (const host of PRIVATE_HOSTS) expect(line).not.toContain(host);
      expect(line).not.toContain("family.jpg");
      stderr.mockRestore();
    });

    it("answers a failed poll with a generic 500 and logs it once as restorations.poll", async () => {
      const { cookie, photo } = await visitorWithPhoto();
      const started = await json(
        await post({ photoId: photo.id, options: {} }, cookie),
      );
      vi.stubEnv("IMAGE_STORE", "");
      const stderr = captureStderr();

      const response = await get(started.restoration.id, cookie);

      expect(response.status).toBe(500);
      expect(await json(response)).toEqual({
        error: { code: "internal_error", message: "Something went wrong" },
      });
      expect(stderr).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(stderr.mock.calls[0][0]))).toMatchObject({
        level: "error",
        event: "restorations.poll",
      });
      stderr.mockRestore();
    });
  });

  describe("rate limit (#19, FR-2)", () => {
    let ipCounter = 0;
    const newIp = () => ({
      "x-vercel-forwarded-for": `203.0.113.${++ipCounter}`,
    });

    it("allows 10 restorations an hour, then answers 429 without creating a row", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-07T12:00:00.000Z"));
      const ip = newIp();
      const { cookie, photo } = await visitorWithPhoto();
      for (let i = 0; i < 10; i++) {
        vi.setSystemTime(new Date(Date.UTC(2026, 11, 7, 12, i * 3)));
        const ok = await post({ photoId: photo.id, options: {} }, cookie, ip);
        expect(ok.status).toBe(201);
      }

      vi.setSystemTime(new Date("2026-12-07T12:40:00.000Z"));
      const limited = await post(
        { photoId: photo.id, options: {} },
        cookie,
        ip,
      );

      expect(limited.status).toBe(429);
      expect(limited.headers.get("retry-after")).toBe(String(20 * 60));
      expect(limited.headers.get("cache-control")).toBe("no-store");
      expect(await json(limited)).toEqual({
        error: {
          code: "rate_limited",
          message: restorationLimitMessage(20 * 60),
        },
      });
      expect(
        await testDb()
          .select()
          .from(restorations)
          .where(eq(restorations.photoId, photo.id)),
      ).toHaveLength(10);
    });

    it("doesn't count invalid requests or other people's photos", async () => {
      const ip = newIp();
      const mine = await visitorWithPhoto();
      const other = await visitorWithPhoto();
      for (let i = 0; i < 5; i++) {
        await post(
          { photoId: mine.photo.id, options: { sharpen: true } },
          mine.cookie,
          ip,
        );
        await post({ photoId: other.photo.id, options: {} }, mine.cookie, ip);
      }

      for (let i = 0; i < 10; i++) {
        const ok = await post(
          { photoId: mine.photo.id, options: {} },
          mine.cookie,
          ip,
        );
        expect(ok.status).toBe(201);
      }
    });

    it("shares the limit between visitors on one IP, so a new cookie doesn't reset it", async () => {
      const ip = newIp();
      const first = await visitorWithPhoto();
      const second = await visitorWithPhoto();
      for (let i = 0; i < 10; i++) {
        await post({ photoId: first.photo.id, options: {} }, first.cookie, ip);
      }

      const limited = await post(
        { photoId: second.photo.id, options: {} },
        second.cookie,
        ip,
      );
      expect(limited.status).toBe(429);

      const elsewhere = await post(
        { photoId: second.photo.id, options: {} },
        second.cookie,
        newIp(),
      );
      expect(elsewhere.status).toBe(201);
    });

    it("ignores a spoofed x-forwarded-for", async () => {
      const ip = newIp();
      const { cookie, photo } = await visitorWithPhoto();
      for (let i = 0; i < 10; i++) {
        await post({ photoId: photo.id, options: {} }, cookie, ip);
      }

      const spoofed = await post({ photoId: photo.id, options: {} }, cookie, {
        ...ip,
        "x-forwarded-for": "198.51.100.77",
      });
      expect(spoofed.status).toBe(429);
    });
  });
});
