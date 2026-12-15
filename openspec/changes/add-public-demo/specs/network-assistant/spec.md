## ADDED Requirements

### Requirement: A chat request is bounded

The system SHALL refuse, before any model call, a chat request whose body is larger than 64 KB
(65,536 bytes), and SHALL answer it with HTTP status 413. The size SHALL be measured on the body
received, not taken from what the client declares.

The system SHALL accept only the content a FiberDesk conversation produces: messages from the user or
the assistant, holding text, the assistant's thinking, tool calls, and tool results made of text or
documentation search results. Any other role or kind of content SHALL be refused with HTTP status 400
and an error naming it. In particular, a reference to an external file or image SHALL be refused,
because a small request could otherwise make the model read a very large document.

#### Scenario: A request over the limit

- **WHEN** a request body of 65,537 bytes is sent
- **THEN** it is refused with status 413 and no model call is made

#### Scenario: A request at the limit

- **WHEN** a valid request body of exactly 65,536 bytes is sent
- **THEN** it is accepted

#### Scenario: A document smuggled by reference

- **WHEN** a request of under 1 KB carries a user message with a document block that points to a URL
- **THEN** it is refused with status 400, the error names the `document` block, and no model call is
  made

#### Scenario: A system message in the history

- **WHEN** a request carries a message whose role is `system`
- **THEN** it is refused with status 400 and no model call is made

#### Scenario: The app's own conversations are accepted

- **WHEN** the client resends a conversation that used every one of the seven tools, exactly as the
  server returned it
- **THEN** it is accepted

#### Scenario: The visitor is told the conversation is too long

- **WHEN** a visitor's question is refused because the conversation exceeds the limit
- **THEN** the chat says that the conversation is too long and that reloading the page starts a new
  one

### Requirement: A turn stops when its client leaves

When the client disconnects before a turn has ended, the system SHALL cancel the model call in
progress and SHALL start no further model call for that turn.

#### Scenario: The client leaves during a model call

- **WHEN** the client disconnects while the model is producing the first response of a turn
- **THEN** that model call is cancelled
- **AND** no second call is made

#### Scenario: The client leaves between model calls

- **WHEN** the client disconnects after a model response that requested tools, and before the next
  model call
- **THEN** the next model call is not made

#### Scenario: A client that stays is unaffected

- **WHEN** the client stays connected until the turn ends
- **THEN** it receives the same events, in the same order, as before this requirement

## MODIFIED Requirements

### Requirement: Failures reach the user rather than being swallowed

When a tool fails, the system SHALL return the failure to the assistant as a tool result marked as
an error, so the turn can continue and the assistant can explain what went wrong. When the request
itself fails, the client SHALL be told.

When the model provider refuses or fails a call, the client SHALL be told in a plain sentence which of
these happened: the spend limit is reached, the provider is busy, or the answer failed for another
reason. The provider's own error text SHALL go to the server log and SHALL NOT be sent to the client.
An error the system itself detects in its configuration or in the request SHALL still be named to the
client.

#### Scenario: A tool that throws does not end the turn

- **WHEN** a tool invocation raises
- **THEN** the error is returned to the assistant as an errored tool result
- **AND** the loop continues rather than aborting the request

#### Scenario: A tool name the system does not implement

- **WHEN** the assistant requests a tool the system does not expose
- **THEN** an errored tool result naming the unknown tool is returned
- **AND** no code outside the known tool set is executed

#### Scenario: A failure mid-stream is reported

- **WHEN** the upstream request fails after streaming has begun
- **THEN** the client receives an error event rather than a silently truncated answer

#### Scenario: The spend limit is reached

- **WHEN** the provider refuses a call because the workspace's or the organization's spend limit is
  reached, or because of a billing problem
- **THEN** the client is told that the demo's budget is used up, with a code that identifies that case

#### Scenario: The provider is busy

- **WHEN** the provider still answers with a rate limit or an overload after its client library's
  retries
- **THEN** the client is told that the assistant is busy and to try again shortly

#### Scenario: Upstream error text stays on the server

- **WHEN** the provider rejects the API key
- **THEN** the client is told that the answer failed
- **AND** the message contains neither the provider's error text nor its request id
- **AND** the server log contains both

#### Scenario: A missing key is still named

- **WHEN** the app runs without `ANTHROPIC_API_KEY` and a question is asked
- **THEN** the chat names the missing variable

### Requirement: Each turn's usage is summed and logged server-side

At the end of each turn, the system SHALL sum its calls' tokens, latency and cost, and record the
number of model iterations and the ordered tool trajectory, including which iteration each tool
call belonged to. The chat route SHALL write this summary as one structured log line per turn,
without the conversation's text. The line SHALL state whether the turn was aborted because its client
left.

The provider reports a call's usage only when the call completes. The summary of an aborted turn
therefore covers its completed calls only, and is a lower bound on what the turn cost.

#### Scenario: A survey-then-detail turn

- **WHEN** a turn makes three model calls — the survey, the two details in parallel, then the
  answer
- **THEN** its summary reports 3 iterations, the trajectory `summarize_optical_budgets` (iteration
  1), `detail_optical_budget` ×2 (iteration 2), and the sum of the three calls' tokens and cost

#### Scenario: Turn costs are not shown to the user

- **WHEN** a turn completes in the chat page
- **THEN** the streamed events and the map payload are the same as before this requirement
- **AND** the usage summary appears only in the server log

#### Scenario: A turn that fails part-way still reports what it spent

- **WHEN** the second model call of a turn fails after the first succeeded
- **THEN** the first call's usage and cost are still recorded for that turn

#### Scenario: An aborted turn is logged as such

- **WHEN** the client leaves during the second model call of a turn, after the first completed
- **THEN** one log line is written for the turn, marked as aborted, with the first call's usage and
  cost
