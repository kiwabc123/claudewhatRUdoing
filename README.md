# Activity Feed for Claude Code

Shows every action Claude takes (each tool call, your prompts and when Claude finishes) live in a browser page, with timestamps and status (Running / Done / Failed). It follows Codex too, so you can watch both assistants work side by side in the same office.

## Install

1. Clone or unzip this repo anywhere, e.g. `~/claude-plugins/activity-feed` (the examples below use that path; swap in yours).
2. Start Claude Code with the plugin loaded:

   ```
   claude --plugin-dir ~/claude-plugins/activity-feed
   ```

3. Start the viewer with one of the launchers in the repo folder:

   - **Windows:** double-click `office.cmd`, or drag a project folder onto it so Claude works in that folder. From a terminal: `office.cmd C:\path\to\project`.
   - **macOS, Linux, Git Bash:** `./office.sh` (Claude works in the current folder) or `./office.sh ~/my-project`.

   Both pass extra options through, e.g. `--port 8766`. Without a launcher: `python3 scripts/viewer.py --cwd ~/my-project`.

   It opens http://localhost:8765. Put it beside your Claude window.

Viewer options: `--port N`, `--cwd FOLDER` (where chats from the page run), `--no-open` (don't open a browser), `--no-codex` (don't follow Codex).

Needs Python 3 (no extra packages). On Windows, if `python3` isn't found, change `python3` to `python` in `hooks/hooks.json`. After updating the plugin, restart Claude Code (so it picks up hook changes) and the viewer (so it serves the new page).

## 3D office

The office is drawn as a 3D diorama (Three.js, bundled with the page): drag to rotate, scroll to zoom. Six stations (front desk, search, helpers, internet café, server room, lounge) stand in a U round a **code city** in the middle, joined by one walkway. Each block in the city is a file Claude or Codex read or changed since the log was last cleared, grouped into up to 8 districts cut from the project's folders. Blocks are taller the more the file was changed (compared with the busiest file), orange if changed and blue if only read in the last 15 minutes, fading to grey after that; a small square on the roof shows who changed it last. The three most recent files are labelled. Hover a block to see its file, or click it to find that file in the activity log. Claude (the Clawd mascot, `web/public/clawd.stl`) walks to the station for each tool it uses, or to the block of the file it reads or edits, which glows while it works there. Codex (`web/public/codex.stl`) joins with its first action. When they're done they sit side by side on the lounge sofa.

The props show what's happening too: the server rack's status strip sweeps while a command runs, turns green when it worked, and goes red with smoke when it failed; the magnifying glass spins during a search; the laptop flickers while a web page loads; the phone rings while Claude waits for your answer; the bell bounces when a request comes in; and a finished edit floats its "+added −removed" up from the file's block. So the 3D cards are short by default; **Card details** shows the diff and command output again.

**Replay a request** under the office steps through an earlier request: play, pause, step, or drag the slider, at 1×, 3× or 8×. It moves by steps rather than real time, so long pauses don't drag. The live feed waits meanwhile; **Back to live** (or Esc) returns.

The 3D view redraws every frame only while something moves (a walk, a running command, you dragging the view); otherwise about 4 times a second, which keeps its CPU use low. To use a different model, replace the file with any Y-up STL facing +Z.

**2D view** in the header switches to flat room cards. The page falls back to them automatically when it's offline or WebGL isn't available.

## Following Codex

The viewer reads Codex's own session logs (`~/.codex/sessions/…/rollout-*.jsonl`), so Codex needs no hooks or settings: anything Codex does, in the terminal or from this page, shows up in the office and the log, tagged as Codex. Sessions that started before the viewer are picked up from where they are, without replaying their history. Turn this off with `--no-codex`.

## Talk to Claude or Codex from the page

The chat box sends your message to Claude, or to Codex with the **Codex** link above it (the office and log keep running when you switch). Start the viewer in the project folder they should work in:

```
python3 ~/claude-plugins/activity-feed/scripts/viewer.py --cwd ~/my-project
```

Each Claude message runs `claude -p` in the background (with this plugin loaded, so the office and log update as usual); each Codex message runs `codex exec`. Replies appear in the box.

- Follow-up messages continue the same conversation. **New chat** starts over and **Stop** cancels the current run.
- **Change folder** switches the project folder, and can continue one of that folder's saved chats.
- **Copy resume command** copies a command that continues the chat in your terminal.
- Typing `/` lists Claude's skills and commands for the current folder. For Codex, `/plan` and `/read-only` switch its mode.

Background runs can't show approval prompts, so pick what the assistant may do on its own:

| Mode | Claude | Codex |
|---|---|---|
| First option | **Skip unapproved actions**: anything that needs your OK is skipped, and the page tells you what | **Read only**: can look at files, changes nothing |
| **Allow edits** | May edit files; other risky tools are still skipped | May edit files in the folder and run sandboxed commands |
| **Auto** | Claude Code's auto mode | `--approve-for-me`: workspace writes with automatic approval review (Codex CLI 0.179 or later) |
| **Plan only** | Claude Code's plan mode | Looks around read-only and proposes a plan |

The `claude` and `codex` commands must be on your PATH and logged in. The server only listens on 127.0.0.1 and only accepts requests from its own page.

## Show Claude or Codex an image

Drop images on the chat panel, paste a screenshot into the message box, or use **Choose images** (PNG, JPEG, GIF or WebP, up to 20 MB). Each image gets a label like `[Image 3: login-error.png]` with a **Copy** button: paste the label into your message wherever you mean that image. Pasting a screenshot puts its label in for you. When you send, the viewer tells Claude where each labeled image is saved so it can open it, or attaches the images for Codex. Images are kept in `~/.claude/activity-feed/images`, so labels still work in later messages and resumed chats.

## How it works

- `hooks/hooks.json` runs `scripts/log_event.py` on each prompt, before and after every tool call, when a tool call fails or is denied, and when Claude stops.
- `scripts/codex_watcher.py` turns Codex's session logs into the same kind of events (`viewer.py` starts it).
- Events are written to `~/.claude/activity-feed/events.jsonl`.
- `scripts/viewer.py` serves the page (local only, 127.0.0.1); the page checks for new events every second. `scripts/codex_chat.py` runs the Codex side of the chat box.
- The activity log groups actions under the request that caused them, by day, with each one's duration. Click an action to see the full command and any error output; use the search box and filter to find things. Actions that never reported back are shown as **Stopped**.
- **Clear log** (click twice to confirm) empties the log.

The hook never blocks Claude: if anything goes wrong it silently does nothing.

## Project layout

```
hooks/hooks.json          Claude Code hooks → log_event.py
scripts/
  log_event.py            hook script: one event per line into events.jsonl
  codex_watcher.py        follows Codex's session logs
  viewer.py               local web server, Claude chat runner
  codex_chat.py           Codex chat runner
web/                      the page: React + TypeScript, built with Vite
  index.html, vite.config.ts
  public/clawd.stl, codex.stl   3D mascots
  src/
    main.tsx, App.tsx     React entry; the page's layout
    styles.css            the page's styles
    components/           Header (status line, Clear log), Toolbar (view settings, Find,
                          agent badges), Workspace (chats, tasks, usage & research),
                          ChatPanel with AskForm ("/" menu, mode, send), Images, CwdBar
                          (folder and saved-chat picker), LogSection (activity log,
                          search, filter), ReplayBar, Office2D (rooms and figures),
                          Office3D (loads and unloads the 3D scene)
    store.ts              state shared by components and the page's other modules (useStore)
    status.ts             the status line and each agent's latest status
    chat.ts               the chat: who you talk to, messages and polling, draft, sending
    markdown.ts           Markdown for replies, copying, image labels
    events.ts             reads new events, feeds the log, the office and the indicators
    log.ts                the activity log's requests and actions, search and filter
    replay.ts             replaying an earlier request step by step
    cardData.ts           what an activity card shows, merged from events
    api.ts, tasks.ts      typed calls to viewer.py; the Workspace's task queue
    hooks.ts              useInterval, useTick, useSavedSetting
    util.ts               formatting helpers
    office/               the office
      office.ts           where each character is, its card and queue, room counts; moves the 2D figures
      rooms.ts            rooms, which tools go where, the two characters
      cards.ts            the activity card above a character
      files.ts            files read or changed, for the 3D code city
      movement.ts         each character's walking queue
      view3d.ts           the 3D office's handle (null until it has loaded)
      office3d.js         3D office (Three.js): mount3d() builds it in a box, dispose() takes it down
viewer/dist/              the built page that viewer.py serves (committed, so using the plugin needs only Python)
office.cmd, office.sh     launchers
spec.md, design.md        product spec and technical design for where this could go
```

## Working on the page

The page is a React + TypeScript app in `web/`, built with Vite. Using the plugin needs only Python, because the built page in `viewer/dist/` is committed. To change the page you need Node.js 20.19 or later:

```
cd web
npm install
python3 ../scripts/viewer.py --no-open   # the page talks to this; keep it running
npm run dev                                # http://localhost:5173, reloads as you edit
npm run build                              # type-check, then rebuild viewer/dist (commit it)
```

`npm run dev` forwards the page's requests to the viewer on port 8765; for another port, set `VIEWER=http://127.0.0.1:8766`. After a build, reload the page on port 8765 to see it there; `viewer.py` needs no restart.

The whole page is React components now. The office's figures and the 3D scene are still moved directly rather than through React state, since their positions come from measuring the rooms or from Three.js: `office/office.ts` moves the elements `<Office2D>` registers, and `<Office3D>` mounts the scene from `office/office3d.js` (still JavaScript) and talks to it through `office/view3d.ts`.

The page runs in React's Strict Mode, so in `npm run dev` every component mounts twice. Anything an effect starts (a poll, a timer, a listener, the 3D scene) must be stopped by its cleanup; if a change breaks that, you'll see two polls per second in the Network tab or a second 3D canvas.
