# Activity Feed for Claude Code

Shows every action Claude takes (each tool call, your prompts and when Claude finishes) live in a browser page, with timestamps and status (Running / Done / Failed).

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

## Show Claude an image

Drop images on the chat panel, paste a screenshot into the message box, or use **Choose images** (PNG, JPEG, GIF or WebP, up to 20 MB). Each image gets a label like `[Image 3: login-error.png]` with a **Copy** button: paste the label into your message wherever you mean that image. Pasting a screenshot puts its label in for you. When you send, the viewer tells Claude where each labeled image is saved so it can open it. Images are kept in `~/.claude/activity-feed/images`, so labels still work in later messages and resumed chats.

## 3D office

The office is drawn as a 3D diorama (Three.js, loaded from a CDN): drag to rotate, scroll to zoom, and Claude (the Clawd mascot from `viewer/clawd.stl`) hops between rooms as it works. To use a different model, replace that file with any Y-up STL facing +Z. **2D view** in the header switches to the flat cards, and the page falls back to them automatically when it's offline or WebGL isn't available.

## Talk to Claude from the page

The page has a **Talk to Claude** box, so you don't need the terminal. Start the viewer with the project folder Claude should work in:

```
python3 ~/claude-plugins/activity-feed/scripts/viewer.py --cwd ~/my-project
```

Each message runs `claude -p` in the background (with this plugin loaded, so the office and log update as usual), and Claude's replies appear in the box. Follow-up messages continue the same conversation; **New chat** starts over and **Stop** cancels the current run. **Change folder** under the box switches the project Claude works in (this starts a new chat).

Background runs can't show approval prompts, so pick what Claude may do on its own:

- **Ask first** – tools that need your OK are skipped, and the page tells you which.
- **Allow file edits** – file edits are allowed; other risky tools are still skipped.
- **Auto mode** / **Plan only** – same as Claude Code's modes of those names.

The `claude` command must be on your PATH and logged in. The server only accepts requests from its own page.

Needs Python 3 (no extra packages). On Windows, if `python3` isn't found, change `python3` to `python` in `hooks/hooks.json`.

## How it works

- `hooks/hooks.json` runs `scripts/log_event.py` on each prompt, before and after every tool call, and when Claude stops.
- Events are written to `~/.claude/activity-feed/events.jsonl`.
- `scripts/viewer.py` serves the page (local only, 127.0.0.1) and the page checks for new events every second.
- The activity log groups actions under the request that caused them, with each one's duration. Click an action to see the full command and any error output; use the search box and filter to find things. Actions that never reported back are shown as **Stopped**.
- **Clear log** (click twice to confirm) empties the log.

The hook never blocks Claude: if anything goes wrong it silently does nothing.
