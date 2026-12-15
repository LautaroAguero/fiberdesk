# Running the public demo

How the FiberDesk demo is set up, checked, paused and removed. It runs on Vercel's free Hobby plan
and calls the Anthropic API with a key of its own. The reasoning is in the `add-public-demo` change
under `openspec/`.

**The order below matters: every guard is in place before the key is.** The key goes in last.

Screen names were checked against the providers' documentation on 2026-12-15. If one has moved, the
values still hold.

## What bounds the cost

| Guard | Value | Where it lives |
|---|---|---|
| Monthly ceiling | $5 | Anthropic Console, workspace `fiberdesk-demo` |
| Questions per visitor | 10 per IP address every 10 minutes | Vercel dashboard, Firewall |
| Size of one request | 64 KB, and only the content the app produces | `src/lib/assistant/request.ts` |
| A visitor who leaves | The model call is cancelled | `vercel.json` and the chat route |

Only the first one is a hard ceiling. The others make it last longer. At about $0.048 for a question
that starts cold, $5 pays for about 100 questions a month.

The first two live in dashboards, not in this repository. If you change one there, change it here.

## Set it up

### 1. Import the repository, without a key

1. In Vercel, on the **Hobby** plan, create a project from this GitHub repository.
2. Keep every default. Production deploys from `main`. **Add no environment variables.**
3. Deploy.

**Check:** open the address in a private window. The map draws the network and no sign-in is asked
for. Ask a question: the chat reports that `ANTHROPIC_API_KEY` is missing.

### 2. Publish the rate limit

In the project, open **Firewall**, then **Configure**, then **New Rule**:

| Field | Value |
|---|---|
| Name | `chat-per-visitor` |
| If | Request Path, Equals, `/api/chat` |
| Then | Rate Limit |
| Strategy | Fixed Window |
| Time Window | 10 minutes (600 s) |
| Request Limit | 10 |
| Counting key | IP |
| Action | Too Many Requests (429) |

Select **Save Rule**, then **Review Changes**, then **Publish**. An unpublished rule does nothing.

**Check:** send 11 invalid requests. They never reach the model, so they cost nothing.

```sh
node -e "(async()=>{for(let i=1;i<=11;i++){const r=await fetch(process.argv[1]+'/api/chat',{method:'POST',body:'{}'});console.log(i,r.status)}})()" https://YOUR-DEMO.vercel.app
```

The first ten answer `400` and the eleventh `429`. Your own address is now limited for up to ten
minutes.

### 3. Create the budget, then the key

1. In the Anthropic Console, open **Workspaces** and create `fiberdesk-demo`. Use it for nothing
   else: local development and the eval suite keep their own key in another workspace.
2. In the spend limits page, under **Workspace limits**, pick `fiberdesk-demo` and set its **Monthly
   spend limit** to **$5**.
3. Create an API key in that workspace.
4. In Vercel, under the project's environment variables, add `ANTHROPIC_API_KEY`:
   - environment: **Production only**. Leave Preview and Development out;
   - type: **Secret**, so that it cannot be read back.
5. Redeploy production. A variable reaches new deployments only.

Never put the key in this repository, in a chat or in a screenshot.

**Check:** the Console shows $5 on the workspace, and Vercel lists the variable for Production alone.
Ask "Which NAPs fail the optical budget?" on the public address: the answer gives NAP-09 a margin of
-1.40 dB and NAP-12 one of 2.77 dB, and the map highlights both.

## Read the logs

Open **Logs** in the Vercel project. **Hobby keeps them for one hour**, so look right after the event.

- Each question writes one `assistant_turn` line with its tokens, cost, latency and tools, and never
  the conversation's text. `"aborted": true` means that the visitor left before the end; the cost
  then covers the completed calls only.
- A failed call also writes the provider's original error. The visitor sees only a plain sentence.

The workspace's usage page in the Anthropic Console is the true figure for what was spent.

## Pause it

Disable the demo's key in the Anthropic Console. The chat stops at once, with a "something went
wrong" message, and the map keeps working. Enable the key to resume.

## Roll it back

On the project's overview, select **Instant Rollback** on the production deployment. Hobby can go back
only to the deployment just before.

After a rollback, Vercel stops publishing new merges to the public address. Once the fix is deployed,
promote that deployment from the same tile to resume.

A rollback does not undo firewall rules, environment variables or the spend limit.

## Change the budget

- **Raise or lower the ceiling:** change the workspace's monthly limit. No deploy is needed.
- **Someone is using it up:** lower the rule's request limit and publish it.

When the limit is reached, the chat says that the demo's budget is used up. The map stays.

## Remove it

1. Delete the project in Vercel.
2. Archive the `fiberdesk-demo` workspace in the Anthropic Console. That archives its keys too, and it
   cannot be undone.
3. Take the link out of the README.
