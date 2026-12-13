import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ownerColumns } from "@/lib/db/ownership";
import { photos } from "@/lib/db/schema";
import { setupTestDb } from "@/lib/db/test-db";
import {
  ensureVisitorSession,
  VISITOR_COOKIE,
} from "@/lib/session/request-owner";
import PhotoPage from "./page";

const testDb = setupTestDb();
let cookieValue: string | undefined;

vi.mock("@/lib/db/client", () => ({ getDb: () => testDb() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === VISITOR_COOKIE && cookieValue
        ? { name, value: cookieValue }
        : undefined,
  }),
}));

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "page-test-secret-at-least-32-chars!!!");
  cookieValue = undefined;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function visitorWithPhoto() {
  const { owner, cookie } = await ensureVisitorSession(
    new NextRequest("http://localhost/"),
  );
  const [photo] = await testDb()
    .insert(photos)
    .values({
      originalUrl: `https://store.blob.example/originals/${randomUUID()}.jpg`,
      fileName: "family.jpg",
      width: 10,
      height: 10,
      ...ownerColumns(owner),
    })
    .returning();
  return { cookie: cookie.value, photo };
}

const page = (id: string) => PhotoPage({ params: Promise.resolve({ id }) });

// notFound() throws Next's 404 control-flow error.
const NOT_FOUND = { digest: expect.stringContaining("404") };

describe("/photos/[id]", () => {
  it("shows the owner their original through the image route, in the restore workspace", async () => {
    const { cookie, photo } = await visitorWithPhoto();
    cookieValue = cookie;

    const html = renderToStaticMarkup(await page(photo.id));

    expect(html).toContain(`src="/api/photos/${photo.id}/image"`);
    expect(html).toContain("Restore your photo");
    expect(html).toContain("Adjustments");
    expect(html).toContain('role="toolbar"');
    // The stored size, with the configured provider's output rules.
    expect(html).toContain("10 × 10 px");
    expect(html).not.toContain("blob.example");
    expect(html).not.toContain("family.jpg");
  });

  it("returns the same 404 for another visitor, no session, a missing id, and a malformed id", async () => {
    const mine = await visitorWithPhoto();
    const other = await visitorWithPhoto();

    cookieValue = other.cookie;
    await expect(page(mine.photo.id)).rejects.toMatchObject(NOT_FOUND);
    cookieValue = undefined;
    await expect(page(mine.photo.id)).rejects.toMatchObject(NOT_FOUND);
    cookieValue = mine.cookie;
    await expect(page(randomUUID())).rejects.toMatchObject(NOT_FOUND);
    await expect(page("not-a-uuid")).rejects.toMatchObject(NOT_FOUND);
  });
});
