## Purpose

Makes FiberDesk usable from a public link by a handful of people, with a monthly cost that has a
fixed ceiling whatever visitors do.

## ADDED Requirements

### Requirement: The app is usable from a public link

The system SHALL be published at a public HTTPS address where a visitor can use the map and the chat
without an account, a password or an installation.

#### Scenario: A first visit

- **WHEN** a person opens the public address in a browser that has never visited it
- **THEN** the map draws the OLT, the 12 NAPs, their fiber runs and the subscribers
- **AND** no sign-in is asked for

#### Scenario: The reference question works on the published app

- **WHEN** a visitor asks which NAPs fail the optical budget
- **THEN** the answer streams in, states NAP-09's margin as -1.40 dB and NAP-12's as 2.77 dB
- **AND** the map highlights both

#### Scenario: A documentation question works on the published app

- **WHEN** a visitor asks a question the documentation corpus answers
- **THEN** the answer cites the document it came from

#### Scenario: A question the sources cannot answer

- **WHEN** a visitor asks for the ONT's receiver sensitivity, which neither the network nor the
  corpus contains
- **THEN** the published app says it does not have that value, and states no figure for it

### Requirement: One visitor cannot ask without limit

The published app SHALL limit chat requests to 10 per IP address in any one 10-minute window. A
request over the limit SHALL be refused before any model call. The limit SHALL NOT apply to loading
the page or using the map.

#### Scenario: The eleventh request in a window

- **WHEN** one IP address sends 11 chat requests within one window
- **THEN** the eleventh is refused with HTTP status 429
- **AND** it makes no model call

#### Scenario: The visitor is told to wait

- **WHEN** a visitor's question is refused by this limit
- **THEN** the chat says that they have asked many questions in a short time and to try again in a few
  minutes

#### Scenario: The map is not limited

- **WHEN** a visitor has reached the chat limit
- **THEN** the page still loads, and clicking a NAP still shows its optical budget

### Requirement: The monthly model spend has a hard ceiling

The published app SHALL use its own API credential, in a workspace used for nothing else, with a
monthly spend limit enforced by the model provider rather than by the app. That credential SHALL be
available only to the production deployment.

#### Scenario: The demo's budget is separate from development

- **WHEN** the demo has spent its monthly limit
- **THEN** local development and the eval suite, which use another credential, still work

#### Scenario: A preview deployment cannot spend the budget

- **WHEN** a branch is deployed as a preview and a question is asked there
- **THEN** no model call is made, and the chat reports that the credential is missing

### Requirement: The app degrades to the map when the budget is spent

When the monthly limit has been reached, the chat SHALL say that the demo's budget is used up. The
map and every NAP's optical budget breakdown SHALL keep working.

#### Scenario: A question after the limit

- **WHEN** a visitor asks a question after the monthly limit was reached
- **THEN** the chat says that the demo's budget is used up for now and that the map still works
- **AND** no figure and no partial answer is shown in its place

#### Scenario: The map after the limit

- **WHEN** the monthly limit has been reached and a visitor clicks NAP-12
- **THEN** its breakdown shows 25.23 dB of total loss and a 2.77 dB margin
