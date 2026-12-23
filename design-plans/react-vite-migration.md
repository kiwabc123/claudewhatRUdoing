# React, Vite and TypeScript migration

Use this checklist to compare the migrated viewer with commit `0eeca20`. It records the plan and expected behavior. Unchecked items still need verification.

## First milestone

Keep the Python launcher working while moving the frontend into React. The current Vite config builds from `web/` into `viewer/dist/` and expects the built files to ship with the plugin. Keep source files outside that directory because Vite empties it on build.

1. Mount the existing markup before loading modules that call `getElementById` at module scope. Initialize `legacy/main.js` before `legacy/office3d.js` because the latter reads `window.officeState()` immediately. Catch a 3D initialization failure so chat and 2D remain usable.
2. Give each DOM subtree one owner. Keep React from replacing the canvas, labels and chat nodes while legacy modules still hold references to them.
3. Move the HTTP client and response types into TypeScript first. Convert the status badges and toolbar next, followed by Workspace, chat, the event log and finally the office renderer. Remove each old listener when its React replacement takes over.
4. Keep the renderer mounted across agent switches. On actual teardown cancel animation frames, disconnect observers, clear timers, remove listeners and dispose controls, geometry, textures, materials and renderer resources. Check development remounts and hot reload for duplicates.

## Local checks

Start the backend from the repository root in one terminal.

```powershell
python scripts/viewer.py --no-open --port 8765
```

In a second terminal, use an isolated checkout for a clean install. Avoid running `npm ci` over another developer's running dev server.

```powershell
Set-Location web
npm ci
npm run typecheck
npm run dev
```

Open `http://localhost:5173`. For a different backend port, set `$env:VIEWER = 'http://127.0.0.1:8766'` before starting Vite and pass the matching port to Python. Use relative API URLs. The proxy changes Host and rewrites Origin for the two configured loopback dev origins. Preserve the Python Host and Origin checks.

## API regression checks

| Area | What to exercise | Expected behavior |
| --- | --- | --- |
| Event feed | `GET /events?since=N` | Keep a single poller. Apply events once, advance to `next`, reset when the cursor shrinks, and update both badges even on empty batches. |
| Chat | `GET /chat?since=N` and `/codex/chat?since=N` | Switch agents during a delayed response. Ignore the old response and keep the office camera in place. |
| Actions | POST to `/ask`, `/stop`, `/new`, `/cwd`, `/resume` and their `/codex` equivalents | Check both agents with mock responses. A rejected request must leave the draft intact. Never send a real prompt from a smoke test. |
| Sessions | `/projects`, `/sessions?cwd=…`, `/skills` with both agent prefixes | Encode paths with spaces and non-ASCII characters. Ignore a late listing for a previously selected folder. |
| Images | POST `/image` and GET `/image/<id>` | Preserve the raw file body, MIME type and encoded X-Filename header. Check paste, drag and file selection. |
| Workspace | `/workspace?q=…&offset=…`, `/workspace/usage` | Search both agents, paginate by 20, discard stale results and handle missing usage data. A handoff opens an editable draft without sending it. |
| Shared actions | POST `/pick-folder` and `/clear` | Canceling the picker preserves the path. Verify clear confirmation against a disposable log only. |

## Browser acceptance

- [ ] At 320, 590 and 1280 px, a long folder path and a long chat title stay inside the panel. All buttons remain reachable.
- [ ] Switch agents, use Back and Forward, and reload `?agent=codex`. Confirm the active agent, mode labels and request destinations match.
- [ ] After two hot reloads, inspect Network for one event poll and one active chat poll per second. Confirm a single 3D canvas and a single response to each click.
- [ ] Test simultaneous agent work, a failed tool, an approval denial, a usage limit and a disconnected backend. Verify recovery after reconnecting.
- [ ] Check both mascots, Find Claude/Codex, camera reset, file picking, replay, short cards and the 2D fallback. Verify manual lighting and Auto around 17:00, 18:00 and 22:00 local time.
- [ ] Verify keyboard navigation, Escape and focus return in Workspace. Queue a synthetic task and refresh. Check persistence on the same origin. Vite and Python ports have separate browser storage.
- [ ] Preserve `office.taskQueue`, `activity-feed-view`, `activity-feed-carddetail` and `activity-feed-lighting`.

## Activity log regression checks

- [ ] Start replaying the oldest of 15 requests. Deliver a 16th prompt and wait for the picker to refresh. The active request stays selected and Back to live remains visible. Return to live and confirm the picker contains the newest 15 requests.
- [ ] Deliver a Codex prompt dated yesterday after today's prompts. Today stays above Yesterday. Within each day the latest request timestamp appears first.
- [ ] Search for an action inside an expanded request. Click the matching summary and shorten the search term. The matching action stays visible. Clear the search and verify the original expansion state returns. Repeat with a request that began collapsed.
- [ ] Filter a request out of the log, then open it from Workspace → Tasks. The filters clear and the selected request opens.

## Release check

- [ ] Run `npm run build` from `web/`. Stop Vite and launch with `office.cmd` or `./office.sh`. Test the Python URL with browser cache disabled.
- [ ] Confirm the HTML, hashed JS and CSS, `/clawd.stl` and `/codex.stl` load with the expected content types. Unknown assets should return 404. Check the plugin package includes the complete build and works without Node installed.
- [ ] Review `git status --short` and `git diff --cached --stat`. Include the lockfile and matching built assets. Exclude `web/node_modules/`, local chat logs and test images.
- [ ] If a build fails, restore a matching Python server and frontend together in a separate checkout. Keep the migration branch and uncommitted work intact.
