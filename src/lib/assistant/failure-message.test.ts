import { describe, expect, test } from "vitest";

import { failureMessage, TOO_LONG_MESSAGE } from "@/lib/assistant/failure-message";

describe("2.2 the sentence for a failed chat request", () => {
  test("a 429 with the firewall's HTML page reads as a rate limit", () => {
    const message = failureMessage(429, "<html><body>Too Many Requests</body></html>");
    expect(message).toBe("You have asked a lot of questions in a short time. Wait a few minutes and try again.");
  });

  test("a 429 with no readable body reads the same", () => {
    expect(failureMessage(429, null)).toBe(failureMessage(429, "<html></html>"));
  });

  test("a 413 with our JSON body and without one reads as too long", () => {
    expect(failureMessage(413, { error: "something else" })).toBe(TOO_LONG_MESSAGE);
    expect(failureMessage(413, null)).toBe(TOO_LONG_MESSAGE);
    expect(TOO_LONG_MESSAGE).toBe(
      "This conversation is too long to continue. Reload the page to start a new one.",
    );
  });

  test("a 400 shows our own error", () => {
    expect(failureMessage(400, { error: "Request body must be JSON." })).toBe("Request body must be JSON.");
  });

  test("a 500 with no body names the status", () => {
    expect(failureMessage(500, null)).toBe("Request failed with status 500");
  });

  test("an error that is not a non-empty string falls back to the status", () => {
    expect(failureMessage(502, { error: 42 })).toBe("Request failed with status 502");
    expect(failureMessage(502, { error: "" })).toBe("Request failed with status 502");
    expect(failureMessage(502, { error: { nested: true } })).toBe("Request failed with status 502");
    expect(failureMessage(502, "plain text")).toBe("Request failed with status 502");
  });
});
