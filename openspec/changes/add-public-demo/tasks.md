# Tasks — add public demo

Groups 1 and 2 never call the Anthropic API: every check is a unit test against fixtures, the seed
and `createFakeModelClient`. Every code task ends green: `npm test`, `npm run lint` (no warnings) and
`npx tsc --noEmit` pass before it is ticked. Group 3 is done by the owner in two dashboards, following
the runbook; it handles a credential and a spend limit, so no assistant does it. Group 4 is live, on
the published app, and spends under $1.

## 1. Bound and cancel a turn (`network-assistant`)

- [ ] 1.1 Add `MAX_REQUEST_BYTES = 65_536` to `src/lib/assistant/config.ts`, with its unit and its
      reason, and `src/lib/assistant/request.ts` with `parseChatRequest(rawBody)` (design.md,
      decision 4). Make the route read `request.text()` and use it, replacing `isChatRequestBody`.
      Tests in `request.test.ts`:
      - 65,536 bytes is accepted and 65,537 is refused with 413; a body of multi-byte characters is
        measured in bytes, not characters;
      - invalid JSON, a missing `messages` and an empty one are refused with 400, as today;
      - a `document` block with a URL, an `image` block, and a `document` inside a `tool_result` are
        refused with 400, each error naming the block type;
      - the role `system` is refused with 400;
      - a conversation built by running all seven tools through `runToolUse` against the seed, with a
        `thinking` block that has a signature and a `text` block with citations, is accepted and
        returned unchanged;
      - an invalid `map_context` still gives its present error.
- [ ] 1.2 Pass an abort signal through the model seam and the loop: `createTurn(params, options?)`,
      `createModelClient`, `withUsageMetering` and `runAssistantLoop` (design.md, decision 5). Tests:
      - the loop hands its signal to every `createTurn`;
      - aborted during the first call: the loop rejects and makes no second call;
      - aborted while a tool runs: the next model call is not made;
      - with no signal, every existing loop and usage test passes unedited;
      - through the metering wrapper, a call completed before the abort is still recorded.
- [ ] 1.3 Make `createSseStream(run, requestSignal?)` own the cancellation (design.md, decision 5).
      Tests in `stream.test.ts`:
      - cancelling the reader aborts the signal given to `run`;
      - `requestSignal` firing does too, and so does one that is already aborted;
      - after a cancel, `emit` does nothing, nothing throws, and there is no unhandled rejection;
      - a run that is not cancelled produces the same bytes as before.
- [ ] 1.4 Wire the route: combine the signals, and write the usage line from `after`, with `aborted`
      (design.md, decision 6). Put the line's construction in a pure function in `usage.ts` and test
      it: a completed turn has `aborted: false`; an aborted one has `true` and its completed calls'
      cost; no conversation text appears in either. Verify with `npm run build`.

## 2. Say what went wrong (`network-assistant`, `public-demo`)

- [ ] 2.1 Add `src/lib/assistant/upstream-error.ts` with `describeUpstreamError` (design.md,
      decision 7) and an optional `code` on the `error` event. Emit the described error from the route
      and log the original. Tests build real SDK errors with `Anthropic.APIError.generate` and cover:
      - each row of the decision's table, including an error with a type and no status;
      - a 400 for any other reason is `failed`, not `usage_limit`;
      - a 401 whose body holds a marker string and whose headers hold a request id: neither appears
        in the message;
      - the missing-key error still names `ANTHROPIC_API_KEY`.
- [ ] 2.2 Add `src/lib/assistant/failure-message.ts` (design.md, decision 8) and use it in
      `ChatPanel`. Tests cover 429 with an HTML body, 413 with and without our JSON body, 400 with our
      error, and 500 with no body. Check in the browser, with `fetch` stubbed, that the 429, the 413
      and a `usage_limit` event each show their sentence, and that NAP-12's breakdown still opens
      afterwards with 25.23 dB and 2.77 dB.
- [ ] 2.3 Confirm that the model sees what it saw before: the prompt hash that
      `src/lib/evals` computes equals the one in `evals/runs/2026-10-12T19-04-33Z.json`. If it does
      not, something outside this change's scope moved: stop and find it.

## 3. Publish (`public-demo`)

- [ ] 3.1 Add `vercel.json` (design.md, decision 5) and `docs/deploy.md`: the setup steps in the
      Migration Plan's order, the exact firewall rule, which environment gets the key, a check for
      each setting, and how to pause, roll back and remove the demo. Verify that the runbook names
      every value in design.md, decisions 2 and 3, and contains no credential. Merge groups 1 to 3.1
      before going on.
- [ ] 3.2 **(owner)** Import the repository in Vercel on the Hobby plan, with no environment
      variables. Verify in a private window that the map draws, and that a question reports the
      missing `ANTHROPIC_API_KEY`.
- [ ] 3.3 **(owner)** Publish the firewall rule. Verify by sending 11 POST requests with the body `{}`
      to `/api/chat`: ten answer 400 and the eleventh 429. They make no model call.
- [ ] 3.4 **(owner)** Create the `fiberdesk-demo` workspace in the Anthropic Console, set its monthly
      limit to $5, create its key, set it in Vercel for Production only, and redeploy. Verify in both
      dashboards that the limit is shown and that Preview has no key.

## 4. Check the published app

- [ ] 4.1 Ask the reference question, one documentation question, and the ONT sensitivity question on
      the public address. Verify: -1.40 dB and 2.77 dB stated and both NAPs highlighted; a source
      cited; the sensitivity declined with no figure. Record the answers, their cost and their latency
      in `verification.md`.
- [ ] 4.2 Ask a question that needs a survey and a detail, and close the tab while it runs. Verify in
      Vercel's log that there is one line with `aborted: true` and fewer iterations than the same
      question takes when left to finish. If cancellation does not fire, follow the first risk in
      design.md.
- [ ] 4.3 Hold one conversation of five questions that uses the search tool at least twice. Record the
      size of the last request body from the browser's network panel. If it is over 32 KB, double
      `MAX_REQUEST_BYTES` and update the spec's figures.
- [ ] 4.4 **(owner)** Lower the workspace limit below what is already spent and ask a question. Verify
      that the chat says the budget is used up and that NAP-12's breakdown still opens. Put the limit
      back to $5. If the chat shows the `failed` sentence instead, record the provider's real message
      from the log and correct decision 7's prefix.

## 5. Close

- [ ] 5.1 Update the README: the demo link near the top, the Phase 4 status, and a short *The public
      demo* section on the three limits, linking `docs/deploy.md`. Verify that "There is no deploy
      yet" is gone and that the link opens the app.
- [ ] 5.2 Update `CLAUDE.md`: the phase table and the stack lose AWS and Docker and gain Vercel, with
      the reason; the status gains this change, the test count and what comes next. Verify that no
      other mention of AWS or Docker as planned work remains.
- [ ] 5.3 Run `openspec validate add-public-demo --strict`. After review, archive the change and note
      that Phase 4 is now deployable on its own.
