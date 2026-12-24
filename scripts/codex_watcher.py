#!/usr/bin/env python3
"""Follows Codex's session logs (~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl) and
appends the same kind of events log_event.py writes for Claude to
~/.claude/activity-feed/events.jsonl, tagged "agent": "codex", so the office
shows Codex too. Needs no Codex hooks or settings.

How Codex's log maps to office events:
- Codex usually wraps its actions in an `exec` script. When the script names its
  tool (tools.exec_command / apply_patch / web__run), the action starts right
  away ("running"), so the Codex character walks over while the work happens.
- Each finished action is logged as item_completed (CommandExecution, FileChange,
  Extension). That entry finishes the matching running action, or is shown on its
  own when the script didn't name its tool.
- A script that runs longer than its time slice reports "Script running with
  cell ID N" and is continued by `wait` calls; it only ends when one of those
  says "Script completed" or "Script failed".

Run on its own:  python3 codex_watcher.py      (viewer.py also starts it)"""
import glob
import json
import os
import re
import sys
import threading
import time
from datetime import datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from log_event import LOG_DIR, LOG_FILE, short, clip, head  # noqa: E402

SESSIONS = os.path.join(os.path.expanduser("~"), ".codex", "sessions")
STATE_FILE = os.path.join(LOG_DIR, "codex-watch.json")   # how far each session log has been read
POLL = 0.5
CALL_TOOLS = re.compile(r"\btools\.(exec_command|apply_patch|web__run)\b")
PATCH_FILE = re.compile(r"^\*\*\* (Add|Update|Delete) File: (.+)$", re.M)
CELL = re.compile(r"^Script (running with cell ID (\S+)|completed|failed)", re.M)
KIND_OF_TOOL = {"exec_command": "shell", "apply_patch": "patch", "web__run": "web"}
# the office already has a room and a command card for these names
SHELL = "PowerShell" if os.name == "nt" else "Bash"


def ts_of(stamp):
    try:
        return datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return time.time()


def rel_to(path, cwd):
    try:
        rel = os.path.relpath(path, cwd) if cwd else ""
        return rel if rel and not rel.startswith("..") else ""
    except ValueError:  # different drive on Windows
        return ""


def file_info(path, cwd, kind, plus=(), minus=()):
    info = {"path": path}
    rel = rel_to(path, cwd)
    if rel:
        info["rel"] = rel
    if kind == "add":
        info["new"] = True
    plus, minus = list(plus), list(minus)
    if plus or minus:
        info.update(add=len(plus), rm=len(minus), plus=head(plus, 5), minus=head(minus, 3))
    return info


def patch_lines(text):
    """+/- lines of the first file in an apply_patch body or a unified diff."""
    plus, minus = [], []
    for line in text.splitlines():
        if line.startswith(("+++", "---", "***")):
            continue
        if line.startswith("+"):
            plus.append(line[1:])
        elif line.startswith("-"):
            minus.append(line[1:])
    return plus, minus


def script_text(inp):
    """The command text inside an exec script, when it is written out literally."""
    m = re.search(r"exec_command\(\s*\{\s*cmd\s*:\s*(`|'|\")((?:\\.|(?!\1).)*)\1", inp, re.S) \
        or re.search(r"\(\s*`((?:\\.|[^`])*)`", inp, re.S)
    return m.group(m.lastindex).replace("\\`", "`") if m else ""


def output_text(out):
    if isinstance(out, list):
        return "\n".join(str(o.get("text", "")) for o in out if isinstance(o, dict))
    return str(out or "")


class Session:
    """Turns one rollout file into office events."""

    def __init__(self, path):
        m = re.search(r"([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$", path)
        self.id = m.group(1) if m else os.path.basename(path)[-14:-6]
        self.cwd = ""
        self.calls = {}    # call_id -> {kind, emitted, closed, item}
        self.cells = {}    # cell id -> call_id of the exec script that owns it
        self.order = []    # open call ids, oldest first
        self.awaiting = []  # closed by their output before their item_completed came, oldest first
        self.prompted = False  # this turn's prompt event was sent (several log lines can announce it)

    def base(self, stamp, **kw):
        e = {"ts": ts_of(stamp), "session": self.id, "agent": "codex", "source": "codex"}
        e.update(kw)
        return e

    def feed(self, d):
        """Yields office events for one log line."""
        kind, p, stamp = d.get("type"), d.get("payload") or {}, d.get("timestamp", "")
        if not isinstance(p, dict):
            return
        pt = p.get("type")
        if kind == "session_meta":
            self.cwd = str(p.get("cwd") or "")
        elif kind == "turn_context" and p.get("cwd"):
            self.cwd = str(p["cwd"])
        elif pt == "task_started":
            self.prompted = False   # a new turn; its prompt comes next
        elif pt == "user_message" and kind == "event_msg":
            # logged as soon as you send, long before the first tool call: walk to the front desk now
            yield from self.prompt(str(p.get("message") or ""), stamp)
        elif pt == "task_complete":
            self.prompted = False
            yield from self.close_all(stamp)
            yield self.base(stamp, event="Stop", status="finished", detail="Codex finished responding")
        elif pt == "turn_aborted":
            self.prompted = False
            yield from self.close_all(stamp)
            yield self.base(stamp, event="Stop", status="finished", stopped=True, detail="Stopped")
        elif pt in ("custom_tool_call", "function_call"):
            yield from self.on_call(p, stamp)
        elif pt in ("custom_tool_call_output", "function_call_output"):
            yield from self.on_output(p, stamp)
        elif pt == "item_completed":
            yield from self.on_item(p.get("item") or {}, stamp)

    # ---------- tool calls ----------
    def on_call(self, p, stamp):
        name, cid = p.get("name", ""), p.get("call_id", "")
        inp = p.get("input") if p.get("input") is not None else p.get("arguments", "")
        inp = inp if isinstance(inp, str) else json.dumps(inp)
        if name == "wait":
            try:
                cell = str(json.loads(inp).get("cell_id", ""))
            except (ValueError, AttributeError):
                cell = ""
            self.calls[cid] = {"wait": self.cells.get(cell)}
            return
        found = CALL_TOOLS.findall(inp)
        call = self.calls[cid] = {"kind": KIND_OF_TOOL[found[0]] if found else None,
                                  "emitted": False, "closed": False, "item": False}
        self.order.append(cid)
        if not found:
            return   # tool unknown until its item_completed arrives
        e = self.start_event(call["kind"], inp, cid, stamp)
        if e:
            call["emitted"] = True
            yield e

    def start_event(self, kind, inp, cid, stamp):
        if kind == "patch":
            m = PATCH_FILE.search(inp)
            if not m:
                return None
            op, path = m.group(1), m.group(2).strip()
            if not os.path.isabs(path) and self.cwd:
                path = os.path.join(self.cwd.replace("file:///", ""), path)
            plus, minus = patch_lines(inp[m.end():].split("*** End Patch")[0])
            tool = {"Add": "Write", "Update": "Edit", "Delete": "Delete"}[op]
            info = file_info(path, self.cwd, "add" if op == "Add" else op.lower(), plus, minus)
            return self.base(stamp, event="PreToolUse", status="running", tool=tool, id=cid,
                             detail=short(path), info=info)
        if kind == "shell":
            cmd = script_text(inp)
            info = {"cmd": clip(cmd, 600)} if cmd else {}
            if self.cwd:
                info["cwd"] = self.cwd
            return self.base(stamp, event="PreToolUse", status="running", tool=SHELL, id=cid,
                             detail=short(cmd or "Running a command"), info=info)
        if kind == "web":
            url = re.search(r"https?://[^\s'\"`]+", inp)
            return self.base(stamp, event="PreToolUse", status="running", tool="WebFetch", id=cid,
                             detail=short(url.group(0) if url else "Web"))
        return None

    def owner(self, cid):
        call = self.calls.get(cid) or {}
        return call["wait"] if "wait" in call else cid

    def on_output(self, p, stamp):
        cid = p.get("call_id", "")
        own = self.owner(cid)
        text = output_text(p.get("output"))
        m = CELL.search(text)
        if not own or own not in self.calls:
            return
        if m and m.group(2):
            self.cells[m.group(2)] = own   # still running; a wait call will continue it
            return
        yield from self.finish(own, stamp, failed=bool(m and m.group(1) == "failed"), error=text)

    def finish(self, cid, stamp, failed=False, error=""):
        call = self.calls.get(cid)
        if not call or call["closed"]:
            return
        call["closed"] = True
        if cid in self.order:
            self.order.remove(cid)
        if call["emitted"] and not call["item"]:
            # its item_completed may still come; on_item matches it here instead of showing it twice
            self.awaiting = (self.awaiting + [cid])[-20:]
            e = self.base(stamp, event="PostToolUse", status="failed" if failed else "done", id=cid)
            if failed:
                e["error"] = clip(error, 1500)
            yield e

    def close_all(self, stamp):
        for cid in list(self.order):
            yield from self.finish(cid, stamp)

    def prompt(self, text, stamp):
        """One prompt event per turn, from whichever log line announces it first."""
        if self.prompted:
            return
        self.prompted = True
        self.awaiting = []   # a new turn: earlier calls won't get their items now
        yield self.base(stamp, event="UserPromptSubmit", status="prompt", detail=short(text))

    # ---------- finished actions ----------
    def on_item(self, it, stamp):
        t = it.get("type")
        if t == "UserMessage":
            text = " ".join(c.get("text", "") for c in it.get("content") or [] if isinstance(c, dict))
            yield from self.prompt(text, stamp)
            return
        done = self.item_event(it, stamp)
        if not done:
            return
        kind = done.pop("_kind")
        # the action this belongs to: the oldest script of the same kind with no item yet,
        # first among those already closed by their output, then among the open ones
        cid = next((c for c in self.awaiting + self.order if self.calls[c]["kind"] == kind
                    and self.calls[c]["emitted"] and not self.calls[c]["item"]), None)
        if cid:
            self.calls[cid]["item"] = True
            if cid in self.awaiting:
                self.awaiting.remove(cid)
            done["id"] = cid
            yield done
        else:   # no running action to finish: show it as a quick start-and-finish
            done["id"] = it.get("id") or "codex-%s" % stamp
            start = {k: v for k, v in done.items() if k not in ("status", "error")}
            start.update(event="PreToolUse", status="running")
            yield start
            yield done

    def item_event(self, it, stamp):
        t = it.get("type")
        if t == "CommandExecution":
            cmd = it.get("command")
            if isinstance(cmd, list):   # [shell, "-Command"/"-lc", script]
                cmd = cmd[-1] if cmd else ""
            cmd = str(cmd or "")
            cwd = str(it.get("cwd") or self.cwd).replace("file:///", "")
            parsed = [x for x in it.get("parsed_cmd") or [] if isinstance(x, dict)]
            types = {x.get("type") for x in parsed}
            tool, info = SHELL, {"cmd": clip(cmd, 600), "cwd": cwd}
            if types == {"read"} and parsed[0].get("path"):
                path = str(parsed[0]["path"])
                if not os.path.isabs(path):
                    path = os.path.join(cwd, path)
                tool, info = "Read", file_info(path, cwd, "read")
            elif types and types <= {"search", "list_files"}:
                tool = "Grep" if "search" in types else "LS"
            out = [line for line in str(it.get("aggregated_output") or "").splitlines() if line.strip()]
            if out and tool == SHELL:
                info["out"] = head(out[-4:], 4)
            code = it.get("exit_code")
            failed = it.get("status") == "failed" or (isinstance(code, int) and code != 0)
            e = self.base(stamp, event="PostToolUse", status="failed" if failed else "done", tool=tool,
                          detail=short(cmd), info=info, _kind="shell")
            if len(cmd) > 160 or "\n" in cmd:
                e["full"] = clip(cmd)
            if failed:
                e["error"] = clip("\n".join(out[-20:]) or "exit code %s" % code, 1500)
            return e
        if t == "FileChange":
            changes = it.get("changes") or {}
            if not isinstance(changes, dict) or not changes:
                return None
            path, ch = next(iter(changes.items()))
            ch = ch if isinstance(ch, dict) else {}
            op = str(ch.get("type") or "update")
            if op == "add":
                plus, minus = str(ch.get("content") or "").splitlines(), []
            else:
                plus, minus = patch_lines(str(ch.get("unified_diff") or ch.get("diff") or ""))
            tool = {"add": "Write", "delete": "Delete"}.get(op, "Edit")
            info = file_info(path, self.cwd.replace("file:///", ""), op, plus, minus)
            if len(changes) > 1:
                info["edits"] = len(changes)
            failed = it.get("status") == "failed"
            e = self.base(stamp, event="PostToolUse", status="failed" if failed else "done", tool=tool,
                          detail=short(path), info=info, _kind="patch")
            if failed:
                e["error"] = clip(str(it.get("stderr") or "Patch failed"), 1500)
            return e
        if t == "Extension" and str(it.get("kind", "")).startswith("web"):
            action = it.get("action") or {}
            opening = action.get("type") == "openPage"
            what = action.get("url") if opening else it.get("query")
            return self.base(stamp, event="PostToolUse", status="done",
                             tool="WebFetch" if opening else "WebSearch",
                             detail=short(what or "Web"), _kind="web")
        if t == "McpToolCall":
            name = "mcp__%s__%s" % (it.get("server", "mcp"), it.get("tool", "tool"))
            failed = it.get("status") == "failed"
            return self.base(stamp, event="PostToolUse", status="failed" if failed else "done",
                             tool=name, detail=short(name), _kind="mcp")
        return None


class Watcher:
    def __init__(self, log_file=LOG_FILE):
        self.log_file = log_file
        self.sessions = {}
        self.state = {"files": {}, "saved_at": time.time()}
        try:
            with open(STATE_FILE, encoding="utf-8") as f:
                self.state = json.load(f)
        except (OSError, ValueError):
            pass
        self.since = float(self.state.get("saved_at") or time.time())

    def files(self):
        """Rollout files from the last few days (dated folders, local time)."""
        today = datetime.now()
        found = []
        for back in range(3):
            day = today - timedelta(days=back)
            found += glob.glob(os.path.join(SESSIONS, day.strftime("%Y"), day.strftime("%m"),
                                            day.strftime("%d"), "rollout-*.jsonl"))
        return found

    def poll(self):
        events = []
        offsets = self.state.setdefault("files", {})
        for path in self.files():
            try:
                st = os.stat(path)
            except OSError:
                continue
            if path not in offsets:
                # a session started since the watcher last ran is read from the start;
                # older ones from their end, so old history isn't replayed
                created = self.created_at(path, st)
                offsets[path] = 0 if created >= self.since - 5 else st.st_size
            if offsets[path] and path not in self.sessions:
                # joined mid-way (new to us, or its offset came from the saved state):
                # read its first line so its events still get the session's folder
                self.sessions[path] = self.prime(path)
            if st.st_size <= offsets[path]:
                continue
            sess = self.sessions.setdefault(path, Session(path))
            with open(path, "rb") as f:
                f.seek(offsets[path])
                chunk = f.read()
            end = chunk.rfind(b"\n") + 1   # only whole lines; the rest is still being written
            for raw in chunk[:end].splitlines():
                try:
                    events.extend(sess.feed(json.loads(raw.decode("utf-8", "replace"))))
                except ValueError:
                    continue
            offsets[path] += end
        if events:
            os.makedirs(os.path.dirname(self.log_file), exist_ok=True)
            with open(self.log_file, "a", encoding="utf-8") as f:
                for e in events:
                    f.write(json.dumps(e, ensure_ascii=False) + "\n")
        return events

    @staticmethod
    def created_at(path, st):
        """When a rollout file was created. st_ctime is creation time only on Windows;
        on Linux it changes with every append, so use the session_meta timestamp there."""
        if getattr(st, "st_birthtime", None):
            return st.st_birthtime
        if os.name == "nt":
            return st.st_ctime
        try:
            with open(path, "rb") as f:
                first = json.loads(f.readline().decode("utf-8", "replace"))
            if isinstance(first, dict) and first.get("type") == "session_meta":
                p = first.get("payload") if isinstance(first.get("payload"), dict) else {}
                stamp = p.get("timestamp") or first.get("timestamp")
                if isinstance(stamp, str):
                    return datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()
        except (OSError, ValueError):
            pass
        return 0   # unknown: treat it as old and read from its end, never replay it

    def prime(self, path):
        """A session joined mid-way: read just its first line for the folder."""
        sess = Session(path)
        try:
            with open(path, "rb") as f:
                list(sess.feed(json.loads(f.readline().decode("utf-8", "replace"))))
        except (OSError, ValueError):
            pass
        return sess

    def save(self):
        self.state["saved_at"] = time.time()
        live = set(self.files())
        self.state["files"] = {k: v for k, v in self.state.get("files", {}).items() if k in live}
        try:
            os.makedirs(LOG_DIR, exist_ok=True)
            tmp = STATE_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(self.state, f)
            os.replace(tmp, STATE_FILE)
        except OSError:
            pass

    def run(self, stop=None):
        stop = stop or threading.Event()
        last_save = 0
        while not stop.is_set():
            try:
                if self.poll() or time.time() - last_save > 30:
                    self.save()
                    last_save = time.time()
            except Exception:   # never take the viewer down
                pass
            stop.wait(POLL)
        self.save()


def start_in_background():
    """Used by viewer.py: follow Codex in a daemon thread, if Codex is installed."""
    if not os.path.isdir(os.path.dirname(SESSIONS)):
        return None
    t = threading.Thread(target=Watcher().run, daemon=True, name="codex-watcher")
    t.start()
    return t


if __name__ == "__main__":
    print("Following Codex sessions in", SESSIONS, "(Ctrl+C to stop)")
    try:
        Watcher().run()
    except KeyboardInterrupt:
        pass
