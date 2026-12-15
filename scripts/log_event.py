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


def main():
    if os.environ.get("ACTIVITY_FEED_SKIP"):  # the viewer's skill-list probe, not real work
        return
    # Read bytes and decode as UTF-8: on Windows the text stdin defaults to the
    # local code page, which garbles Thai and other non-Latin text.
    data = json.loads(sys.stdin.buffer.read().decode("utf-8", errors="replace"))
    event = data.get("hook_event_name", "")
    tool = data.get("tool_name", "")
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
        elif failed(data.get("tool_response")):
            entry["status"] = "failed"
            entry["error"] = clip(error_text(data.get("tool_response")), 1500)
        else:
            entry["status"] = "done"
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
