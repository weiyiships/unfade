import { describe, expect, it } from "vitest";
import { USER_MESSAGE_NEXT_STEPS, USER_MESSAGES } from "./user-messages";

describe("USER_MESSAGES", () => {
  it("gives every message, including the legacy one stored in old rows, a next step", () => {
    for (const message of Object.values(USER_MESSAGES)) {
      expect(USER_MESSAGE_NEXT_STEPS[message]).toBeTruthy();
    }
  });

  it("keeps the legacy startFailed text, and its next step claims no outage", () => {
    expect(USER_MESSAGES.startFailed).toBe(
      "We couldn't start the restoration. Please try again.",
    );
    expect(USER_MESSAGE_NEXT_STEPS[USER_MESSAGES.startFailed]).not.toMatch(
      /isn't responding|busy|unavailable|outage/i,
    );
  });

  it("claims an outage only for the unavailable message", () => {
    expect(USER_MESSAGES.startUnavailable).toMatch(/busy or unavailable/);
    expect(USER_MESSAGES.startRefused).not.toMatch(/busy|unavailable/);
    expect(USER_MESSAGES.startUnknown).toMatch(/on our side/);
  });

  it("stays user-safe", () => {
    const text = [
      ...Object.values(USER_MESSAGES),
      ...Object.values(USER_MESSAGE_NEXT_STEPS),
    ].join(" ");
    expect(text).not.toMatch(/replicate|gemini|hugging|http|cloudflare/i);
  });
});
