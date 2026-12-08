import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Owner, ownerColumns } from "@/lib/db/ownership";
import { photos, restorations, users } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import {
  ensureVisitorSession,
  USER_COOKIE,
  VISITOR_COOKIE,
} from "@/lib/session/request-owner";
import { issueUserToken } from "@/lib/session/user-token";
import MyPhotosPage, { metadata } from "./page";

const SECRET = "my-photos-test-secret-at-least-32-chars!";
const testDb = setupTestDb();
let cookieJar: Record<string, string> = {};

vi.mock("@/lib/db/client", () => ({ getDb: () => testDb() }));
// The delete button is a client component; static rendering has no app router.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      cookieJar[name] ? { name, value: cookieJar[name] } : undefined,
  }),
}));

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", SECRET);
  cookieJar = {};
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function logIn(): Promise<string> {
  const [user] = await testDb()
    .insert(users)
    .values({
      name: "Ada",
      email: `${randomUUID()}@example.com`,
      passwordHash: "hash",
    })
    .returning();
  cookieJar[USER_COOKIE] = await issueUserToken(
    user.id,
    new TextEncoder().encode(SECRET),
  );
  return user.id;
}

async function restoredPhoto(
  owner: Owner,
  createdAt: Date,
  optionsJson: unknown = { restore: true, faces: false, colorize: false },
) {
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl: `https://store.blob.example/originals/${randomUUID()}.jpg`,
      fileName: "wedding.jpg",
      width: 800,
      height: 600,
      ...ownerColumns(owner),
    })
    .returning();
  const [restoration] = await testDb()
    .insert(restorations)
    .values({
      photoId: photo.id,
      // Stored JSON as-is, so a test can store invalid options.
      optionsJson: optionsJson as never,
      status: "succeeded",
      resultUrl: `https://store.blob.example/results/${randomUUID()}.png`,
      createdAt,
    })
    .returning();
  return restoration;
}

const REDIRECT_TO_LOGIN = {
  digest: expect.stringMatching(/^NEXT_REDIRECT;[^;]*;\/login;/),
};

describe("/my-photos", () => {
  it("lists the user's restorations newest first, each linking to its comparison", async () => {
    const userId = await logIn();
    const owner: Owner = { kind: "user", userId };
    const older = await restoredPhoto(owner, new Date("2026-10-01T12:00:00Z"));
    const newer = await restoredPhoto(owner, new Date("2026-11-20T12:00:00Z"), {
      restore: true,
      faces: true,
      colorize: false,
      upscale: 2,
    });

    const html = renderToStaticMarkup(await MyPhotosPage());

    expect(html).toContain("My photos");
    expect(html.indexOf(`/restorations/${newer.id}"`)).toBeGreaterThan(-1);
    expect(html.indexOf(`/restorations/${newer.id}"`)).toBeLessThan(
      html.indexOf(`/restorations/${older.id}"`),
    );
  });

  it("shows a lazy thumbnail through the image route, the options, and the date", async () => {
    const userId = await logIn();
    const restoration = await restoredPhoto(
      { kind: "user", userId },
      new Date("2026-11-20T12:00:00Z"),
      { restore: true, faces: true, colorize: false, upscale: 2 },
    );

    const html = renderToStaticMarkup(await MyPhotosPage());

    expect(html).toContain(`src="/api/restorations/${restoration.id}/image"`);
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('alt=""');
    expect(html).toContain('width="800"');
    expect(html).toContain('height="600"');
    expect(html).toContain("General restoration");
    expect(html).toContain("Face enhancement");
    expect(html).toContain("Upscaling 2×");
    expect(html).toContain('dateTime="2026-11-20T12:00:00.000Z"');
    expect(html).toContain("Nov 20, 2026");
  });

  it("shows only the logged-in user's restorations, never another user's or a visitor's", async () => {
    const otherUserId = await logIn();
    const theirs = await restoredPhoto(
      { kind: "user", userId: otherUserId },
      new Date(),
    );
    const visitor = await ensureVisitorSession(
      new NextRequest("http://localhost/"),
    );
    const visitors = await restoredPhoto(visitor.owner, new Date());

    const userId = await logIn();
    // Also carry a visitor cookie: the user wins, and visitor rows stay out.
    cookieJar[VISITOR_COOKIE] = visitor.cookie.value;
    const mine = await restoredPhoto({ kind: "user", userId }, new Date());

    const html = renderToStaticMarkup(await MyPhotosPage());

    expect(html).toContain(mine.id);
    expect(html).not.toContain(theirs.id);
    expect(html).not.toContain(visitors.id);
  });

  it("gives each entry a delete button beside its link, not inside it", async () => {
    const userId = await logIn();
    await restoredPhoto(
      { kind: "user", userId },
      new Date("2026-11-20T12:00:00Z"),
    );

    const html = renderToStaticMarkup(await MyPhotosPage());

    const button = html.indexOf(
      'aria-label="Delete restored photo from Nov 20, 2026"',
    );
    expect(button).toBeGreaterThan(-1);
    // A button inside a link isn't valid HTML: the link closes first.
    expect(html.indexOf("</a>")).toBeLessThan(button);
  });

  it("has a focusable heading and a status region for after a delete", async () => {
    const userId = await logIn();
    await restoredPhoto({ kind: "user", userId }, new Date());

    const html = renderToStaticMarkup(await MyPhotosPage());

    expect(html).toMatch(/<h1[^>]*id="my-photos-heading"[^>]*tabindex="-1"/i);
    expect(html).toContain('role="status"');
  });

  it("shows an empty state that links to the uploader", async () => {
    await logIn();

    const html = renderToStaticMarkup(await MyPhotosPage());

    expect(html).toContain("No restored photos yet");
    expect(html).toContain('href="/"');
  });

  it("says when a restoration's stored options can't be read", async () => {
    const userId = await logIn();
    await restoredPhoto({ kind: "user", userId }, new Date(), {
      sharpen: true,
    });

    const html = renderToStaticMarkup(await MyPhotosPage());

    expect(html).toContain("Options unavailable");
  });

  it("never puts stored URLs or file names in the page", async () => {
    const userId = await logIn();
    await restoredPhoto({ kind: "user", userId }, new Date());

    const html = renderToStaticMarkup(await MyPhotosPage());

    expect(html).not.toContain("blob.example");
    expect(html).not.toContain("wedding.jpg");
  });

  it("sends visitors and people with no session to log in", async () => {
    await expect(MyPhotosPage()).rejects.toMatchObject(REDIRECT_TO_LOGIN);

    const visitor = await ensureVisitorSession(
      new NextRequest("http://localhost/"),
    );
    await restoredPhoto(visitor.owner, new Date());
    cookieJar[VISITOR_COOKIE] = visitor.cookie.value;
    await expect(MyPhotosPage()).rejects.toMatchObject(REDIRECT_TO_LOGIN);
  });

  it("is titled and kept out of search results", () => {
    expect(metadata.title).toBe("My photos · Unfade");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
