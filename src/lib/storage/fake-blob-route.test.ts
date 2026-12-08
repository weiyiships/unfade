import { afterEach, describe, expect, it, vi } from "vitest";
import { PUT } from "@/app/api/test/blob/route";

afterEach(() => {
  vi.unstubAllEnvs();
});

const request = () =>
  new Request("http://localhost/api/test/blob/?pathname=originals/x.jpg", {
    method: "PUT",
    body: "x",
  });

describe("PUT /api/test/blob", () => {
  it.each([
    ["the real Blob store", { IMAGE_STORE: "blob", NODE_ENV: "development" }],
    ["a production build", { IMAGE_STORE: "fake", NODE_ENV: "production" }],
    [
      "a Vercel deployment",
      { IMAGE_STORE: "fake", NODE_ENV: "development", VERCEL: "1" },
    ],
  ])("is a plain 404 with %s", async (_, env) => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);

    const response = await PUT(request());

    expect(response.status).toBe(404);
  });

  it("refuses without a token in fake mode", async () => {
    vi.stubEnv("IMAGE_STORE", "fake");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv(
      "BLOB_READ_WRITE_TOKEN",
      "vercel_blob_rw_e2estore_e2e-only-not-a-real-token",
    );

    const response = await PUT(request());

    expect(response.status).toBe(403);
  });
});
