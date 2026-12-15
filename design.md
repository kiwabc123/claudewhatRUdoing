# Claude's Office --- Technical Design

**Document:** `design.md`\
**Status:** Proposed design\
**Version:** 0.1\
**Last updated:** 2026-12-15

## 1. Purpose and Design Principles

This document proposes a maintainable technical design for Claude's
Office based on the visible product: an office visualization, a Claude
conversation panel, and an activity log.

The existing implementation stack and runtime contract have not been
provided. Therefore, this design is intentionally technology-agnostic.
Names such as `RuntimeAdapter`, `EventStore`, and `OfficeState` describe
logical boundaries, not confirmed existing modules.

### Principles

1.  The runtime is the source of truth for agent execution.
2.  The UI consumes normalized events rather than parsing terminal text
    to infer state.
3.  Chat, office visualization, and activity history share one
    session/event model.
4.  Connection state and execution state are separate.
5.  Persist only what is needed and permitted.
6.  Keep presentation logic separate from runtime integration.
7.  Design for partial failure: the chat may work while live activity is
    disconnected, or vice versa.

## 2. High-level Architecture

``` text
┌──────────────────────────────────────────────────────────┐
│                     Claude's Office UI                   │
│                                                          │
│  ┌────────────────┐  ┌────────────────┐  ┌─────────────┐ │
│  │ Office Viewer  │  │ Talk to Claude │  │ Activity Log│ │
│  │                │  │                │  │             │ │
│  └───────┬────────┘  └───────┬────────┘  └──────┬──────┘ │
│          └──────────────────┼───────────────────┘        │
│                             │                            │
│                   ┌─────────▼─────────┐                  │
│                   │ Application State│                  │
│                   │ / Domain Selectors│                  │
│                   └─────────┬─────────┘                  │
└─────────────────────────────┼────────────────────────────┘
                              │
                    ┌─────────▼─────────┐
                    │ Transport Client  │
                    │ HTTP + SSE/WS*    │
                    └─────────┬─────────┘
                              │
                    ┌─────────▼─────────┐
                    │ Backend / Bridge  │
                    │ Session & Events  │
                    └─────────┬─────────┘
                              │
                    ┌─────────▼─────────┐
                    │ Runtime Adapter   │
                    │ Claude / Tools    │
                    └───────────────────┘

*Choose SSE or WebSocket based on actual runtime needs and existing infrastructure.
```

### Responsibilities

**UI** - Render the office, conversation, and activity history. - Handle
user interactions. - Display connection and execution states. - Never
execute privileged commands directly from presentation components.

**Application state** - Hold the active session, messages, normalized
events, room summaries, and connection state. - Derive UI state through
selectors. - Deduplicate and order incoming events.

**Transport client** - Send user messages and supported control
requests. - Subscribe to live updates. - Handle reconnect, backoff, and
transport errors.

**Backend/bridge** - Authenticate and authorize requests. - Adapt
runtime-specific data into a stable application contract. - Enforce
permission and approval rules. - Persist session/event data if
persistence is required.

**Runtime adapter** - Integrate with the actual Claude execution
environment. - Convert runtime callbacks/tool events into normalized
domain events. - Report capabilities such as stop, approval, streaming,
and usage metrics.

## 3. Suggested Frontend Structure

Example structure; adapt naming to the repository's conventions.

``` text
src/
  app/
    App
    routes/
  components/
    layout/
      Header
      PanelLayout
    office/
      OfficeViewer
      OfficeRoom
      RoomStatus
      OfficeControls
    chat/
      ChatPanel
      MessageList
      MessageItem
      MessageComposer
      CodeBlock
      ApprovalCard
    activity/
      ActivityPanel
      ActivityToolbar
      ActivityList
      ActivityItem
      ActivityDetail
  features/
    session/
      session.types
      session.store
      session.selectors
    conversation/
      conversation.types
      conversation.api
      conversation.store
    activity/
      activity.types
      activity.reducer
      activity.selectors
    office/
      room-config
      office.selectors
    connection/
      connection.store
      reconnect
  services/
    http-client
    event-client
    runtime-contract
  utils/
    sanitize-markdown
    format-duration
    format-timestamp
```

Keep components focused. For example, `ActivityItem` should render a
record; it should not fetch runtime data or decide whether a command is
authorized.

## 4. Domain Model

Use stable identifiers and explicit timestamps. The following are
proposed TypeScript-style contracts.

``` ts
type SessionId = string;
type EventId = string;
type MessageId = string;
type ActivityId = string;
type RoomId = string;

type AgentStatus =
  | "idle"
  | "thinking"
  | "working"
  | "waiting_approval"
  | "completed"
  | "failed"
  | "stopped";

type ConnectionStatus =
  | "connected"
  | "connecting"
  | "disconnected"
  | "reconnecting";

interface Session {
  id: SessionId;
  title?: string;
  createdAt: string;
  updatedAt: string;
  agentStatus: AgentStatus;
}

interface ChatMessage {
  id: MessageId;
  sessionId: SessionId;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
  status?: "sending" | "streaming" | "complete" | "failed";
}

interface ActivityEvent {
  id: EventId;
  sessionId: SessionId;
  activityId: ActivityId;
  sequence?: number;
  type: string;
  category:
    | "conversation"
    | "search"
    | "file"
    | "command"
    | "test"
    | "build"
    | "server"
    | "approval"
    | "other";
  status:
    | "running"
    | "completed"
    | "failed"
    | "stopped"
    | "waiting_approval";
  label: string;
  summary?: string;
  roomId?: RoomId;
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
  command?: string;
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  metadata?: Record<string, unknown>;
}

interface RoomConfig {
  id: RoomId;
  name: string;
  categories: string[];
}

interface ConnectionState {
  status: ConnectionStatus;
  lastConnectedAt?: string;
  lastEventAt?: string;
  lastError?: string;
}
```

**Important:** Do not assume all fields are available from the runtime.
Optional fields must remain optional. Do not store secrets in `stdout`,
`stderr`, or `metadata`; apply redaction before persistence and display.

## 5. Event-driven State Flow

### 5.1 Event envelope

Normalize runtime events into a common envelope:

``` ts
interface RuntimeEvent<T = unknown> {
  id: string;
  sessionId: string;
  sequence?: number;
  type: string;
  occurredAt: string;
  payload: T;
}
```

Suggested event types:

-   `session.started`
-   `session.updated`
-   `message.created`
-   `message.delta`
-   `message.completed`
-   `agent.status_changed`
-   `activity.started`
-   `activity.updated`
-   `activity.completed`
-   `activity.failed`
-   `activity.stopped`
-   `approval.requested`
-   `approval.resolved`
-   `session.ended`
-   `runtime.error`

Only emit event types that the runtime can actually observe.

### 5.2 Event processing

``` text
Runtime event
    ↓
Validate envelope
    ↓
Check session identity
    ↓
Deduplicate by event ID
    ↓
Order by sequence (when available)
    ↓
Normalize payload
    ↓
Update application state
    ↓
Notify affected UI selectors
```

### 5.3 Duplicate and out-of-order events

-   Keep a bounded set of recently processed event IDs.
-   Prefer runtime sequence numbers for ordering.
-   If no sequence is provided, use event timestamps as a fallback and
    preserve arrival order for ties.
-   On reconnect, request events after the last known cursor/sequence if
    the backend supports it.
-   If replay is unsupported, refresh the current session snapshot and
    clearly indicate any history gap.

## 6. Agent State Machine

The UI should derive agent status from explicit runtime state/events,
not from animation or assumptions.

``` text
                 ┌───────────┐
          ┌─────▶│   Idle    │◀──────────────┐
          │      └─────┬─────┘               │
          │            │ task begins         │ task ends
          │            ▼                     │
          │      ┌───────────┐               │
          │      │ Thinking  │               │
          │      └─────┬─────┘               │
          │            │ tool/task begins    │
          │            ▼                     │
          │      ┌───────────┐               │
          │      │ Working   │───────────────┤
          │      └──┬───┬────┘               │
          │         │   │                    │
          │ approval│   └── error ──▶ Failed│
          │ needed  │                        │
          │         ▼                        │
          │  Waiting Approval                │
          │      │                           │
          │ approve/reject                   │
          └──────┴──▶ Working / Stopped      │
```

The diagram is conceptual. The runtime's actual lifecycle may differ.
Map runtime states explicitly and document unsupported transitions.

Connection state is independent:

``` text
Connected ↔ Reconnecting ↔ Disconnected
```

A disconnection must not automatically change a task from `Working` to
`Failed`.

## 7. Room Assignment and Office Visualization

### Room assignment

Use configuration rather than hard-coding room selection into UI
components.

``` ts
const roomConfig: RoomConfig[] = [
  { id: "front-desk", name: "Front desk", categories: ["conversation"] },
  { id: "search-room", name: "Search room", categories: ["search"] },
  { id: "library", name: "Library", categories: ["file"] },
  { id: "coding-pc", name: "Coding PC", categories: ["command", "test", "build"] },
  { id: "server-room", name: "Server room", categories: ["server"] },
  { id: "internet-cafe", name: "Internet café", categories: ["browser"] },
  { id: "planning-room", name: "Planning room", categories: ["planning"] },
  { id: "phone-booth", name: "Phone booth", categories: ["approval", "waiting"] },
  { id: "workshop", name: "Workshop", categories: ["debug", "implementation"] },
  { id: "lounge", name: "Lounge", categories: ["idle"] }
];
```

This is an initial suggested mapping and should be reconciled with real
event categories.

### Room state derivation

For each room: 1. Find active activities assigned to that room. 2. If
one or more are active, show the room as active and display the count.
3. Otherwise show idle, unless the room is unavailable. 4. Clicking the
room applies a room filter to the activity panel or opens a detail view.

Do not infer an exact character position or action from an event unless
the event includes enough information. Animation is decorative feedback;
event data remains authoritative.

### Rendering

-   Keep room layout data separate from room status.
-   Use CSS transforms or the chosen rendering engine for the 2D/3D
    scene.
-   Keep a semantic DOM representation of room names and statuses for
    accessibility.
-   Respect `prefers-reduced-motion`.
-   Provide a fallback if the scene fails to load.

## 8. Chat Design

### Message flow

``` text
User submits message
    ↓
Validate non-empty input
    ↓
Create optimistic user message
    ↓
Send request to backend
    ↓
Receive acknowledgement / stream
    ↓
Append assistant deltas
    ↓
Mark message complete or failed
```

### Markdown and code

-   Use a maintained Markdown renderer.
-   Sanitize HTML; do not render arbitrary raw HTML by default.
-   Validate link protocols before making links clickable.
-   Apply syntax highlighting only to code blocks.
-   Provide copy-to-clipboard feedback.
-   Avoid re-rendering the entire conversation for each streaming delta.

### Composer behavior

-   Disable duplicate submission while a request is being accepted,
    unless concurrent messages are explicitly supported.
-   Preserve draft text on recoverable errors.
-   Support Enter-to-send and Shift+Enter for newline, with a visible
    hint.
-   Keep keyboard focus predictable after send and after approval
    actions.

## 9. Activity Log Design

### Data flow

``` text
Runtime activity event
    ↓
Normalize to ActivityEvent
    ↓
Deduplicate and store
    ↓
Apply search/filter selectors
    ↓
Render list
    ↓
Load large output/details on demand
```

### List behavior

-   Display time, label, status, duration (when known), and category.
-   Use text and icon/shape in addition to color for status.
-   Keep filters in UI state; optionally encode them in the URL if the
    application has navigable routes.
-   Virtualize long lists.
-   Keep expanded details stable when new events arrive.
-   Make truncation explicit and support loading the full output if
    available.

### Suggested filters

-   All
-   Running
-   Completed
-   Failed
-   Stopped
-   Waiting for approval

Optional category filters: - Commands - Files - Search/browser -
Tests/build - Server - Other

## 10. API and Transport Contract

The following is a proposed contract. Adapt it to the actual runtime and
existing API.

### Send a message

``` http
POST /api/sessions/{sessionId}/messages
Content-Type: application/json

{
  "content": "Run the test suite and report the result."
}
```

Response:

``` json
{
  "messageId": "message-id",
  "accepted": true
}
```

### Read session snapshot

``` http
GET /api/sessions/{sessionId}
```

Returns session status, recent messages, and a cursor for activity
replay when supported.

### Read activity

``` http
GET /api/sessions/{sessionId}/activities?cursor=...
```

Returns a page of activity events and a continuation cursor.

### Live events

Use one of: - **SSE** when the client primarily receives events and
sends commands through HTTP. - **WebSocket** when bidirectional
low-latency communication is required.

Do not implement both without a concrete requirement.

### Stop task

``` http
POST /api/sessions/{sessionId}/tasks/{taskId}/stop
```

Expose only if the runtime supports safe interruption.

### Resolve approval

``` http
POST /api/sessions/{sessionId}/approvals/{approvalId}/decision

{
  "decision": "approve"
}
```

Approval must be tied to a specific approval ID and exact action
details. The backend must re-check authorization and validity before
forwarding the decision.

## 11. Error Handling and Reconnection

### Error categories

-   Network/transport failure
-   Authentication/authorization failure
-   Runtime unavailable
-   Invalid request
-   Task execution failure
-   Approval expired or no longer valid
-   Output unavailable or truncated

### Reconnection strategy

1.  Mark transport as `reconnecting`.
2.  Retry with bounded exponential backoff and jitter.
3.  Keep the last known agent state but mark it as stale.
4.  Reconnect and request events after the last cursor if supported.
5.  Deduplicate replayed events.
6.  If replay is unavailable, fetch a fresh snapshot.
7.  Mark connection `connected` only after a successful
    handshake/snapshot.

Never label a task failed solely because the viewer lost its connection.

## 12. Security and Privacy

-   Authenticate all session and event endpoints.
-   Authorize access per session.
-   Enforce command policies in the runtime/backend, not in the browser.
-   Treat tool output and Markdown as untrusted.
-   Redact secrets before logging, persistence, or display.
-   Do not place API keys or runtime credentials in frontend code.
-   Bind approval decisions to immutable action details and an expiring
    approval request.
-   Record security-relevant actions where appropriate.
-   Apply retention limits to messages, command output, and event
    history.
-   Avoid exposing local file paths or sensitive environment details
    unnecessarily.

## 13. Observability

The application itself should report:

-   Connection attempts and failures
-   Event processing failures
-   Duplicate/out-of-order event counts
-   Message send failures
-   Runtime adapter errors
-   Snapshot/replay failures

Do not log message bodies, secrets, or full command output by default.
Prefer identifiers and redacted summaries.

## 14. Testing Strategy

### Unit tests

-   Event normalization
-   Event deduplication and ordering
-   Agent state transitions
-   Room assignment and room status derivation
-   Activity filtering/search selectors
-   Markdown/link sanitization
-   Reconnection state transitions

### Integration tests

-   Send message and receive response
-   Stream assistant message deltas
-   Receive activity start/update/completion
-   Reconnect and replay without duplicate entries
-   Handle missing optional event fields
-   Stop task and approval flow when supported

### End-to-end tests

-   Load the office and verify room labels
-   Send a chat message
-   Observe an activity in the log
-   Filter and expand an activity
-   Simulate viewer disconnection and reconnect
-   Verify keyboard navigation and reduced-motion behavior

## 15. Performance Considerations

-   Virtualize the activity list when record count is large.
-   Paginate historical events.
-   Lazy-load large stdout/stderr payloads.
-   Throttle or batch high-frequency visual updates.
-   Avoid updating all room components for every event.
-   Memoize derived room summaries and activity selectors where
    profiling shows value.
-   Keep the office scene independent from chat rendering.

## 16. Implementation Sequence

### Step 1 --- Confirm runtime contract

Identify actual message APIs, event callbacks, session identifiers,
stop/approval capabilities, and persistence behavior.

### Step 2 --- Normalize domain events

Implement typed contracts and a runtime adapter. Test normalization
independently of the UI.

### Step 3 --- Stabilize core state

Implement session, conversation, activity, and connection state. Add
deduplication and reconnect behavior.

### Step 4 --- Connect existing UI

Wire the office, chat, and activity components to shared state. Preserve
the existing visual layout where practical.

### Step 5 --- Add observability and controls

Add search, filters, details, stop, and approval flows only where the
runtime supports them.

### Step 6 --- Validate

Run unit, integration, and E2E tests; profile long activity histories
and streaming behavior.

## 17. Decisions Required Before Coding

  -----------------------------------------------------------------------
  Decision                            Why it matters
  ----------------------------------- -----------------------------------
  Actual Claude runtime integration   Determines available events and
                                      control operations

  Existing frontend/backend stack     Determines folder structure and
                                      transport implementation

  Event replay support                Determines reconnect reliability

  Persistence requirements            Determines storage and retention
                                      design

  SSE or WebSocket                    Avoids unnecessary transport
                                      complexity

  Stop/resume capability              Determines which controls can be
                                      shown

  Approval API                        Required for safe approval UX

  Room map rendering technology       Determines scene implementation and
                                      accessibility fallback
  -----------------------------------------------------------------------

## 18. Design Acceptance Checklist

-   [ ] Runtime integration is isolated behind an adapter.
-   [ ] UI consumes normalized typed events.
-   [ ] Connection state is separate from agent state.
-   [ ] Events are deduplicated and ordered.
-   [ ] Room state is derived from real activity data.
-   [ ] Chat streaming does not cause excessive re-rendering.
-   [ ] Activity history supports large datasets.
-   [ ] Command output and Markdown are treated as untrusted.
-   [ ] Approval and stop actions are enforced by the backend/runtime.
-   [ ] Reconnection restores state without duplicating events.
-   [ ] Accessibility and reduced-motion behavior are covered by tests.
