import { describe, expect, it } from "vitest";
import {
  DOWNLOAD_MESSAGES,
  fileTooLargeMessage,
  UPLOAD_MESSAGES,
} from "./upload-messages";
import { MAX_UPLOAD_BYTES } from "./upload-validation";

describe("UPLOAD_MESSAGES", () => {
  it("gives each cause of a refused file its own message that says to choose another file", () => {
    expect(UPLOAD_MESSAGES.unsupported_type).toBe(
      "This file type isn't supported. Choose a JPEG, PNG, or WebP photo.",
    );
    expect(UPLOAD_MESSAGES.empty_file).toBe(
      "This file is empty. Choose another photo.",
    );
    expect(UPLOAD_MESSAGES.file_too_large).toBe(
      "This photo is over the 10 MB limit. Choose a smaller photo.",
    );
    expect(UPLOAD_MESSAGES.invalid_image).toBe(
      "This file isn't a valid JPEG, PNG, or WebP image, or it's damaged. Choose another photo.",
    );
    const texts = [
      UPLOAD_MESSAGES.unsupported_type,
      UPLOAD_MESSAGES.empty_file,
      UPLOAD_MESSAGES.file_too_large,
      UPLOAD_MESSAGES.invalid_image,
    ];
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("has generic server-side fallbacks that blame neither the network nor an outage", () => {
    for (const text of [
      UPLOAD_MESSAGES.save_failed,
      UPLOAD_MESSAGES.token_failed,
      DOWNLOAD_MESSAGES.failed,
    ]) {
      expect(text).toContain("problem on our side");
      expect(text).toContain("try again");
      expect(text).not.toMatch(/connection|network|offline|unavailable/i);
    }
  });

  it("has a neutral download message that names no cause", () => {
    expect(DOWNLOAD_MESSAGES.unfinished).toBe(
      "The download didn't finish. Please try again.",
    );
    expect(DOWNLOAD_MESSAGES.unfinished).not.toMatch(
      /our side|connection|offline|network|outage/i,
    );
  });

  it("tells the visitor to use Try again where the UI offers it", () => {
    expect(UPLOAD_MESSAGES.not_found).toContain("Select Try again");
    expect(UPLOAD_MESSAGES.already_finalized).toContain("Select Try again");
  });

  it("has a download message for a result that is gone", () => {
    expect(DOWNLOAD_MESSAGES.unavailable).toBe(
      "This restored photo is no longer available. Reload the page, or restore the photo again.",
    );
  });
});

describe("fileTooLargeMessage", () => {
  it("quotes the same limit the upload rules enforce", () => {
    expect(MAX_UPLOAD_BYTES).toBe(10 * 1024 * 1024);
    expect(UPLOAD_MESSAGES.file_too_large).toContain("10 MB");
    expect(fileTooLargeMessage(MAX_UPLOAD_BYTES + 1)).toContain("10 MB limit");
  });

  it("names the file's own size and the limit", () => {
    expect(fileTooLargeMessage(Math.round(12.4 * 1024 * 1024))).toBe(
      "This photo is 12.4 MB, over the 10 MB limit. Choose a smaller photo.",
    );
  });

  it("never rounds a size just over the limit down to the limit", () => {
    expect(fileTooLargeMessage(10 * 1024 * 1024 + 1)).toBe(
      "This photo is 10.1 MB, over the 10 MB limit. Choose a smaller photo.",
    );
  });
});
