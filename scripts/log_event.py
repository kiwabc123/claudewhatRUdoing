#!/usr/bin/env python3
"""Hook script: reads one hook event (JSON on stdin) and appends a short
summary line to ~/.claude/activity-feed/events.jsonl. Never blocks Claude:
any error is swallowed and the script always exits 0 with no output."""
import json
import os
import sys
import time

LOG_DIR = os.path.join(os.path.expanduser("~"), ".claude", "activity-feed")
LOG_FILE = os.path.join(LOG_DIR, "events.jsonl")
MAX_TEXT = 160
MAX_FULL = 4000


def short(text, limit=MAX_TEXT):
    text = " ".join(str(text).split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def clip(text, limit=MAX_FULL):
    text = str(text).strip()
    return text if len(text) <= limit else text[: limit - 1] + "…"


def describe_tool(name, inp):
    """Full, untrimmed description of what the tool was asked to do."""
    if not isinstance(inp, dict):
        return str(inp)
    for key in ("command", "file_path", "notebook_path", "path", "pattern",
                "url", "query", "description", "prompt"):
        if inp.get(key):
            return str(inp[key])
    return json.dumps(inp, ensure_ascii=False)


def error_text(resp):
    if isinstance(resp, str):
        return resp
    if isinstance(resp, dict):
        for key in ("stderr", "error", "message", "stdout", "content"):
            if resp.get(key):
                val = resp[key]
                return val if isinstance(val, str) else json.dumps(val, ensure_ascii=False)
    return ""


def failed(resp):
    if isinstance(resp, dict):
        if resp.get("is_error") or resp.get("error"):
            return True
        if resp.get("success") is False:
            return True
        code = resp.get("exit_code", resp.get("exitCode"))
        if isinstance(code, int) and code != 0:
            return True
    return False


def head(lines, n, width=120):
    return [line[:width] for line in lines[:n]]


def out_tail(resp, n=4):
    """Last few non-empty lines a command printed."""
    text = resp if isinstance(resp, str) else ""
    if isinstance(resp, dict):
        text = "\n".join(str(resp.get(k) or "") for k in ("stdout", "stderr"))
    return head([line for line in text.splitlines() if line.strip()][-n:], n)


def tool_info(tool, inp, data):
    """What the card above Claude shows: the file and changed lines for edits,
    the description, command and folder for commands. Pre-tool only."""
    if not isinstance(inp, dict):
        return None
    out = {}
    cwd = str(data.get("cwd") or "")
    path = inp.get("file_path") or inp.get("notebook_path")
    if path:
        out["path"] = str(path)
        try:
            rel = os.path.relpath(str(path), cwd) if cwd else ""
            if rel and not rel.startswith(".."):
                out["rel"] = rel
        except ValueError:  # different drive on Windows
            pass
    if tool == "Edit":
        old = str(inp.get("old_string", "")).splitlines()
        new = str(inp.get("new_string", "")).splitlines()
        out.update(add=len(new), rm=len(old), minus=head(old, 3), plus=head(new, 5))
    elif tool == "MultiEdit":
        edits = [e for e in inp.get("edits") or [] if isinstance(e, dict)]
        out["edits"] = len(edits)
        out["add"] = sum(len(str(e.get("new_string", "")).splitlines()) for e in edits)
        out["rm"] = sum(len(str(e.get("old_string", "")).splitlines()) for e in edits)
        if edits:
            out["minus"] = head(str(edits[0].get("old_string", "")).splitlines(), 3)
            out["plus"] = head(str(edits[0].get("new_string", "")).splitlines(), 5)
    elif tool == "Write":
        lines = str(inp.get("content", "")).splitlines()
        out.update(add=len(lines), plus=head(lines, 5), new=not os.path.exists(str(path or "")))
    elif tool == "NotebookEdit":
        out["plus"] = head(str(inp.get("new_source", "")).splitlines(), 5)
    elif tool in ("Bash", "PowerShell"):
        out["cmd"] = clip(inp.get("command", ""), 600)
        if inp.get("description"):
            out["desc"] = short(inp["description"], 120)
        if cwd:
            out["cwd"] = cwd
        if inp.get("run_in_background"):
            out["bg"] = True
    return out or None


def main():
    if os.environ.get("ACTIVITY_FEED_SKIP"):  # the viewer's skill-list probe, not real work
        return
    # Read bytes and decode as UTF-8: on Windows the text stdin defaults to the
    # local code page, which garbles Thai and other non-Latin text.
    data = json.loads(sys.stdin.buffer.read().decode("utf-8", errors="replace"))
    event = data.get("hook_event_name", "")
    tool = data.get("tool_name", "")
    # a tool call that errored or was denied: log it as a failed PostToolUse,
    # so the page closes its "Running" row the same way
    failure = event == "PostToolUseFailure"
    if failure:
        event = "PostToolUse"
    entry = {
        "ts": time.time(),
        "session": str(data.get("session_id", ""))[:8],
        "event": event,
        "tool": tool,
        "id": data.get("tool_use_id", ""),
        "source": os.environ.get("ACTIVITY_FEED_SOURCE", "terminal"),
    }
    if event in ("PreToolUse", "PostToolUse"):
        full = describe_tool(tool, data.get("tool_input"))
        entry["detail"] = short(full)
        if len(full) > MAX_TEXT or "\n" in full:
            entry["full"] = clip(full)
        if event == "PreToolUse":
            entry["status"] = "running"
            info = tool_info(tool, data.get("tool_input"), data)
            if info:
                entry["info"] = info
        elif failure:
            entry["status"] = "failed"
            entry["error"] = clip(error_text(data.get("error")) or error_text(data.get("tool_response"))
                                  or ("Interrupted" if data.get("is_interrupt") else "Failed"), 1500)
        elif failed(data.get("tool_response")):
            entry["status"] = "failed"
            entry["error"] = clip(error_text(data.get("tool_response")), 1500)
        else:
            entry["status"] = "done"
        if event == "PostToolUse" and tool in ("Bash", "PowerShell"):
            tail = out_tail(data.get("tool_response"))
            if tail:
                entry["info"] = {"out": tail}
    elif event == "UserPromptSubmit":
        entry["status"] = "prompt"
        entry["detail"] = short(data.get("prompt", ""))
    elif event == "Stop":
        entry["status"] = "finished"
        entry["detail"] = "Claude finished responding"
    else:
        entry["status"] = "info"
        entry["detail"] = event

    os.makedirs(LOG_DIR, exist_ok=True)
    with open(LOG_FILE, "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
    sys.exit(0)
