/**
 * What the chat panel tells a visitor when POST /api/chat fails.
 *
 * A 429 from the firewall and a 413 from the platform never reach our route,
 * so their bodies are not ours (often an HTML page): the panel maps those two
 * statuses itself. Pure and free of imports with a runtime dependency, because
 * it ships to the browser. See design.md (add-public-demo), decision 8.
 */

/** Shown for a 413, whether it came from our route or from the platform. */
export const TOO_LONG_MESSAGE =
  "This conversation is too long to continue. Reload the page to start a new one.";

const RATE_LIMITED_MESSAGE =
  "You have asked a lot of questions in a short time. Wait a few minutes and try again.";

/** The sentence for a failed response: the status decides first, then our own `error`. */
export function failureMessage(status: number, body: unknown): string {
  if (status === 429) return RATE_LIMITED_MESSAGE;
  if (status === 413) return TOO_LONG_MESSAGE;
  if (typeof body === "object" && body !== null) {
    const error = (body as { error?: unknown }).error;
    if (typeof error === "string" && error.length > 0) return error;
  }
  return `Request failed with status ${status}`;
}
