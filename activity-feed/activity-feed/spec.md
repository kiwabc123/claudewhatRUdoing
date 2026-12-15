# Claude's Office --- Product Specification

**Document:** `spec.md`\
**Status:** Draft\
**Version:** 0.1\
**Last updated:** 2026-12-15

## 1. Purpose

Claude's Office is a visual workspace for observing and interacting with
a Claude-powered development agent. It combines:

-   A visual office map that represents the agent's current activity.
-   A conversation area for sending instructions and receiving
    responses.
-   An activity log that exposes commands and actions performed during a
    session.

The product should make agent work understandable, inspectable, and
controllable---not merely decorate a chat interface.

> **Scope note:** This specification is based on the supplied screenshot
> and the product direction discussed so far. Details not visible in the
> screenshot are proposed requirements, not claims about existing
> implementation.

## 2. Product Goals

1.  **Visibility:** Make the agent's current state and activity easy to
    understand.
2.  **Traceability:** Let users inspect what happened, in what order,
    and with what result.
3.  **Control:** Give users clear ways to send instructions, stop work,
    and respond to approval requests.
4.  **Usability:** Keep chat, office visualization, and activity history
    usable together.
5.  **Reliability:** Preserve useful session history and communicate
    connection or execution failures clearly.

## 3. Non-goals

The initial product is not intended to:

-   Become a general-purpose multi-agent orchestration platform.
-   Execute arbitrary commands without the configured runtime's
    permission controls.
-   Replace a full IDE or terminal.
-   Promise that an office animation is a precise representation of
    every internal model operation.
-   Track billing or token costs unless the runtime exposes reliable
    usage data.

## 4. Primary User and Core Use Cases

### Primary user

A developer who uses Claude as a coding and task-execution assistant and
wants to monitor its work.

### Core use cases

-   Start or continue a conversation with Claude.
-   See whether the agent is idle, working, waiting, or finished.
-   Understand which category of work the agent is performing.
-   Inspect the chronological activity log.
-   Search and filter past actions.
-   Expand an activity to inspect its command, output, and result.
-   Stop or interrupt a running task when supported by the runtime.
-   Review and respond to approval requests when the runtime requires
    approval.
-   Recover gracefully from a disconnected viewer or runtime.

## 5. Product Areas

### 5.1 Office Viewer

The office viewer is the visual overview of the workspace.

**Visible room concepts in the current design:**

-   Front Desk
-   Search Room
-   Library
-   Coding PC
-   Server Room
-   Internet Café
-   Planning Room
-   Phone Booth
-   Workshop
-   Lounge

**Requirements**

-   Display the office map without blocking the chat or activity log.
-   Support a 2D view and a reset-view action.
-   Show a readable room name and current activity count/status where
    available.
-   Allow a user to select a room to inspect its current activity.
-   Visually distinguish active, idle, and unavailable rooms.
-   Provide a non-animated status representation for users who prefer
    reduced motion.
-   Show an explicit disconnected/offline state when live updates are
    unavailable.
-   Do not imply that a room is active unless supported by a current
    activity event.

**Room mapping**

Room-to-task mapping must be configurable. Suggested defaults:

  Room            Suggested activity category
  --------------- -------------------------------------------------------
  Front Desk      Session overview, incoming instructions
  Search Room     Search, browsing, information gathering
  Library         Reading or inspecting project files and documentation
  Coding PC       Editing code, running tests, building
  Server Room     Server, deployment, process, or infrastructure tasks
  Internet Café   External web interaction
  Planning Room   Planning, task decomposition, reasoning summaries
  Phone Booth     Waiting, communication, or approval-related activity
  Workshop        Build, repair, debugging, and implementation
  Lounge          Idle or completed state

This mapping is a presentation convention. The runtime event remains the
source of truth.

### 5.2 Talk to Claude

The conversation panel is the primary input/output surface.

**Requirements**

-   Allow the user to submit a message.
-   Display user and assistant messages in chronological order.
-   Preserve the conversation when the user scrolls through the activity
    log or changes the office view.
-   Support streaming responses when the backend/runtime provides
    streaming.
-   Render Markdown safely, including headings, lists, tables, links,
    and code blocks.
-   Provide copy actions for code blocks and, where practical, messages.
-   Show clear states for sending, receiving, failed, and interrupted
    messages.
-   Keep the composer usable while the conversation is long.
-   Support a new-chat action with a confirmation or clear indication
    that a new session is being started.
-   Display the selected session/conversation identity where available.

**Approval behavior**

If an action requires approval, show the request and its context
clearly. Provide explicit approve and reject actions only when the
runtime exposes those operations. Never represent a normal chat message
as approval.

### 5.3 Activity Log

The activity log is the chronological record of observable agent
actions.

**Requirements**

-   Display newest activity first or provide a clearly labeled ordering
    control.
-   Show timestamp, action/task label, status, and a short summary.
-   Distinguish at minimum: Running, Completed, Failed, Stopped, and
    Waiting for approval.
-   Allow an activity row to expand and show available details:
    -   command or operation
    -   output
    -   error output
    -   exit code
    -   duration
    -   related chat/session
    -   files changed, if supplied by the runtime
-   Support text search.
-   Support filtering by status and action category.
-   Allow the user to open the related conversation/context when
    available.
-   Clearly identify an action that is still running.
-   Avoid presenting truncated output as complete; indicate when output
    is shortened and provide an expansion path.

### 5.4 Connection and Session Status

-   Show whether the viewer is connected to the runtime.
-   Show the last successful update time when live updates stop.
-   Distinguish viewer disconnection from agent execution failure.
-   Provide a reconnect action.
-   Do not silently discard unsent messages or unsaved user input during
    reconnect.
-   When a session cannot be restored, explain what is unavailable and
    preserve any locally retained information where possible.

## 6. Agent Lifecycle and Status Model

Use a small, explicit set of user-facing states:

  -----------------------------------------------------------------------
  State                               Meaning
  ----------------------------------- -----------------------------------
  Idle                                No task is currently executing

  Thinking                            The agent is preparing or
                                      processing a response, if this
                                      state is observable

  Working                             A task or tool operation is
                                      executing

  Waiting for approval                Execution is paused pending a user
                                      decision

  Completed                           The current task finished
                                      successfully

  Failed                              The current task ended with an
                                      error

  Stopped                             The current task was intentionally
                                      interrupted or stopped

  Disconnected                        The viewer cannot currently receive
                                      live state
  -----------------------------------------------------------------------

**Rules**

-   `Disconnected` is a connection state, not an agent execution state.
    It must not overwrite the last known execution state.
-   A completed task may return the agent to `Idle`.
-   A failed or stopped task must remain visible in history.
-   If the runtime does not expose a distinct `Thinking` state, do not
    infer it from silence.
-   The UI must show the timestamp or freshness of the last known state.

## 7. Functional Requirements

  -----------------------------------------------------------------------
  ID                      Requirement             Priority
  ----------------------- ----------------------- -----------------------
  FR-001                  Display the office map  Must
                          and its named rooms     

  FR-002                  Provide 2D view and     Must
                          reset-view controls     

  FR-003                  Display connection      Must
                          status and reconnect    
                          affordance              

  FR-004                  Send and display        Must
                          conversation messages   

  FR-005                  Display chronological   Must
                          activity records        

  FR-006                  Show activity status    Must
                          and timestamp           

  FR-007                  Expand activity details Must
                          when details exist      

  FR-008                  Search activity records Should

  FR-009                  Filter activity by      Should
                          status/category         

  FR-010                  Select a room and       Should
                          inspect related         
                          activity                

  FR-011                  Stream assistant output Should
                          when supported          

  FR-012                  Stop a running task     Should
                          when supported by       
                          runtime                 

  FR-013                  Present approval        Must, if approval
                          requests when supported exists

  FR-014                  Copy code and message   Should
                          content                 

  FR-015                  Preserve conversation   Must
                          and activity context    
                          across panel            
                          interactions            

  FR-016                  Respect reduced-motion  Should
                          preferences             
  -----------------------------------------------------------------------

## 8. Non-functional Requirements

### Performance

-   Initial UI should become usable before the full activity history is
    loaded.
-   Long activity histories should be paginated or virtualized.
-   Live updates should update only affected UI regions where practical.
-   Large command outputs should be truncated or loaded on demand.

### Reliability

-   Reconnection should not create duplicate activity entries.
-   Events should be ordered using a stable event identifier or sequence
    when available.
-   The UI should tolerate missing optional fields.
-   Failed requests should provide actionable feedback and a retry path
    where safe.

### Security

-   Treat command output, file names, and model-generated Markdown as
    untrusted content.
-   Sanitize rendered HTML and links.
-   Do not expose secrets, environment variables, credentials, or
    private file contents in summary views unless explicitly authorized.
-   Approval must be explicit and tied to the exact action being
    approved.
-   The UI must not bypass runtime permission controls.

### Accessibility

-   All controls must be keyboard accessible.
-   Status must not be communicated by color alone.
-   Provide labels for icon-only controls.
-   Maintain readable contrast and scalable text.
-   Respect reduced-motion settings.

## 9. Acceptance Criteria

The initial release is acceptable when:

1.  A user can identify whether the viewer is connected.
2.  A user can send a message and see the corresponding conversation
    response or a clear error.
3.  The office map displays all configured rooms and their labels.
4.  Room activity indicators reflect available runtime events and do not
    invent activity.
5.  Activity entries show a timestamp, label, and status.
6.  A user can inspect the details available for an activity.
7.  A user can search the activity log.
8.  A user can distinguish a disconnected viewer from a failed task.
9.  A user can identify whether a task is running, completed, failed,
    stopped, or awaiting approval.
10. The interface remains usable with a long conversation and a large
    activity history.

## 10. Open Questions

Resolve these before implementation decisions are treated as final:

-   Which runtime/API supplies Claude messages, tool events, and task
    status?
-   Is the current viewer local-only, or will it support remote
    sessions?
-   Which event types and identifiers are already available?
-   Can tasks be stopped or resumed through the runtime?
-   Does the runtime provide approval requests and approval actions?
-   Should session history persist across application restarts?
-   What data is safe to persist, and for how long?
-   Is the office map fixed, or should users be able to configure rooms?
-   Are multiple concurrent sessions in scope?

## 11. Suggested Delivery Phases

### Phase 1 --- Reliable core

-   Connection status and reconnect behavior
-   Office map and room labels
-   Chat send/receive
-   Activity list with status and timestamps
-   Activity detail expansion

### Phase 2 --- Better observability

-   Activity search and filters
-   Room-to-activity linking
-   Streaming updates
-   Task stop and approval UI, if supported by runtime
-   Session history

### Phase 3 --- Advanced experience

-   Timeline and task grouping
-   File-change summaries
-   Usage/cost metrics when reliable data is available
-   Configurable rooms and richer agent visualization
-   Multi-session monitoring
