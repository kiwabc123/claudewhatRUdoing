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


def records(path):
    try:
        with path.open(encoding="utf-8", errors="replace") as stream:
            for line in stream:
                try:
                    row = json.loads(line)
                except ValueError:
                    continue
                if isinstance(row, dict) and isinstance(row.get("payload"), dict):
                    yield row, row["payload"]
    except OSError:
        return


def history(path):
    for row, item in records(path):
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


def sessions(cwd=None):
    root = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex") / "sessions"
    for path in root.glob("*/*/*/rollout-*.jsonl"):
        row, meta = next(records(path), ({}, {}))
        if row.get("type") != "session_meta" or not meta.get("cwd"):
            continue
        folder = os.path.normpath(meta["cwd"])
        if cwd and os.path.normcase(folder) != os.path.normcase(os.path.normpath(cwd)):
            continue
        try:
            yield folder, str(uuid.UUID(meta["id"])), path, path.stat().st_mtime
        except (ValueError, KeyError, OSError):
            continue


def listing(cwd=None):
    items, projects = [], {}
    for folder, sid, path, mtime in sessions(cwd):
        if cwd:
            title = next((m["text"][:100] for m in history(path) if m["role"] == "you"), sid)
            items.append(dict(id=sid, title=title, mtime=mtime))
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
            messages = list(history(path))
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
