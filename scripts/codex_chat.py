"""Local Codex CLI chat for the office viewer."""
import json
import os
from pathlib import Path
import queue
import shutil
import subprocess
import threading
import time
import uuid
from datetime import datetime

from log_event import LOG_FILE


def log_stop(session, stopped):
    """A killed Codex never writes task_complete to its rollout, so codex_watcher never
    ends the turn; log the Stop ourselves so the office stops showing Codex at work."""
    entry = {"ts": time.time(), "session": session[:8], "agent": "codex", "source": "codex",
             "event": "Stop", "tool": "", "id": "", "status": "finished", "stopped": stopped,
             "detail": "Stopped from the page" if stopped else "Codex ended without finishing"}
    try:
        os.makedirs(os.path.dirname(LOG_FILE), exist_ok=True)
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except OSError:
        pass


def records(path, head=0, tail=0):
    """Rows of a rollout file: all of it, or only its first `head` / last `tail` bytes
    (rollouts grow to many MB, so the listing and resume read just the part they need)."""
    try:
        with path.open("rb") as f:
            if tail:
                size = f.seek(0, 2)
                f.seek(max(0, size - tail))
                data = f.read()
                if size > tail:
                    data = data.split(b"\n", 1)[-1]   # drop the cut-off first line
                lines = data.splitlines()
            elif head:
                data = f.read(head)
                if len(data) == head:
                    data = data.rsplit(b"\n", 1)[0]   # drop the cut-off last line
                lines = data.splitlines()
            else:
                lines = f
            for line in lines:
                try:
                    row = json.loads(line.decode("utf-8", "replace"))
                except ValueError:
                    continue
                if isinstance(row, dict) and isinstance(row.get("payload"), dict):
                    yield row, row["payload"]
    except OSError:
        return


def history(path, head=0, tail=0):
    for row, item in records(path, head, tail):
        if row["type"] != "response_item" or item.get("type") != "message":
            continue
        role = {"user": "you", "assistant": "codex"}.get(item.get("role"))
        if not role:
            continue
        text = "\n".join(b.get("text", "") for b in item.get("content", [])
                         if b.get("type") in ("input_text", "output_text"))
        if not text or text.startswith(("<environment_context>", "# AGENTS.md instructions", "<permissions instructions>")):
            continue
        try:
            ts = datetime.fromisoformat(row["timestamp"].replace("Z", "+00:00")).timestamp()
        except (KeyError, ValueError):
            ts = path.stat().st_mtime
        yield dict(role=role, text=text, ts=ts)


# A rollout's folder, id and first prompt never change, so each file is read for them once.
# (Plain dict writes are safe across the server's threads.)
_meta, _titles = {}, {}


def _read_meta(path):
    """(folder, session id) from a rollout's first line; False if it isn't a session;
    None if it can't be read yet (e.g. still being created), so it's tried again later."""
    try:
        with path.open("rb") as f:
            row = json.loads(f.readline().decode("utf-8", "replace"))
    except (OSError, ValueError):
        return None
    meta = row.get("payload") if isinstance(row, dict) else None
    if row.get("type") != "session_meta" or not isinstance(meta, dict) or not meta.get("cwd"):
        return False
    try:
        return os.path.normpath(meta["cwd"]), str(uuid.UUID(meta["id"]))
    except (KeyError, ValueError, TypeError, AttributeError):
        return False


def sessions(cwd=None):
    """(folder, id, path, mtime) for each saved Codex chat, newest first."""
    root = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex") / "sessions"
    want = os.path.normcase(os.path.normpath(cwd)) if cwd else None
    found = []
    for path in root.glob("*/*/*/rollout-*.jsonl"):
        key = str(path)
        meta = _meta.get(key)
        if meta is None:
            meta = _read_meta(path)
            if meta is not None:
                _meta[key] = meta
        if not meta:
            continue
        folder, sid = meta
        if want and os.path.normcase(folder) != want:
            continue
        try:
            found.append((folder, sid, path, path.stat().st_mtime))
        except OSError:
            continue
    found.sort(key=lambda s: -s[3])
    return found


def title(path, sid):
    key = str(path)
    if key not in _titles:
        # the first prompt is near the start; don't parse a whole long chat to find it
        text = next((m["text"][:100] for m in history(path, head=512 * 1024) if m["role"] == "you"), None)
        if text is None:
            return sid   # nothing asked yet: look again next time
        _titles[key] = text
    return _titles[key]


def listing(cwd=None):
    items, projects = [], {}
    for folder, sid, path, mtime in sessions(cwd):
        if cwd:
            if len(items) < 30:   # the menu shows recent chats, like Claude's
                items.append(dict(id=sid, title=title(path, sid), mtime=mtime))
        else:
            project = projects.setdefault(folder, dict(cwd=folder, count=0, mtime=0))
            project["count"] += 1
            project["mtime"] = max(project["mtime"], mtime)
    return sorted(items if cwd else projects.values(), key=lambda x: -x["mtime"])


class CodexChat:
    def __init__(self, cwd):
        self.cwd = cwd
        self.lock = threading.Lock()
        self.messages = []
        self.session = self.proc = None
        self.stopped = False

    def snapshot(self, since):
        with self.lock:
            return dict(messages=self.messages[since:], next=len(self.messages), cwd=self.cwd,
                        session=self.session, resumed=bool(self.session or self.messages), busy=bool(self.proc))

    def reset(self, folder=None, sid=None):
        cwd = os.path.abspath(os.path.expanduser(str(folder or self.cwd).strip().strip('"')))
        if not os.path.isdir(cwd):
            return "That folder doesn't exist."
        messages = []
        if sid:
            path = next((p for _, s, p, _ in sessions(cwd) if s == sid), None)
            if not path:
                return "Codex chat not found in this folder."
            # like Claude's resume: only the last few messages, read from the end of the file,
            # so a long chat doesn't flood the page with its whole history
            recent = list(history(path, tail=4 * 1024 * 1024))[-6:]
            messages = [dict(ts=time.time(), role="note",
                             text=f"Continuing “{title(path, sid)}” in {cwd}. Its last few messages "
                                  "are below; anything you send continues this chat.")]
            messages += [dict(m, text=m["text"] if len(m["text"]) <= 4000 else m["text"][:3999] + "…")
                         for m in recent]
        with self.lock:
            if self.proc:
                return "Stop Codex first."
            self.cwd, self.session, self.messages = cwd, sid or None, messages

    def start(self, prompt, mode, images):
        exe = shutil.which("codex")
        if not exe:
            return "Couldn't find codex on PATH."
        if not prompt:
            return "Type something first."
        if mode == "auto":
            # Codex CLI 0.179+: workspace-write sandbox with automatic approval review
            # (it has no --full-auto)
            cmd = [exe, "exec", "--approve-for-me"]
        else:
            sandbox = "workspace-write" if mode == "acceptEdits" else "read-only"
            cmd = [exe, "-a", "never", "exec", "-s", sandbox]
        cmd += ["--json", "--skip-git-repo-check"]
        with self.lock:
            if self.proc:
                return "Codex is still working."
            if self.session:
                cmd += ["resume", self.session]
            for image in images:
                if not image:
                    return "An attached image is missing. Please upload it again."
                cmd += ["--image", image]
            try:
                proc = subprocess.Popen(cmd + ["-"], cwd=self.cwd, stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                        text=True, encoding="utf-8", errors="replace")
            except OSError as exc:
                return f"Couldn't start Codex: {exc}"
            self.proc, self.stopped = proc, False
            self.messages.append(dict(ts=time.time(), role="you", text=prompt))
        if mode == "plan":
            prompt = "Only inspect and propose a plan. Do not make changes.\n\n" + prompt
        threading.Thread(target=self.read, args=(proc, prompt), daemon=True).start()

    def read(self, proc, prompt):
        error, replied, turn_done = "", False, False
        # Read Codex's output in its own thread: a server Codex starts (e.g. another viewer.py)
        # can inherit this pipe and keep it open after Codex exits, so EOF may never come.
        lines = queue.Queue()

        def pump():
            try:
                for out in proc.stdout:
                    lines.put(out)
            except (OSError, ValueError):
                pass
            lines.put(None)

        threading.Thread(target=pump, daemon=True).start()
        try:
            with proc.stdin:
                proc.stdin.write(prompt + "\n")
            exited_at = None
            while True:
                try:
                    line = lines.get(timeout=0.5)
                except queue.Empty:
                    if proc.poll() is None:
                        continue
                    exited_at = exited_at or time.time()
                    if time.time() - exited_at < 2:
                        continue
                    break   # Codex has exited; don't wait on a pipe something else holds open
                if line is None:
                    break
                try:
                    event = json.loads(line)
                except ValueError:
                    if line.strip():
                        error = line.strip()[:1500]
                    continue
                kind, item = event.get("type"), event.get("item") or {}
                with self.lock:
                    if kind == "thread.started":
                        self.session = str(uuid.UUID(event["thread_id"]))
                    elif kind == "item.completed" and item.get("type") == "agent_message":
                        self.messages.append(dict(ts=time.time(), role="codex", text=item["text"]))
                        replied = True
                    elif kind in ("error", "turn.failed"):
                        error = event.get("message") or (event.get("error") or {}).get("message") or "Turn failed."
                    elif kind == "turn.completed":
                        error, turn_done = "", True
                if kind in ("turn.completed", "turn.failed"):
                    break   # the turn is over, whether or not the pipe closes
        except (OSError, ValueError, KeyError, AttributeError) as exc:
            error = str(exc)
        finally:
            try:
                code = proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], capture_output=True) \
                    if os.name == "nt" else proc.kill()
                code = proc.wait()
            # a turn that completed with a reply is a success, even if the process lingered
            # and the kill above gave it a non-zero exit code
            ok = turn_done and replied and not error
            with self.lock:
                if self.stopped:
                    self.messages.append(dict(ts=time.time(), role="note", text="Codex stopped."))
                elif not ok and (code or error or not replied):
                    self.messages.append(dict(ts=time.time(), role="error",
                                              text=error or f"Codex returned no final answer (exit {code})."))
                session, stopped = self.session, self.stopped
                self.proc = None
            if session and (stopped or not turn_done):
                log_stop(session, stopped)

    def stop(self, kill):
        with self.lock:
            if self.proc:
                self.stopped = True
                kill(self.proc)
