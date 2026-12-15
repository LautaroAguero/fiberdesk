# Design

## Context

See proposal.md for the why. Checked in the code, the installed SDK (`@anthropic-ai/sdk` 0.124.0) and
the providers' documentation on 2026-12-15:

- **The build is ready.** `npm run build` passes. Next traces `seed/network.json` and the four
  `corpus/` documents into the `/api/chat` function, although both are read with `process.cwd()`.
  `prebuild` copies the MapLibre worker. `/` is prerendered, so the map needs no function.
- **The route trusts its body.** `isChatRequestBody` checks only that `messages` is a non-empty
  array. The blocks inside go to the model as they came.
- **Nothing is cancelled.** `createSseStream` has no `cancel`, the loop takes no signal, and
  `request.signal` is never read. If the client leaves, the loop runs to its end. A later `enqueue`
  on the closed stream throws, and so does the `emit` in the `catch` that handles it.
- **Upstream errors reach the screen.** The SSE `error` event carries `error.message`. The SDK builds
  that from the HTTP status and the provider's JSON body.
- **The client keeps the conversation.** There is no server session, and the panel has no "new
  conversation" control. Reloading the page is how one starts.

About Vercel's Hobby plan, from its documentation:

- it costs nothing, and a feature over its limit is blocked rather than billed;
- functions run for up to 300 s and take bodies up to 4.5 MB;
- the firewall includes one rate-limit rule per project: by IP, in a fixed window of 10 s to 10 min,
  answering 429 by default. Its documentation describes only the dashboard for setting it up, and
  says the counters are kept per region;
- request cancellation is opt-in through `supportsCancellation` in `vercel.json`. The function is
  then terminated on disconnect, and work outside `waitUntil` or `after` is lost;
- in a project with a `src/` directory, paths under `functions` start with `src/`.

About the Anthropic API, from its documentation:

- a workspace can have its own monthly spend limit;
- reaching a limit the customer set returns **400** `invalid_request_error`, with a message that
  starts "You have reached your specified". No error code identifies it;
- reaching the tier's own cap returns 429 with `error.details.error_code`
  `enforced_spend_limit_reached`;
- a billing problem is 402 `billing_error`.

**What a question costs.** The full run of record for `add-feasibility` (2026-10-12, 47 questions)
gives a cold median of $0.048 and a cold p95 of $0.062. The measured median was $0.018, because eval
questions follow each other and hit the cache. Demo visitors are sparse, so cold is the honest
figure: **a $5 limit pays for about 100 questions a month.**

## Goals / Non-Goals

**Goals:**

- A monthly ceiling that holds even if every line of this change is wrong.
- Guards that are testable without the API, except where the platform itself is the guard.
- The prompt, the tools and the events of a normal turn stay as they are.

**Non-Goals:** see proposal.md. Design-level additions:

- no abstraction over hosts: `vercel.json` is the only file that knows about Vercel;
- no attempt to price a request before running it.

## Decisions

### 1. Vercel Hobby

It is the only candidate that costs nothing, does not sleep, runs Next.js with no configuration and
includes a per-IP limit.

*Alternatives considered:*

- **Render, free:** sleeps after 15 minutes without traffic and takes about a minute to wake. A
  visitor with a link would meet that almost every time.
- **Railway, free:** sleeps after 5 to 10 minutes; 0.5 GB of memory.
- **Fly.io:** about $3.69 a month for 512 MB; needs a Dockerfile and a card.
- **AWS:** the original plan. More setup and upkeep than a demo for a few people justifies.

### 2. The monthly ceiling belongs to Anthropic, not to the app

A separate workspace, "fiberdesk-demo", holds one key and a $5 monthly limit. The owner can change
the amount at any time, with no deploy. It is the only guard that does not depend on our code, on
Vercel, or on guessing how an abuser behaves.

It also keeps the two budgets apart. The eval suite and local development use another workspace, so
an eval run cannot switch the demo off, and a busy demo cannot block an eval run.

The key is set in Vercel for **Production only**. Previews run without it: the chat reports the
missing variable and the map works. The cost is that cancellation and the rate limit can only be
checked on the production address.

*Alternative considered:* counting spend in the app. It needs shared storage, and it counts only
completed calls.

### 3. The per-visitor limit is the firewall's

One rule: path equals `/api/chat`, counted by IP, 10 requests in a fixed window of 600 s, action 429.
It runs before the function, so a refused request costs nothing.

Its limits are accepted:

- counters are per region, so one person moving between regions could exceed 10;
- people behind one shared address share the 10;
- a fixed window allows up to 20 requests around its edge.

The rule lives in the dashboard, not in the repository, so `docs/deploy.md` records its exact values.

*Alternative considered:* an in-memory counter in the route. Function instances do not share memory,
so it would look like a limit and not be one. A correct one needs a store such as Redis: a new
service, for a demo.

### 4. Request validation, `src/lib/assistant/request.ts`

```ts
export type ParseChatRequestResult =
  | { ok: true; messages: Anthropic.MessageParam[]; mapContext: MapContext }
  | { ok: false; status: 400 | 413; error: string; code?: ErrorCode };

export function parseChatRequest(rawBody: string): ParseChatRequestResult
```

The route reads `await request.text()` and passes it in. The function measures
`Buffer.byteLength(rawBody)`, parses the JSON, checks the messages and delegates the point to the
existing `parseMapContext`. It is pure, so every rule has a unit test. The platform already stops
bodies at 4.5 MB, so reading before measuring is safe.

**The size, `MAX_REQUEST_BYTES = 65_536`, in `config.ts`.** The largest tool result measured is
4.5 KB (`search_documentation`); the others run from 0.8 to 2.3 KB. A turn of a survey and two
details is about 3 KB of results, plus prose and thinking. Short visits fit many times over. Task 4.3
measures a real five-question conversation; if it passes half the limit, the limit doubles.

**The content allowlist.** A size cap alone does not bound cost. A `document` block with a URL is a
few hundred bytes and can make the model read hundreds of pages. So the check is an allowlist:

| Where | Accepted |
|---|---|
| message role | `user`, `assistant` |
| message content | a string, or blocks of `text`, `thinking`, `redacted_thinking`, `tool_use`, `tool_result` |
| `tool_result` content | a string, or blocks of `text`, `search_result` |

An allowlist fails closed: a block type added to the API later is refused until someone adds it here.
`system` is refused as a role because `claude-opus-5` accepts system messages inside the history, and
a visitor must not be able to write one.

A visitor can still invent tool results in the history and make the model repeat them. They would
only be fooling themselves: the map payload is projected from tools that ran in this turn.

**Worst case per request**, for the record: 65,536 input tokens written to the cache once
($0.41) and read seven times ($0.23), plus eight answers of 4,096 tokens ($0.82). That is about
$1.50, and it takes deliberate abuse. Four such requests exhaust the month, which decision 2 turns
into "the chat is off until the limit resets", not into a bill.

### 5. One signal, from the browser to the model call

```
client leaves ─► request.signal  ─┐
                 stream cancel() ─┴─► signal ─► loop ─► createTurn(params, { signal }) ─► SDK
```

- `createSseStream(run, requestSignal?)` owns an `AbortController`. It aborts when the stream is
  cancelled or when `requestSignal` fires. `run` receives `(emit, signal)`.
- After an abort, `emit` does nothing and `close` is not called on a closed controller. No `error`
  event is produced: nobody is there to read it.
- `runAssistantLoop` takes an optional `signal`. It calls `signal.throwIfAborted()` before each model
  call and passes the signal on.
- `AssistantModelClient.createTurn(params, options?)` gains `{ signal }`, which
  `createModelClient` hands to `client.messages.stream(params, { signal })`. The SDK aborts the HTTP
  request. `withUsageMetering` passes it through.

Both sources are used because which one fires depends on the platform. The eval runner passes no
signal, and its behaviour does not change.

`vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "functions": { "src/app/api/chat/route.ts": { "supportsCancellation": true } }
}
```

The documentation states the `src/` prefix for `maxDuration`, which lives under the same key. It does
not say that cancellation works for App Router routes, so task 4.2 checks it on the real deployment.

### 6. The usage log moves into `after`

With cancellation on, Vercel terminates the function at disconnect, and a log written in `finally`
may never run. The route registers `after(async () => { await turnSettled; log(); })` from
`next/server`. Next documents that `after` runs even when the response did not complete.
`turnSettled` resolves when the loop has returned or thrown, which after an abort is immediate.

The line gains `aborted: boolean`. The cancelled call's own tokens are unknown to us, since the API
reports usage at the end. The Console's workspace usage stays the true figure.

### 7. Upstream errors are classified in one place

`src/lib/assistant/upstream-error.ts`:

```ts
export type ErrorCode = "usage_limit" | "busy" | "too_long" | "failed";
export function describeUpstreamError(error: unknown): { code: ErrorCode; message: string }
```

| Upstream | Code | Shown |
|---|---|---|
| 400 whose provider message starts "You have reached your specified"; 429 with `enforced_spend_limit_reached`; 402 or type `billing_error` | `usage_limit` | "The demo has used up its budget for now. The map still works; the chat comes back when the budget resets." |
| any other 429; 529; 5xx; type `rate_limit_error` or `overloaded_error`; connection errors | `busy` | "The assistant is busy right now. Try again in a minute." |
| anything else | `failed` | "Something went wrong while answering. Please try again." |

The first row compares text, which this project otherwise avoids. The documentation gives no code for
a limit the customer set, so the prefix is the only signal. If the wording changes, the visitor sees
`failed` instead of `usage_limit`; the spend stays capped either way. The check is on the provider's
message inside the typed `BadRequestError`, never on an arbitrary error's string.

Types are checked as well as statuses because an error that arrives inside the stream has no HTTP
status of its own.

The route logs the original error with `console.error` before emitting the described one. The errors
the app raises itself keep their text: a missing `ANTHROPIC_API_KEY`, an invalid request, the
iteration cap.

### 8. The panel maps two HTTP statuses itself

A 429 from the firewall never reaches our code, and neither does a 413 from the platform, so their
bodies are not ours. `src/lib/assistant/failure-message.ts` is a pure function from a status and an
optional body to the sentence to show:

- 429 → "You have asked a lot of questions in a short time. Wait a few minutes and try again."
- 413 → "This conversation is too long to continue. Reload the page to start a new one."
- any other → the body's `error` if there is one, else the status, as today.

It lives outside the component so it can be unit tested.

## Risks / Trade-offs

- **[Vercel's cancellation does not fire for this route]** → Task 4.2 finds out. The app still works
  and the spend is still capped. Record it, and correct the spec before archiving.
- **[The month's budget is burned in an afternoon by one abuser]** → The chat is off and the map
  stays. The owner raises the limit, or lowers the firewall rule.
- **[The spend limit can overshoot slightly]** → The provider does not document how exactly it is
  enforced. Calls in flight may still finish; that is cents.
- **[Vercel changes the free plan]** → Nothing in `src/` depends on Vercel. `next start` runs the same
  app anywhere.
- **[Hobby is meant for personal projects]** → A portfolio demo is one. It would need reviewing if
  FiberDesk ever earned money.
- **[OpenFreeMap refuses the new origin]** → The map already falls back to a plain background.
- **[Dashboard settings drift from the runbook]** → The runbook has a check for each one.

## Migration Plan

The order matters: every guard is in place before the key is.

1. Merge the code. Nothing is public yet.
2. Import the repository in Vercel **without a key**. The map is public; the chat reports the missing
   variable.
3. Publish the firewall rule and check it with invalid requests, which cost nothing.
4. Create the workspace, its limit and its key. Set the key for Production and redeploy.
5. Run the live checks, then add the link to the README.

**Pause:** disable the key in the Anthropic Console. The chat stops at once and the map stays.
**Roll back:** promote the previous deployment in Vercel.
**Remove:** delete the Vercel project and the workspace's key.
