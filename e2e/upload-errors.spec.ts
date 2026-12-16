import {
  appAlert,
  expect,
  expectNoAxeViolations,
  recordRequests,
  test,
} from "./support";

// Criterion 3 of #20, the invalid-file path: each file is refused in the
// browser with a clear error (FR-1), and nothing is uploaded.

const ELEVEN_MB = 11 * 1024 * 1024;

const cases = [
  {
    what: "a GIF",
    file: {
      name: "party.gif",
      mimeType: "image/gif",
      buffer: Buffer.from("GIF89a\x01\x00\x01\x00"),
    },
    message:
      "This file type isn't supported. Choose a JPEG, PNG, or WebP photo.",
  },
  {
    what: "a photo over 10 MB",
    file: {
      name: "huge.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.alloc(ELEVEN_MB),
    },
    message:
      "This photo is 11.0 MB, over the 10 MB limit. Choose a smaller photo.",
  },
  {
    what: "a file named .jpg that isn't an image",
    file: {
      name: "notes.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("not really a photo"),
    },
    message:
      "This file isn't a valid JPEG, PNG, or WebP image, or it's damaged. Choose another photo.",
  },
];

for (const { what, file, message } of cases) {
  test(`refuses ${what} before uploading anything`, async ({ page }) => {
    await page.goto("/");
    const sent = recordRequests(page);

    await page.getByLabel("Choose a photo").setInputFiles(file);

    await expect(appAlert(page)).toHaveText(message);
    expect(page.url()).not.toContain("/photos/");
    expect(
      sent.filter((r) => /\/api\/(uploads|photos)|\/api\/test\/blob/.test(r)),
    ).toEqual([]);
    await expectNoAxeViolations(page);
  });
}
