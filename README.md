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

The office is drawn as a 3D diorama (Three.js, loaded from a CDN): drag to rotate, scroll to zoom. Claude (the Clawd mascot, `viewer/clawd.stl`) walks to the room for each tool it uses, and Codex (`viewer/codex.stl`) joins with its first action. When they're done they sit side by side on the lounge sofa. To use a different model, replace the file with any Y-up STL facing +Z.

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
viewer/
  index.html              page markup and styles
  clawd.stl, codex.stl    3D mascots
  js/                     page code, plain ES modules (no build step)
    main.js               starts the page; switches the chat between Claude and Codex
    rooms.js              rooms, which tools go where, the two characters
    office2d.js           2D rooms and characters
    office3d.js           3D office (loads on its own, so the page works without it)
    movement.js, cards.js each character's walking queue and activity card
    events.js, log.js     reading events; the activity log, search and filter
    status.js             status line and connection dot
    agent.js, chat.js     chat box: who you talk to, messages, sending
    commandMenu.js        the "/" menu
    images.js, text.js    image upload; Markdown and image labels in messages
    sessions.js           folder and saved-chat picker
    util.js               shared helpers
office.cmd, office.sh     launchers
spec.md, design.md        product spec and technical design for where this could go
```
