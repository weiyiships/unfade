import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RestorationStatus } from "@/lib/domain/restoration-status";
import { type Owner, ownerColumns } from "@/lib/db/ownership";
import { photos, restorations, users } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import { ensureVisitorSession, USER_COOKIE } from "@/lib/session/request-owner";
import { issueUserToken } from "@/lib/session/user-token";
import RestorationPage, { metadata } from "./page";

const SECRET = "restoration-page-secret-at-least-32-chars";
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

/** A new user, with their login cookie ready to use. */
async function newUser(): Promise<{ owner: Owner; cookie: string }> {
  const [user] = await testDb()
    .insert(users)
    .values({
      name: "Ada",
      email: `${randomUUID()}@example.com`,
      passwordHash: "hash",
    })
    .returning();
  const cookie = await issueUserToken(
    user.id,
    new TextEncoder().encode(SECRET),
  );
  return { owner: { kind: "user", userId: user.id }, cookie };
}

async function createRestoration(
  owner: Owner,
  status: RestorationStatus = "succeeded",
) {
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl: `https://store.blob.example/originals/${randomUUID()}.jpg`,
      fileName: "uncle.jpg",
      width: 800,
      height: 600,
      ...ownerColumns(owner),
    })
    .returning();
  const [restoration] = await testDb()
    .insert(restorations)
    .values({
      photoId: photo.id,
      optionsJson: { restore: true, faces: false, colorize: true },
      status,
      resultUrl:
        status === "succeeded"
          ? `https://store.blob.example/results/${randomUUID()}.png`
          : null,
      createdAt: new Date("2026-11-20T12:00:00Z"),
    })
    .returning();
  return { photo, restoration };
}

const page = (id: string) =>
  RestorationPage({ params: Promise.resolve({ id }) });

// notFound() and redirect() throw Next's control-flow errors.
const NOT_FOUND = { digest: expect.stringContaining("404") };
const redirectTo = (path: string) => ({
  digest: expect.stringContaining(`;${path};`),
});

describe("/restorations/[id]", () => {
  it("shows the stored result compared with the original, with its options and date", async () => {
    const user = await newUser();
    cookieJar[USER_COOKIE] = user.cookie;
    const { photo, restoration } = await createRestoration(user.owner);

    const html = renderToStaticMarkup(await page(restoration.id));

    expect(html).toContain(`src="/api/photos/${photo.id}/image"`);
    expect(html).toContain(`src="/api/restorations/${restoration.id}/image"`);
    expect(html).toContain("Compare before and after");
    expect(html).toContain("General restoration · Colorization");
    expect(html).toContain("Nov 20, 2026");
    expect(html).toContain(`href="/photos/${photo.id}"`);
    expect(html).toContain(`href="/my-photos"`);
  });

  it("uses the workspace shell, read-only: toolbar, canvas, and a Details panel with sizes and downloads", async () => {
    const user = await newUser();
    cookieJar[USER_COOKIE] = user.cookie;
    const { restoration } = await createRestoration(user.owner);

    const html = renderToStaticMarkup(await page(restoration.id));

    expect(html).toContain('data-slot="workspace-shell"');
    expect(html).toContain('role="toolbar"');
    expect(html).toContain("<main");
    expect(html).toContain("<aside");
    expect(html).toContain("Details");
    expect(html).toContain("800 × 600 px");
    expect(html).toContain(
      `href="/api/restorations/${restoration.id}/download?format=png"`,
    );
    // Nothing to run here: no options and no restore button.
    expect(html).not.toContain("Adjustments");
    expect(html).not.toContain(">Restore photo<");
  });

  it("lets an account user delete it, going back to My photos", async () => {
    const user = await newUser();
    cookieJar[USER_COOKIE] = user.cookie;
    const { restoration } = await createRestoration(user.owner);

    const html = renderToStaticMarkup(await page(restoration.id));

    expect(html).toContain(
      'aria-label="Delete restored photo from Nov 20, 2026"',
    );
  });

  it("only reads: opening it leaves the restoration rows unchanged", async () => {
    const user = await newUser();
    cookieJar[USER_COOKIE] = user.cookie;
    const { restoration } = await createRestoration(user.owner);
    const before = await testDb().select().from(restorations);

    renderToStaticMarkup(await page(restoration.id));

    expect(await testDb().select().from(restorations)).toEqual(before);
  });

  it("never puts stored URLs or file names in the page", async () => {
    const user = await newUser();
    cookieJar[USER_COOKIE] = user.cookie;
    const { restoration } = await createRestoration(user.owner);

    const html = renderToStaticMarkup(await page(restoration.id));

    expect(html).not.toContain("blob.example");
    expect(html).not.toContain("uncle.jpg");
  });

  it("returns the same 404 for another user's restoration, no session, a missing id, and a malformed id", async () => {
    const mine = await newUser();
    const other = await newUser();
    const { restoration } = await createRestoration(mine.owner);

    cookieJar[USER_COOKIE] = other.cookie;
    await expect(page(restoration.id)).rejects.toMatchObject(NOT_FOUND);
    cookieJar = {};
    await expect(page(restoration.id)).rejects.toMatchObject(NOT_FOUND);
    cookieJar[USER_COOKIE] = mine.cookie;
    await expect(page(randomUUID())).rejects.toMatchObject(NOT_FOUND);
    await expect(page("not-a-uuid")).rejects.toMatchObject(NOT_FOUND);
  });

  it("sends a restoration that hasn't succeeded to its photo page instead of comparing", async () => {
    const user = await newUser();
    cookieJar[USER_COOKIE] = user.cookie;

    for (const status of ["queued", "processing", "failed"] as const) {
      const { photo, restoration } = await createRestoration(
        user.owner,
        status,
      );
      await expect(page(restoration.id)).rejects.toMatchObject(
        redirectTo(`/photos/${photo.id}`),
      );
    }
  });

  it("says when the stored options can't be read, and still compares", async () => {
    const user = await newUser();
    cookieJar[USER_COOKIE] = user.cookie;
    const { restoration } = await createRestoration(user.owner);
    await testDb()
      .update(restorations)
      .set({ optionsJson: { sharpen: true } as never })
      .where(eq(restorations.id, restoration.id));

    const html = renderToStaticMarkup(await page(restoration.id));

    expect(html).toContain("Options unavailable");
    expect(html).toContain(`/api/restorations/${restoration.id}/image`);
  });

  it("lets a visitor open their own restoration", async () => {
    const visitor = await ensureVisitorSession(
      new NextRequest("http://localhost/"),
    );
    cookieJar[visitor.cookie.name] = visitor.cookie.value;
    const { restoration } = await createRestoration(visitor.owner);

    const html = renderToStaticMarkup(await page(restoration.id));

    expect(html).toContain(`/api/restorations/${restoration.id}/image`);
    // Visitors have no history to go back to or delete from.
    expect(html).not.toContain('href="/my-photos"');
    expect(html).not.toContain("Delete restored photo");
  });

  it("is kept out of search results", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
