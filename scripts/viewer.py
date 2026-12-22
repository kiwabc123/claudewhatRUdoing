#!/usr/bin/env python3
"""Serves the live activity feed at http://localhost:8765 (local only).
The page can also send prompts to Claude, which runs in the background as
`claude -p` in the folder given by --cwd (default: where you start this).
Run:  python3 viewer.py        (optional: --port 9000 --cwd ~/my-project)"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
import codex_chat
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from datetime import datetime
from urllib.parse import urlparse, parse_qs, unquote

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN_ROOT = os.path.normpath(os.path.join(HERE, ".."))
# the page, built from web/ (React + Vite) into viewer/dist
DIST = os.path.join(PLUGIN_ROOT, "viewer", "dist")
PAGE = os.path.join(DIST, "index.html")
# its scripts and styles in /assets/, and the mascot models at the top
# (plain names only, so no path can escape the folder)
STATIC_PATH = re.compile(r"^/(assets/[A-Za-z0-9_.-]+\.(js|css)|[A-Za-z0-9_-]+\.stl)$")
STATIC_TYPES = {"js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "stl": "model/stl"}
LOG_FILE = os.path.join(os.path.expanduser("~"), ".claude", "activity-feed", "events.jsonl")
MODES = {"default", "acceptEdits", "auto", "plan"}
# Claude Code saves each session as ~/.claude/projects/<folder, non-alphanumerics as "-">/<id>.jsonl
PROJECTS_DIR = os.path.join(os.path.expanduser("~"), ".claude", "projects")
SESSION_ID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
# Images dropped on the page are saved here as image-<n>.<ext>, and Claude is given read access
IMAGES_DIR = os.path.join(os.path.expanduser("~"), ".claude", "activity-feed", "images")
MAX_IMAGE = 20 * 1024 * 1024
IMAGE_FILE = re.compile(r"^image-(\d+)\.(png|jpg|gif|webp)$")
# "[Image 3: name.png]" in a prompt; no "#", so it never matches Claude Code's own "[Image #1]"
IMAGE_LABEL = re.compile(r"\[Image (\d+)(?::[^\]\n]*)?\]")

chat = []  # messages for the page's chat panel: {ts, role, text}
run = {"proc": None, "session": None, "stopped": False, "cwd": os.getcwd()}
lock = threading.Lock()


def read_events(since):
    if not os.path.exists(LOG_FILE):
        return [], 0
    with open(LOG_FILE, "rb") as f:
        data = f.read()
    # only whole lines: a last line without "\n" is still being written, and is read next poll
    data = data[:data.rfind(b"\n") + 1]
    lines = data.decode("utf-8", "replace").split("\n")[:-1]
    events = []
    for line in lines[since:]:
        try:
            events.append(json.loads(line))
        except ValueError:
            pass
    return events, len(lines)


def say(role, text):
    with lock:
        chat.append({"ts": time.time(), "role": role, "text": text})


def read_claude(proc, prompt):
    """Send the prompt on stdin, then turn Claude's stream-json output into chat messages."""
    try:
        proc.stdin.write(prompt)
        proc.stdin.close()
    except OSError:
        pass
    got_result, other = False, []
    try:
        for line in proc.stdout:
            try:
                msg = json.loads(line)
            except ValueError:
                if line.strip():
                    other.append(line.strip())
                continue
            if not isinstance(msg, dict):
                continue
            try:
                got_result = handle_claude_message(msg) or got_result
            except Exception as exc:  # one odd message mustn't end the chat
                other.append(f"Couldn't read a message from Claude: {exc!r}")
    except (OSError, ValueError) as exc:
        other.append(f"Lost Claude's output: {exc}")
    finally:
        try:
            code = proc.wait()
            if run["session"]:
                # A killed run never sends Claude's Stop hook; log one so the page stops showing "Working"
                log_finish(run["session"], run["stopped"])
            if run["stopped"]:
                say("note", "Stopped.")
            elif not got_result:
                say("error", "\n".join(other[-10:]) or f"claude exited with code {code}")
        finally:
            with lock:
                run["proc"] = None


def handle_claude_message(msg):
    """Act on one stream-json message. Returns True for the final result message."""
    if isinstance(msg.get("session_id"), str) and msg["session_id"]:
        run["session"] = msg["session_id"]
    kind = msg.get("type")
    if kind == "system" and msg.get("subtype") == "init":
        skills_cache[run["cwd"]] = describe_commands(msg)
    elif kind == "assistant" and not msg.get("parent_tool_use_id"):
        content = (msg.get("message") or {}).get("content") or []
        for block in content if isinstance(content, list) else []:
            text = block.get("text") if isinstance(block, dict) and block.get("type") == "text" else None
            if isinstance(text, str) and text.strip():
                say("claude", text.strip())
    elif kind == "result":
        if msg.get("is_error"):
            say("error", str(msg.get("result") or msg.get("subtype") or "Claude stopped with an error"))
        denied = sorted({str(d.get("tool_name", "?")) for d in msg.get("permission_denials") or []
                         if isinstance(d, dict)})
        if denied:
            say("note", "Skipped because they need your approval: " + ", ".join(denied)
                + ". Pick a mode that allows them and ask again.")
        return True
    return False


def log_finish(session, stopped):
    entry = {"ts": time.time(), "session": session[:8], "event": "Stop", "tool": "", "id": "",
             "source": "page", "status": "finished", "stopped": stopped,
             "detail": "Stopped from the page" if stopped else "Claude finished responding"}
    try:
        os.makedirs(os.path.dirname(LOG_FILE), exist_ok=True)
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry) + "\n")
    except OSError:
        pass


def image_kind(data):
    """File extension from the image's first bytes, or None if it isn't a supported image."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def image_path(n):
    try:
        names = os.listdir(IMAGES_DIR)
    except OSError:
        return None
    for name in names:
        m = IMAGE_FILE.match(name)
        if m and int(m.group(1)) == n:
            return os.path.join(IMAGES_DIR, name)
    return None


def save_image(data, filename):
    kind = image_kind(data)
    if not kind:
        return None, "That file isn't a PNG, JPEG, GIF or WebP image."
    with lock:
        os.makedirs(IMAGES_DIR, exist_ok=True)
        taken = [int(m.group(1)) for m in map(IMAGE_FILE.match, os.listdir(IMAGES_DIR)) if m]
        n = max(taken, default=0) + 1
        path = os.path.join(IMAGES_DIR, f"image-{n}.{kind}")
        with open(path, "wb") as f:
            f.write(data)
    # keep the label readable: the original name without brackets or newlines, shortened
    name = re.sub(r"[\[\]\r\n]", "", os.path.basename(filename or "")).strip() or f"image-{n}.{kind}"
    if len(name) > 40:
        name = name[:28] + "…" + name[-11:]
    return {"n": n, "label": f"[Image {n}: {name}]", "url": f"/image/{n}", "path": path}, None


def with_image_paths(prompt):
    """Tell Claude where each image the prompt mentions is saved, so it can open it."""
    lines, seen = [], set()
    for m in IMAGE_LABEL.finditer(prompt):
        n = int(m.group(1))
        path = image_path(n)
        if path and n not in seen:
            seen.add(n)
            lines.append(f"[Image {n}] is the file {path}")
    if not lines:
        return prompt
    return prompt + "\n\n(Images I referenced. Open each with the Read tool:\n" + "\n".join(lines) + ")"


def start_claude(prompt, mode):
    exe = shutil.which("claude")
    if not exe:
        return "Couldn't find the claude command on PATH."
    cmd = [exe, "-p", "--output-format", "stream-json", "--verbose", "--plugin-dir", PLUGIN_ROOT,
           "--add-dir", IMAGES_DIR]
    os.makedirs(IMAGES_DIR, exist_ok=True)
    if mode != "default":
        cmd += ["--permission-mode", mode]
    with lock:
        if run["proc"]:
            return "Claude is still working on the last request."
        if run["session"]:
            cmd += ["--resume", run["session"]]
        try:
            # the prompt goes in on stdin, never on the command line
            # ACTIVITY_FEED_SOURCE lets the log show these runs as "chat box"
            proc = subprocess.Popen(cmd, cwd=run["cwd"], stdin=subprocess.PIPE,
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                    text=True, encoding="utf-8", errors="replace",
                                    env={**os.environ, "ACTIVITY_FEED_SOURCE": "page"})
        except OSError as e:
            return f"Couldn't start claude: {e}"
        run["proc"], run["stopped"] = proc, False
        chat.append({"ts": time.time(), "role": "you", "text": prompt})
    threading.Thread(target=read_claude, args=(proc, with_image_paths(prompt)), daemon=True).start()
    return None


def kill_tree(proc):
    if os.name == "nt":  # claude is a .cmd wrapper on Windows; kill the whole tree
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], capture_output=True)
    else:
        proc.terminate()


def stop_claude():
    proc = run["proc"]
    if not proc:
        return
    run["stopped"] = True
    kill_tree(proc)


# ---------- skills and commands for the chat box's "/" menu ----------
skills_cache = {}  # folder -> [{name, description}]
probing = set()
# Claude's own session commands are left out of the menu, except these that do real work
USEFUL_BUILTINS = {"init": "Create a CLAUDE.md file that documents this project",
                   "security-review": "Review the pending changes on this branch for security issues"}


def frontmatter_field(path, field="description"):
    """Read one short field from a skill or command file."""
    try:
        with open(path, encoding="utf-8-sig", errors="replace") as f:
            lines = f.read(16384).split("\n")
    except OSError:
        return ""
    if not lines or lines[0].strip() != "---":
        return ""
    for i, line in enumerate(lines[1:], 1):
        if line.strip() == "---":
            break
        if line.startswith(field + ":"):
            value = line[len(field) + 1:].strip()
            if value in ("", ">", "|", ">-", "|-"):  # folded over the following indented lines
                more = []
                for nxt in lines[i + 1:]:
                    if not nxt.startswith((" ", "\t")):
                        break
                    more.append(nxt.strip())
                value = " ".join(more)
            value = value.strip().strip("\"'")
            return value if len(value) <= 160 else value[:159] + "…"
    return ""


def command_file(name, cwd, plugins):
    home = os.path.join(os.path.expanduser("~"), ".claude")
    plugin, _, short_name = name.rpartition(":")
    if plugin:
        base = plugins.get(plugin)
        if not base or base == "builtin":
            return None
        candidates = [os.path.join(base, "skills", short_name, "SKILL.md"),
                      os.path.join(base, "commands", short_name + ".md")]
    else:
        roots = (os.path.join(cwd, ".claude"), home)
        candidates = [os.path.join(r, "skills", name, "SKILL.md") for r in roots] + \
                     [os.path.join(r, "commands", name + ".md") for r in roots]
    return next((p for p in candidates if os.path.isfile(p)), None)


def describe_commands(init):
    """Skills and custom commands from Claude's start-up message, with their descriptions."""
    def names(key):
        value = init.get(key) or []
        return [n for n in value if isinstance(n, str)] if isinstance(value, list) else []

    plugins = {p.get("name"): p.get("path") for p in init.get("plugins") or [] if isinstance(p, dict)}
    cwd = init.get("cwd") if isinstance(init.get("cwd"), str) and init.get("cwd") else run["cwd"]
    skills = names("skills")
    terminal_only = set(names("terminal_slash_commands"))
    others = [c for c in names("slash_commands") if c not in skills and c not in terminal_only]
    out = []
    for name in skills + others:
        path = command_file(name, cwd, plugins)
        if name in skills or path or name in USEFUL_BUILTINS:
            desc = frontmatter_field(path) if path else USEFUL_BUILTINS.get(name, "")
            out.append({"name": name, "description": desc})
    return out


def codex_skills(cwd):
    """Prefer the nearest project skill when names overlap."""
    project = Path(cwd).absolute()
    roots = []
    for folder in (project, *project.parents):
        roots.append(folder / ".agents" / "skills")
        if (folder / ".git").exists():
            break
    home = Path.home()
    local = Path(os.environ.get("CODEX_HOME") or home / ".codex") / "skills"
    roots.extend([home / ".agents" / "skills", local, local / ".system"])
    found = {}
    for root in dict.fromkeys(roots):
        try:
            files = sorted(root.glob("*/SKILL.md"))
        except OSError:
            continue
        for path in files:
            if not path.is_file():
                continue
            name = frontmatter_field(path, "name")
            if re.fullmatch(r"[\w.-]+", name) and name not in found:
                found[name] = dict(name=name, description=frontmatter_field(path))
    return list(found.values())


def probe_skills(cwd):
    """Start Claude just long enough to read its skill list, which it prints before calling the model."""
    exe = shutil.which("claude")
    if not exe or cwd in probing:
        return
    probing.add(cwd)
    try:
        proc = subprocess.Popen(
            [exe, "-p", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--max-turns", "1"],
            cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            text=True, encoding="utf-8", errors="replace", env={**os.environ, "ACTIVITY_FEED_SKIP": "1"})
        try:
            proc.stdin.write("hi")
            proc.stdin.close()
            for line in proc.stdout:
                try:
                    msg = json.loads(line)
                except ValueError:
                    continue
                if isinstance(msg, dict) and msg.get("subtype") == "init":
                    skills_cache[cwd] = describe_commands(msg)
                    break
        finally:
            kill_tree(proc)
    except OSError:
        pass
    finally:
        probing.discard(cwd)


def prefetch_skills(cwd):
    if cwd not in skills_cache and cwd not in probing:
        threading.Thread(target=probe_skills, args=(cwd,), daemon=True).start()


def new_chat():
    with lock:
        if run["proc"]:
            return "Stop Claude first."
        run["session"] = None
        chat.clear()
    return None


def set_cwd(path):
    path = os.path.abspath(os.path.expanduser(str(path).strip().strip('"')))
    if not os.path.isdir(path):
        return f"That folder doesn't exist: {path}"
    with lock:
        if run["proc"]:
            return "Stop Claude before changing the folder."
        run["cwd"], run["session"] = path, None
        chat.clear()
        chat.append({"ts": time.time(), "role": "note",
                     "text": f"Claude now works in {path}. This is a new chat."})
    return None


def read_lines(path, head=0, tail=0):
    """Parsed JSON lines from the start or the end of a session file (these can be huge)."""
    with open(path, "rb") as f:
        if tail:
            size = f.seek(0, 2)
            f.seek(max(0, size - tail))
            data = f.read()
            if size > tail:
                data = data.split(b"\n", 1)[-1]  # drop the cut-off first line
        else:
            data = f.read(head)
            if len(data) == head:
                data = data.rsplit(b"\n", 1)[0]  # drop the cut-off last line
    out = []
    for line in data.decode("utf-8", "replace").splitlines():
        try:
            d = json.loads(line)
        except ValueError:
            continue
        if isinstance(d, dict):
            out.append(d)
    return out


def message_text(d):
    """Plain text of a user or Claude message; '' for tool calls, tool results and system notes."""
    if d.get("type") not in ("user", "assistant") or d.get("isMeta") or d.get("isSidechain"):
        return ""
    c = (d.get("message") or {}).get("content")
    if isinstance(c, list):
        c = "\n".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
    c = c.strip() if isinstance(c, str) else ""
    if c.startswith(("<command-", "<local-command", "<system-reminder", "[Request interrupted",
                     "This session is being continued")):
        return ""
    return c


def message_ts(d):
    try:
        return datetime.fromisoformat(d["timestamp"].replace("Z", "+00:00")).timestamp()
    except (KeyError, TypeError, ValueError):
        return time.time()


def session_info(path):
    head, tail = read_lines(path, head=128 * 1024), read_lines(path, tail=64 * 1024)
    title = next((d["aiTitle"] for d in reversed(head + tail) if d.get("aiTitle")), "")
    title = title or next((t for d in head if d.get("type") == "user" and (t := message_text(d))), "")
    return {"id": os.path.basename(path)[:-6], "title": " ".join(title.split())[:90],
            "mtime": os.path.getmtime(path)}


CWD_FIELD = re.compile(rb'"cwd":\s*("(?:[^"\\]|\\.)*")')


def find_cwd(files):
    """The folder a project's sessions ran in. It can sit over 1MB into a file, so scan raw bytes."""
    for path in files[:5]:
        with open(path, "rb") as f:
            m = CWD_FIELD.search(f.read(4 * 1024 * 1024))
        if m:
            try:
                return json.loads(m.group(1))
            except ValueError:
                pass
    return ""


def session_files(folder):
    try:
        names = os.listdir(folder)
    except OSError:
        return []
    files = [os.path.join(folder, n) for n in names if n.endswith(".jsonl") and SESSION_ID.match(n[:-6])]
    return sorted(files, key=os.path.getmtime, reverse=True)


def list_projects():
    """Folders Claude Code has been used in, most recent first."""
    out = []
    try:
        folders = [os.path.join(PROJECTS_DIR, n) for n in os.listdir(PROJECTS_DIR)]
    except OSError:
        return out
    for folder in folders:
        files = session_files(folder)
        if not files:
            continue
        cwd = find_cwd(files)
        if cwd and os.path.isdir(cwd):
            out.append({"cwd": cwd, "mtime": os.path.getmtime(files[0]), "count": len(files)})
    return sorted(out, key=lambda p: p["mtime"], reverse=True)


def project_folder(cwd):
    name = re.sub(r"[^A-Za-z0-9]", "-", cwd)
    if os.path.isdir(os.path.join(PROJECTS_DIR, name)):
        return os.path.join(PROJECTS_DIR, name)
    try:  # Windows paths are case-insensitive
        return next((os.path.join(PROJECTS_DIR, n) for n in os.listdir(PROJECTS_DIR) if n.lower() == name.lower()), None)
    except OSError:
        return None


def list_sessions(cwd):
    folder = project_folder(os.path.abspath(os.path.expanduser(cwd.strip().strip('"'))))
    # chats with no messages are stubs left when a chat moved to a new session
    infos = (session_info(f) for f in session_files(folder)[:40]) if folder else ()
    return [s for s in infos if s["title"]][:30]


def resume_session(path, session):
    """Point the chat box at an existing Claude session and show its last few messages."""
    cwd = os.path.abspath(os.path.expanduser(str(path).strip().strip('"')))
    if not os.path.isdir(cwd):
        return f"That folder doesn't exist: {cwd}"
    session = str(session)
    folder = project_folder(cwd)
    file = os.path.join(folder, session + ".jsonl") if folder and SESSION_ID.match(session) else ""
    if not os.path.isfile(file):
        return "Couldn't find that chat in this folder. Pick one from the list."
    info = session_info(file)
    # files also hold large API-request records, so read well back to find the last few messages
    recent = [(d, t) for d in read_lines(file, tail=4 * 1024 * 1024) if (t := message_text(d))][-6:]
    with lock:
        if run["proc"]:
            return "Stop Claude before switching chats."
        run["cwd"], run["session"] = cwd, session
        chat.clear()
        chat.append({"ts": time.time(), "role": "note",
                     "text": f"Continuing “{info['title']}” in {cwd}. "
                             "Its last few messages are below; anything you send continues this chat."})
        for d, text in recent:
            chat.append({"ts": message_ts(d), "role": "claude" if d["type"] == "assistant" else "you",
                         "text": text if len(text) <= 4000 else text[:3999] + "…"})
    return None


def agent_status(busy, messages):
    """Report the latest viewer run without sending chat text to the event feed."""
    result = {"busy": busy}
    if busy:
        return result
    for message in reversed(messages):
        role = message.get("role")
        if role not in ("error", "note"):
            break
        text = message.get("text", "")
        if role == "error" and re.search(
                r"rate[_ -]?limit|usage[_ -]?limit|quota exceeded|hit your .*limit|too many requests|\b429\b",
                text, re.I):
            return dict(result, issue="Rate limited", ts=message.get("ts"))
        if re.search(r"need your approval|approval required|permission denied|approval request failed", text, re.I):
            result.update(issue="Blocked", ts=message.get("ts"))
        elif role == "error" and "issue" not in result:
            result.update(issue="Error", ts=message.get("ts"))
    return result


def since_param(url):
    try:
        return max(0, int(parse_qs(url.query).get("since", ["0"])[0]))
    except ValueError:
        return 0


def saved_chats():
    for cwd, sid, path, stamp in codex_chat.sessions():
        yield stamp, "codex", sid, cwd, path
    for project in list_projects():
        cwd = project["cwd"]
        folder = project_folder(cwd)
        for path in session_files(folder) if folder else ():
            yield os.path.getmtime(path), "claude", os.path.basename(path)[:-6], cwd, path


def recent_usage():
    """Use bounded tails so opening the monitor doesn't parse whole session files."""
    result = {}
    for stamp, agent, sid, cwd, path in sorted(saved_chats(), reverse=True):
        if agent in result:
            continue
        result[agent] = dict(session=sid, mtime=stamp)
        try:
            rows = read_lines(path, tail=512 * 1024)
        except OSError:
            continue
        def part(d, key):   # log records vary in shape; anything that isn't an object counts as missing
            value = d.get(key) if isinstance(d, dict) else None
            return value if isinstance(value, dict) else {}
        for row in reversed(rows):
            if agent == "codex":
                payload = part(row, "payload")
                if payload.get("type") != "token_count":
                    continue
                usage = part(part(payload, "info"), "last_token_usage")
                limit = part(part(payload, "rate_limits"), "primary")
                if limit and "percent" not in result[agent]:
                    result[agent].update(percent=limit.get("used_percent"), reset=limit.get("resets_at"))
            else:
                usage = part(part(row, "message"), "usage")
            if usage:
                result[agent].update(input=usage.get("input_tokens"), output=usage.get("output_tokens"))
                break
        if len(result) == 2:
            break
    return result


def transcript(agent, path):
    if agent == "codex":
        yield from codex_chat.history(path)
        return
    with open(path, encoding="utf-8", errors="replace") as stream:
        for line in stream:
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if not isinstance(row, dict):
                continue
            text = message_text(row)
            raw = (row.get("message") or {}).get("content") if row.get("type") == "user" else None
            if isinstance(raw, str) and raw.startswith("<command-message>"):
                text = raw
            if isinstance(raw, str) and raw.startswith("<task-notification>"):
                text = re.sub(r"<output-file>.*?</output-file>", "", raw, flags=re.S)
            if text:
                yield dict(role="you" if row["type"] == "user" else agent, text=text)


def search_chats(query, offset):
    needle = query.strip().casefold()
    chats = sorted(saved_chats(), reverse=True)
    results = []
    for stamp, agent, sid, cwd, path in chats[offset:offset + 20]:
        match = needle in f"{agent} {cwd} {sid}".casefold()
        excerpt = ""
        recent = []
        try:
            for msg in transcript(agent, path):
                text = msg["text"]
                pos = text.casefold().find(needle)
                if pos >= 0 and not match:
                    match = True
                    excerpt = text[max(0, pos - 50):pos + 140]
                if not excerpt:
                    excerpt = text[:180]
                recent.append(msg["role"] + ": " + text[:1600])
                recent = recent[-6:]
        except OSError:
            continue
        if match and recent:
            results.append(dict(agent=agent, session=sid, path=cwd, excerpt=excerpt,
                                recent=recent, mtime=stamp))
    return dict(results=results, more=offset + 20 < len(chats))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, code, body, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def is_local(self, check_origin):
        """Blocks other websites (and DNS rebinding) from using this server,
        since /ask can make Claude act on your files."""
        hosts = {f"localhost:{self.server.server_port}", f"127.0.0.1:{self.server.server_port}"}
        if self.headers.get("Host", "") not in hosts:
            return False
        origin = self.headers.get("Origin")
        return not (check_origin and origin and origin not in {"http://" + h for h in hosts})

    def do_GET(self):
        if not self.is_local(False):
            return self.send(403, b"forbidden", "text/plain")
        url = urlparse(self.path)
        if url.path == "/":
            if not os.path.isfile(PAGE):
                return self.send(500, b"The page isn't built: run `npm install` and `npm run build` in web/.",
                                 "text/plain; charset=utf-8")
            with open(PAGE, "rb") as f:
                self.send(200, f.read(), "text/html; charset=utf-8")
        elif STATIC_PATH.match(url.path):
            path = os.path.join(DIST, *url.path.lstrip("/").split("/"))
            if not os.path.isfile(path):
                return self.send(404, b"not found", "text/plain")
            with open(path, "rb") as f:
                self.send(200, f.read(), STATIC_TYPES[url.path.rsplit(".", 1)[1]])
        elif url.path.startswith("/image/") and url.path[7:].isdigit():
            path = image_path(int(url.path[7:]))
            if not path:
                return self.send(404, b"not found", "text/plain")
            ext = path.rsplit(".", 1)[1]
            with open(path, "rb") as f:
                self.send(200, f.read(), "image/jpeg" if ext == "jpg" else "image/" + ext)
        elif url.path == "/workspace/usage":
            try:
                data = recent_usage()
            except Exception as e:   # report it to the page instead of dropping the connection
                data = {"error": f"{type(e).__name__}: {e}"}
            self.send(200, json.dumps(data).encode(), "application/json")
        elif url.path == "/workspace":
            params = parse_qs(url.query)
            offset = params.get("offset", ["0"])[0]
            if not re.fullmatch(r"[0-9]{1,8}", offset):
                return self.send(400, b"{}", "application/json")
            data = search_chats(params.get("q", [""])[0], int(offset))
            self.send(200, json.dumps(data).encode(), "application/json")
        elif url.path == "/events":
            events, total = read_events(since_param(url))
            with lock:
                claude_status = agent_status(run["proc"] is not None, chat[-2:])
            snapshot = codex.snapshot(-2)
            agents = {"claude": claude_status,
                      "codex": agent_status(snapshot["busy"], snapshot["messages"])}
            body = json.dumps({"events": events, "next": total, "agents": agents}).encode()
            self.send(200, body, "application/json")
        elif url.path == "/codex/skills":
            cwd = codex.cwd
            data = dict(cwd=cwd, ready=True, skills=codex_skills(cwd))
            self.send(200, json.dumps(data).encode(), "application/json")
        elif url.path == "/codex/chat":
            data = codex.snapshot(since_param(url))
            self.send(200, json.dumps(data).encode(), "application/json")
        elif url.path in ("/codex/projects", "/codex/sessions"):
            key = url.path.split("/")[-1]
            folder = parse_qs(url.query).get("cwd", [""])[0] if key == "sessions" else None
            data = codex_chat.listing(folder) if folder != "" else []
            self.send(200, json.dumps({key: data}).encode(), "application/json")
        elif url.path == "/chat":
            with lock:
                body = json.dumps({"messages": chat[since_param(url):], "next": len(chat),
                                   "busy": run["proc"] is not None,
                                   "resumed": bool(run["session"]), "session": run["session"],
                                   "cwd": run["cwd"]})
            self.send(200, body.encode(), "application/json")
        elif url.path == "/skills":
            cwd = run["cwd"]
            prefetch_skills(cwd)
            body = {"skills": skills_cache.get(cwd, []), "ready": cwd in skills_cache, "cwd": cwd}
            self.send(200, json.dumps(body).encode(), "application/json")
        elif url.path == "/projects":
            self.send(200, json.dumps({"projects": list_projects()}).encode(), "application/json")
        elif url.path == "/sessions":
            cwd = parse_qs(url.query).get("cwd", [""])[0]
            self.send(200, json.dumps({"sessions": list_sessions(cwd)}).encode(), "application/json")
        else:
            self.send(404, b"not found", "text/plain")

    def do_POST(self):
        if not self.is_local(True):
            return self.send(403, b"forbidden", "text/plain")
        url = urlparse(self.path)
        if url.path == "/image":  # raw image bytes, the original file name in X-Filename
            try:
                size = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                size = 0
            if not 0 < size <= MAX_IMAGE:
                return self.send(413, b'{"error": "Images can be up to 20 MB."}', "application/json")
            image, err = save_image(self.rfile.read(size), unquote(self.headers.get("X-Filename", "")))
            return self.send(400 if err else 200, json.dumps(image or {"error": err}).encode(), "application/json")
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        except ValueError:
            body = None
        if not isinstance(body, dict):
            return self.send(400, b'{"error": "Bad request."}', "application/json")
        if url.path == "/pick-folder":
            # Isolate Tk from the HTTP worker threads.
            picker = """
import json, os, sys, tkinter as tk
from tkinter import filedialog
root = tk.Tk()
root.withdraw()
root.attributes("-topmost", True)
cwd = sys.argv[1]
path = filedialog.askdirectory(parent=root, title="Select folder", mustexist=True,
                               initialdir=cwd if os.path.isdir(cwd) else os.getcwd())
print(json.dumps({"path": os.path.normpath(path) if path else ""}))
"""
            try:
                result = subprocess.check_output([sys.executable, "-c", picker, str(body.get("cwd", ""))])
            except (OSError, ValueError, subprocess.CalledProcessError):
                return self.send(500, b'{"error":"Folder picker unavailable"}', "application/json")
            return self.send(200, result, "application/json")
        if url.path == "/codex/ask":
            prompt = str(body.get("prompt", "")).strip()
            images = [image_path(int(n)) for n in dict.fromkeys(IMAGE_LABEL.findall(prompt))]
            err = codex.start(prompt, body.get("mode"), images)
        elif url.path == "/codex/stop":
            err = codex.stop(kill_tree)
        elif url.path == "/codex/new":
            err = codex.reset()
        elif url.path in ("/codex/cwd", "/codex/resume"):
            err = codex.reset(body.get("path"), body.get("session"))
        elif url.path == "/ask":
            prompt = str(body.get("prompt", "")).strip()
            mode = body.get("mode") if body.get("mode") in MODES else "default"
            err = start_claude(prompt, mode) if prompt else "Type something first."
        elif url.path == "/stop":
            err = stop_claude()
        elif url.path == "/new":
            err = new_chat()
        elif url.path == "/cwd":
            err = set_cwd(body.get("path", ""))
        elif url.path == "/resume":
            err = resume_session(body.get("path", ""), body.get("session", ""))
        elif url.path == "/clear":
            if os.path.exists(LOG_FILE):
                open(LOG_FILE, "w").close()
            err = None
        else:
            return self.send(404, b"not found", "text/plain")
        self.send(409 if err else 200, json.dumps({"error": err}).encode(), "application/json")


class ViewerServer(ThreadingHTTPServer):
    # On Windows SO_REUSEADDR lets multiple viewers serve the same port,
    # leaving browsers connected to stale handlers after an update.
    allow_reuse_address = os.name != "nt"


def main():
    global codex
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--cwd", default=os.getcwd(), help="folder Claude works in when you ask from the page")
    ap.add_argument("--no-open", action="store_true")
    ap.add_argument("--no-codex", action="store_true", help="don't follow Codex sessions")
    args = ap.parse_args()
    run["cwd"] = os.path.abspath(os.path.expanduser(args.cwd))
    codex = codex_chat.CodexChat(run["cwd"])
    server = ViewerServer(("127.0.0.1", args.port), Handler)
    url = f"http://localhost:{args.port}"
    print(f"Activity feed: {url}  (Ctrl+C to stop)")
    print(f"Claude and Codex chats start in: {run['cwd']}")
    prefetch_skills(run["cwd"])  # so the chat box's "/" menu is ready when you first need it
    if not args.no_codex:
        try:
            from codex_watcher import start_in_background, SESSIONS
            if start_in_background():
                print(f"Following Codex sessions in: {SESSIONS}")
        except Exception as exc:  # the office still works for Claude without it
            print(f"Codex watcher not started: {exc}")
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        stop_claude()
        codex.stop(kill_tree)


if __name__ == "__main__":
    main()
