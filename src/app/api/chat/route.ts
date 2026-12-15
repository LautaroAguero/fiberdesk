/**
 * POST /api/chat — the one endpoint the chat page talks to.
 *
 * Pure wiring: loads the network, builds the tools, drives the manual loop
 * (`@/lib/assistant/loop`) inside an SSE stream (`@/lib/assistant/stream`),
 * and projects the map payload (`@/lib/assistant/highlight`) once the loop
 * finishes. Every piece it calls has its own tests; this file does not, by
 * design — see design.md, decision 8.
 */

import { after } from "next/server";

import { EFFORT, MAX_TOKENS, MODEL, PROMPT_CACHING } from "@/lib/assistant/config";
import { runAssistantLoop } from "@/lib/assistant/loop";
import { createAnthropicClient, createModelClient } from "@/lib/assistant/model-client";
import { projectHighlight } from "@/lib/assistant/highlight";
import { parseChatRequest } from "@/lib/assistant/request";
import { createSseStream } from "@/lib/assistant/stream";
import { SYSTEM_PROMPT } from "@/lib/assistant/system-prompt";
import { buildToolDefinitions } from "@/lib/assistant/tool-definitions";
import { describeUpstreamError } from "@/lib/assistant/upstream-error";
import { turnLogLine, withUsageMetering, type ModelCallRecord } from "@/lib/assistant/usage";
import { buildSearchIndex } from "@/lib/corpus/search";
import { loadCorpus } from "@/lib/corpus/load";
import { loadNetwork } from "@/lib/network/load";

export async function POST(request: Request): Promise<Response> {
  // Everything a visitor sends is checked before any model call: its size, the
  // kinds of content it holds, and the selected point. See design.md
  // (add-public-demo), decision 4, and (add-feasibility), decision 5.
  const parsed = parseChatRequest(await request.text());
  if (!parsed.ok) {
    return Response.json({ error: parsed.error, code: parsed.code }, { status: parsed.status });
  }
  const { messages, mapContext } = parsed;

  // A failure here happens before any bytes are sent, so it is a normal HTTP
  // error rather than an SSE event. Only a failure DURING streaming becomes
  // an "error" event — see specs/network-assistant/spec.md, "Failures reach
  // the user rather than being swallowed".
  let network: ReturnType<typeof loadNetwork>;
  let searchIndex: ReturnType<typeof buildSearchIndex>;
  let client: ReturnType<typeof createModelClient>;
  try {
    network = loadNetwork();
    searchIndex = buildSearchIndex(loadCorpus());
    client = createModelClient(createAnthropicClient());
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  }

  const tools = buildToolDefinitions(network);

  // Every model call this turn makes is metered, and the turn's sum is logged
  // once, server-side, after the turn ends — whether it finished, threw or was
  // abandoned. The log carries no conversation text. See design.md
  // (add-eval-harness), decision 3; the user-facing stream is untouched.
  const calls: ModelCallRecord[] = [];
  const meteredClient = withUsageMetering(client, (record) => calls.push(record));
  let toolCalls: Parameters<typeof turnLogLine>[0]["toolCalls"] = [];
  let aborted = false;

  // The line is written from `after`, not from the run's `finally`: when a
  // client leaves, the platform may end the function at once, and only work
  // registered here is waited for. See design.md (add-public-demo), decision 6.
  let settle: () => void = () => {};
  const turnSettled = new Promise<void>((resolve) => (settle = resolve));
  after(async () => {
    await turnSettled;
    console.info(turnLogLine({ requestedModel: MODEL, calls, toolCalls, aborted }));
  });

  const stream = createSseStream(async (emit, signal) => {
    try {
      const result = await runAssistantLoop({
        client: meteredClient,
        model: MODEL,
        maxTokens: MAX_TOKENS,
        system: SYSTEM_PROMPT,
        tools,
        network,
        searchIndex,
        messages,
        effort: EFFORT,
        promptCaching: PROMPT_CACHING,
        mapContext,
        onEvent: emit,
        signal,
      });
      toolCalls = result.toolCalls;

      emit({ type: "done", payload: projectHighlight(result.toolCalls), messages: result.messages });
    } catch (error) {
      // The client left: the rejection is the cancellation itself, not a failure.
      if (signal.aborted) {
        aborted = true;
        return;
      }
      // The original goes to the server log; the visitor gets a sentence.
      console.error(error);
      emit({ type: "error", ...describeUpstreamError(error) });
    } finally {
      settle();
    }
  }, request.signal);

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
