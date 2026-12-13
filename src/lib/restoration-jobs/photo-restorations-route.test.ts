import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/photos/[id]/restorations/route";
import { type Owner, ownerColumns } from "@/lib/db/ownership";
import { photos, restorations, users } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import type { RestorationStatus } from "@/lib/domain/restoration-status";
import {
  ensureVisitorSession,
  USER_COOKIE,
  userSessionCookie,
  VISITOR_COOKIE,
} from "@/lib/session/request-owner";
import { photoRestorationsResponseSchema } from "@/lib/validation/photo-restorations";

const testDb = setupTestDb();

vi.mock("@/lib/db/client", () => ({ getDb: () => testDb() }));

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "route-test-secret-at-least-32-chars!!");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

type Session = { owner: Owner; cookie: string };

async function visitorSession(): Promise<Session> {
  const { owner, cookie } = await ensureVisitorSession(
    new NextRequest("http://localhost/"),
  );
  return { owner, cookie: `${VISITOR_COOKIE}=${cookie.value}` };
}

async function userSession(): Promise<Session> {
  const [user] = await testDb()
    .insert(users)
    .values({
      name: "Ada",
      email: `${randomUUID()}@example.com`,
      passwordHash: "hash",
    })
    .returning();
  const cookie = await userSessionCookie(user.id);
  return {
    owner: { kind: "user", userId: user.id },
    cookie: `${USER_COOKIE}=${cookie.value}`,
  };
}

async function createPhoto(owner: Owner) {
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl: `https://blob.example/originals/${randomUUID()}.jpg`,
      fileName: "grandma.jpg",
      width: 640,
      height: 480,
      ...ownerColumns(owner),
    })
    .returning();
  return photo;
}

async function createRestoration(
  photoId: string,
  status: RestorationStatus,
  createdAt: Date,
  optionsJson: unknown = { restore: true, faces: false, colorize: false },
) {
  const [row] = await testDb()
    .insert(restorations)
    .values({
      photoId,
      status,
      createdAt,
      optionsJson: optionsJson as never,
      resultUrl:
        status === "succeeded"
          ? `https://blob.example/results/${randomUUID()}.png`
          : null,
      error: status === "failed" ? "Provider failed" : null,
    })
    .returning();
  return row;
}

function get(id: string, cookie?: string) {
  return GET(
    new NextRequest(`http://localhost/api/photos/${id}/restorations`, {
      headers: cookie ? { cookie } : {},
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function expectNotFound(response: Response) {
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({
    error: { code: "not_found", message: "Photo not found" },
  });
}

const at = (minute: number) => new Date(Date.UTC(2026, 11, 12, 10, minute));

describe("GET /api/photos/[id]/restorations", () => {
  it.each([
    ["visitor", visitorSession],
    ["user", userSession],
  ] as const)(
    "lists a %s's succeeded results oldest first, without stored URLs",
    async (_kind, session) => {
      const { owner, cookie } = await session();
      const photo = await createPhoto(owner);
      const newer = await createRestoration(photo.id, "succeeded", at(5), {
        restore: true,
        faces: true,
        colorize: false,
        upscale: 2,
      });
      const older = await createRestoration(photo.id, "succeeded", at(1));
      await createRestoration(photo.id, "failed", at(2));
      await createRestoration(photo.id, "queued", at(3));
      await createRestoration(photo.id, "processing", at(4));

      const response = await get(photo.id, cookie);

      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const text = await response.text();
      expect(text).not.toContain("blob.example");
      const body = photoRestorationsResponseSchema.parse(JSON.parse(text));
      expect(body.restorations).toEqual([
        {
          id: older.id,
          options: { restore: true, faces: false, colorize: false },
          createdAt: at(1).toISOString(),
          resultImageUrl: `/api/restorations/${older.id}/image`,
        },
        {
          id: newer.id,
          options: { restore: true, faces: true, colorize: false, upscale: 2 },
          createdAt: at(5).toISOString(),
          resultImageUrl: `/api/restorations/${newer.id}/image`,
        },
      ]);
    },
  );

  it("returns an empty list for a photo with no succeeded results", async () => {
    const { owner, cookie } = await visitorSession();
    const photo = await createPhoto(owner);
    await createRestoration(photo.id, "failed", at(1));

    const response = await get(photo.id, cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ restorations: [] });
  });

  it("lists a result with unreadable stored options as null options", async () => {
    const { owner, cookie } = await visitorSession();
    const photo = await createPhoto(owner);
    await createRestoration(photo.id, "succeeded", at(1), { bogus: 1 });

    const body = await (await get(photo.id, cookie)).json();

    expect(body.restorations).toHaveLength(1);
    expect(body.restorations[0].options).toBeNull();
  });

  it("only lists the requested photo's results", async () => {
    const { owner, cookie } = await visitorSession();
    const photo = await createPhoto(owner);
    const other = await createPhoto(owner);
    const mine = await createRestoration(photo.id, "succeeded", at(1));
    await createRestoration(other.id, "succeeded", at(2));

    const body = await (await get(photo.id, cookie)).json();

    expect(body.restorations.map((r: { id: string }) => r.id)).toEqual([
      mine.id,
    ]);
  });

  it.each([
    ["another visitor's photo", visitorSession, visitorSession],
    ["another user's photo", userSession, userSession],
    ["a visitor's photo, asked by a user", visitorSession, userSession],
    ["a user's photo, asked by a visitor", userSession, visitorSession],
  ] as const)(
    "is the same 404 for %s",
    async (_label, ownerSession, askerSession) => {
      const { owner } = await ownerSession();
      const { cookie } = await askerSession();
      const photo = await createPhoto(owner);
      await createRestoration(photo.id, "succeeded", at(1));

      await expectNotFound(await get(photo.id, cookie));
    },
  );

  it("is the same 404 without a session, for a missing photo, and for a bad id", async () => {
    const { owner, cookie } = await visitorSession();
    const photo = await createPhoto(owner);

    await expectNotFound(await get(photo.id));
    await expectNotFound(await get(randomUUID(), cookie));
    await expectNotFound(await get("not-a-uuid", cookie));
  });

  it("returns a 500 without details when the lookup throws", async () => {
    const { cookie } = await visitorSession();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("SESSION_SECRET", "");

    const response = await get(randomUUID(), cookie);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "internal_error", message: "Something went wrong" },
    });
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining('"event":"photos.restorations"'),
    );
    spy.mockRestore();
  });
});
