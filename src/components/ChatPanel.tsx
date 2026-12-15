"use client";

/**
 * The chat: an input, a transcript, text arriving token by token. Moved out
 * of `src/app/page.tsx` unchanged in behaviour — see design.md, decision 4 —
 * so the map (Phase 3) and the chat can sit side by side on one page instead
 * of the chat owning the whole page.
 *
 * Conversation state lives here, in the tab, and nowhere else — there is no
 * server-side session. Each POST /api/chat response ends with a "done"
 * event carrying the exact updated message array the server sent to the
 * model; that array becomes this component's new source of truth and is
 * resent verbatim on the next question, tool_use/tool_result blocks intact.
 * See events.ts for why the array travels this way instead of being
 * reconstructed from the streamed text/tool events.
 *
 * `onTurnDone` hands the turn's `HighlightPayload` to the parent — this
 * component does not know the map exists, and performs no highlight logic
 * of its own. See design.md, decision 6, for how the parent uses it.
 */

import { useRef, useState } from "react";
import type Anthropic from "@anthropic-ai/sdk";

import type { AssistantEvent, HighlightPayload } from "@/lib/assistant/events";
import { failureMessage } from "@/lib/assistant/failure-message";
import type { MapContext, SelectedPoint } from "@/lib/assistant/map-context";
import { createFrameSplitter, decodeSseEvent } from "@/lib/assistant/stream";

/** One line of the visible transcript. Derived from `history`, never the other way round. */
interface DisplayTurn {
  role: "user" | "assistant";
  text: string;
}

/** One line of "what the assistant is doing", shown while a tool call is in flight. */
interface ActivityLine {
  toolUseId: string;
  name: string;
  status: "running" | "done" | "error";
}

function toolActivityLabel(name: string): string {
  if (name === "summarize_optical_budgets") return "Surveying every NAP";
  if (name === "detail_optical_budget") return "Pulling the detailed breakdown";
  if (name === "list_connection_candidates") return "Evaluating the selected point";
  return name;
}

export interface ChatPanelProps {
  /** Called with the terminal payload of every turn, including empty ones. */
  onTurnDone: (payload: HighlightPayload) => void;
  /**
   * The point selected on the map when a question is sent, or `null`. It travels as
   * `map_context` with every request and never enters the conversation, so the
   * model reads it only through a tool result (add-feasibility, decision 5).
   */
  selectedPoint: SelectedPoint | null;
}

export default function ChatPanel({ onTurnDone, selectedPoint }: ChatPanelProps) {
  const [history, setHistory] = useState<Anthropic.MessageParam[]>([]);
  const [transcript, setTranscript] = useState<DisplayTurn[]>([]);
  const [activity, setActivity] = useState<ActivityLine[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const streamingTextRef = useRef("");

  async function sendMessage(question: string) {
    setError(null);
    setActivity([]);
    setIsStreaming(true);
    streamingTextRef.current = "";

    const nextHistory: Anthropic.MessageParam[] = [...history, { role: "user", content: question }];
    setTranscript((prev) => [...prev, { role: "user", text: question }, { role: "assistant", text: "" }]);

    const mapContext: MapContext = selectedPoint === null ? {} : { selected_point: selectedPoint };

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextHistory, map_context: mapContext }),
      });

      if (!response.ok || !response.body) {
        const body: unknown = await response.json().catch(() => null);
        throw new Error(failureMessage(response.status, body));
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const splitter = createFrameSplitter();

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;

        for (const frame of splitter.push(decoder.decode(value, { stream: true }))) {
          handleEvent(decodeSseEvent(frame));
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setIsStreaming(false);
    }
  }

  function handleEvent(event: AssistantEvent) {
    switch (event.type) {
      case "text": {
        streamingTextRef.current += event.text;
        const text = streamingTextRef.current;
        setTranscript((prev) => {
          const next = [...prev];
          next[next.length - 1] = { role: "assistant", text };
          return next;
        });
        break;
      }
      case "tool_start":
        setActivity((prev) => [...prev, { toolUseId: event.tool_use_id, name: event.name, status: "running" }]);
        break;
      case "tool_end":
        setActivity((prev) =>
          prev.map((line) =>
            line.toolUseId === event.tool_use_id
              ? { ...line, status: event.is_error ? "error" : "done" }
              : line,
          ),
        );
        break;
      case "done":
        onTurnDone(event.payload);
        setHistory(event.messages);
        break;
      case "error":
        setError(event.message);
        break;
    }
  }

  function handleSubmit(formEvent: React.FormEvent) {
    formEvent.preventDefault();
    const question = input.trim();
    if (!question || isStreaming) return;
    setInput("");
    void sendMessage(question);
  }

  return (
    <div className="flex h-full flex-col gap-4 bg-zinc-50 p-4 font-sans dark:bg-black">
      <h1 className="text-xl font-semibold text-black dark:text-zinc-50">FiberDesk</h1>

      <div className="flex-1 space-y-4 overflow-y-auto rounded border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
        {transcript.length === 0 && (
          <p className="text-sm text-zinc-500">
            Ask something like &ldquo;which NAPs fail the optical budget?&rdquo;
          </p>
        )}
        {transcript.map((turn, index) => (
          <div key={index} className="text-sm">
            <span className="font-medium text-zinc-500">{turn.role === "user" ? "You" : "FiberDesk"}: </span>
            <span className="whitespace-pre-wrap text-black dark:text-zinc-50">{turn.text}</span>
          </div>
        ))}

        {activity.length > 0 && (
          <div className="space-y-1 border-t border-zinc-100 pt-2 text-xs text-zinc-500 dark:border-zinc-800">
            {activity.map((line) => (
              <div key={line.toolUseId}>
                {line.status === "running" && `⏳ ${toolActivityLabel(line.name)}…`}
                {line.status === "done" && `✓ ${toolActivityLabel(line.name)}`}
                {line.status === "error" && `⚠ ${toolActivityLabel(line.name)} failed`}
              </div>
            ))}
          </div>
        )}

        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          className="flex-1 rounded border border-zinc-300 bg-white px-3 py-2 text-sm text-black dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
          value={input}
          onChange={(inputEvent) => setInput(inputEvent.target.value)}
          placeholder="Ask about the network..."
          disabled={isStreaming}
        />
        <button
          type="submit"
          className="rounded bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-black"
          disabled={isStreaming || input.trim() === ""}
        >
          {isStreaming ? "Asking…" : "Ask"}
        </button>
      </form>
    </div>
  );
}
