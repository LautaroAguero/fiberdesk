## Why

**Phase 4: the deploy.** FiberDesk only runs on its author's machine, so nobody can try it from a
link. The audience is small: the owner and the few people who get the link, each for a short visit.
That calls for the cheapest host that runs Next.js, not for production infrastructure.

Hosting is free at that scale. The model is not. `POST /api/chat` has no login, no limit on the
history a client can send, and it keeps calling the model after the visitor has left. On a public
URL, anyone can spend the owner's API key. The spend guards have to be in place before the key is.

**Owner decision (2026-12-15):** the demo runs on Vercel's free Hobby plan. AWS and Docker leave the
Phase 4 plan.

## What Changes

- **The app is published on Vercel Hobby**, at a public URL, from `main`. The map and the chat work
  with no account. The API key exists only in the production environment, so a preview deployment
  cannot spend it.
- **Spend has three limits, from the outside in:**
  - ten questions per IP address every ten minutes, enforced by Vercel's firewall before the app
    runs;
  - a cap on what one request can carry: 64 KB, and only the kinds of content a FiberDesk
    conversation produces;
  - a monthly spend limit on a separate Anthropic workspace, used only by the demo. It is the final
    ceiling if everything else fails.
- **An abandoned question stops costing.** When the visitor closes the tab, the model call in
  progress is cancelled and no further call starts. The turn is still logged, marked as aborted.
- **Failures read like messages, not stack traces.** A visitor sees a plain sentence when the demo's
  budget is spent, when they have asked too much too fast, when the conversation is too long, or when
  the model is busy. The raw upstream error goes to the server log only. Today it goes to the screen.
- **A runbook**, `docs/deploy.md`: how the demo is set up, checked, paused and rolled back.
- **The documentation follows.** The README links the demo. `CLAUDE.md` drops AWS and Docker from the
  phase table and the stack.

## Capabilities

### New Capabilities

- `public-demo`: the published app: who can reach it, how many questions a visitor can ask, what
  bounds its monthly cost, and what still works when that budget is spent.

### Modified Capabilities

- `network-assistant`:
  - a chat request is bounded in size and in the content it may carry;
  - a turn stops when its client disconnects;
  - the failure requirement says what a visitor is told, and that upstream error text is not shown;
  - the usage log covers aborted turns.

## Non-goals

- **AWS, Docker, or any second host.**
- **Accounts, passwords or an access code.** The link is enough. The limits bound the cost.
- **A custom domain.** The free `vercel.app` address is enough.
- **A daily quota per visitor, or a counter in a database.** The firewall rule needs no storage.
- **A cheaper model or another effort.** `reduce-cost-per-question` settled that.
- **Prompt work** on arithmetic in prose. It is still the next separate change.
- **A stop button, saved conversations, analytics, or a cost dashboard.**
- **CI.** Vercel builds each merge. Tests still run locally before one.

## Impact

- **Code:**
  - `src/lib/assistant/`: request validation (new), upstream error classification (new), an abort
    signal through the loop and the model client, cancellation in the SSE stream, an optional code on
    the `error` event, and the aborted flag in the usage log line.
  - `src/app/api/chat/route.ts`: wires them together.
  - `src/components/ChatPanel.tsx`: the message for each failure.
  - `vercel.json` (new): opts the chat route into request cancellation.
- **Docs:** `docs/deploy.md` (new), `README.md`, `CLAUDE.md`.
- **Contract:** additive. The `error` event gains an optional `code`. A request over 64 KB, or with
  content the app never produces, is now refused; no conversation the app itself builds is affected
  until it reaches that size.
- **Model and cost:** the prompt, the tools and the model settings do not change, so recorded eval
  runs stay valid and no new one is needed. In the latest full run a question that starts cold cost
  $0.048 (median), so a $5 monthly limit pays for about 100 questions.
- **Accounts the owner sets up:** a Vercel project, an Anthropic workspace with its limit, and its
  key.
- **No new dependencies. No new numeric calculation.**
