/**
 * Validates a chat request before any model call.
 *
 * A size cap alone does not bound cost: a `document` block with a URL is a few
 * hundred bytes and can make the model read hundreds of pages. So the body is
 * measured in bytes and every role and content block is checked against an
 * allowlist, which fails closed. Pure, so every rule has a unit test. See
 * design.md (add-public-demo), decision 4.
 */

import type Anthropic from "@anthropic-ai/sdk";

import { MAX_REQUEST_BYTES } from "@/lib/assistant/config";
import { TOO_LONG_MESSAGE } from "@/lib/assistant/failure-message";
import { type MapContext, parseMapContext } from "@/lib/assistant/map-context";
import type { ErrorCode } from "@/lib/assistant/upstream-error";

export type ParseChatRequestResult =
  | { ok: true; messages: Anthropic.MessageParam[]; mapContext: MapContext }
  | { ok: false; status: 400 | 413; error: string; code?: ErrorCode };

const ROLES = new Set(["user", "assistant"]);
const CONTENT_TYPES = new Set(["text", "thinking", "redacted_thinking", "tool_use", "tool_result"]);
const TOOL_RESULT_CONTENT_TYPES = new Set(["text", "search_result"]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** How a visitor-supplied value appears in an error: only strings, and cut short. */
function echo(value: unknown): string {
  if (typeof value !== "string") return "unknown";
  return value.length > 40 ? `${value.slice(0, 40)}...` : value;
}

const refuse = (error: string): ParseChatRequestResult => ({ ok: false, status: 400, error });

/** Checks a list of blocks against `allowed`; returns an error sentence, or null when all pass. */
function checkBlocks(blocks: unknown[], allowed: Set<string>, where: string): string | null {
  for (const block of blocks) {
    if (!isObject(block) || typeof block.type !== "string" || !allowed.has(block.type)) {
      const type = isObject(block) ? block.type : undefined;
      return `${where} of type \`${echo(type)}\` is not accepted.`;
    }
    if (block.type === "tool_result" && block.content !== undefined) {
      const inner = block.content;
      if (typeof inner === "string") continue;
      if (!Array.isArray(inner)) return "Tool result content of type `unknown` is not accepted.";
      const error = checkBlocks(inner, TOOL_RESULT_CONTENT_TYPES, "Tool result content");
      if (error !== null) return error;
    }
  }
  return null;
}

/**
 * Parses and checks a raw chat request body. Never throws. The messages come
 * back as parsed, unchanged: the history is resent verbatim, signatures and
 * citations included.
 */
export function parseChatRequest(rawBody: string): ParseChatRequestResult {
  if (Buffer.byteLength(rawBody, "utf8") > MAX_REQUEST_BYTES) {
    return { ok: false, status: 413, error: TOO_LONG_MESSAGE, code: "too_long" };
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return refuse("Request body must be JSON.");
  }

  const messages = isObject(body) ? body.messages : undefined;
  if (!Array.isArray(messages) || messages.length === 0) {
    return refuse("Request body must include a non-empty `messages` array.");
  }

  for (const message of messages) {
    if (!isObject(message) || typeof message.role !== "string" || !ROLES.has(message.role)) {
      const role = isObject(message) ? message.role : undefined;
      return refuse(`Message role \`${echo(role)}\` is not accepted.`);
    }
    const { content } = message;
    if (typeof content === "string") continue;
    if (!Array.isArray(content)) return refuse("Message content of type `unknown` is not accepted.");
    const error = checkBlocks(content, CONTENT_TYPES, "Message content");
    if (error !== null) return refuse(error);
  }

  const parsedMapContext = parseMapContext(body);
  if (!parsedMapContext.ok) return refuse(parsedMapContext.error);

  return { ok: true, messages: messages as Anthropic.MessageParam[], mapContext: parsedMapContext.mapContext };
}
