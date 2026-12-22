// The message box: the "/" menu of skills and commands, the permission mode, Send / Stop /
// New chat, and images. Enter sends; Shift+Enter is a new line.
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { apiFor, getChat, post, send, setDraft, setMode, useChat, type Mode } from '../chat';
import type { AgentId } from '../store';
import { CHAT_TEXT, MODE_HELP } from './chatText';
import { ImageDrop, type Images } from './Images';

const MODES: [Mode, string][] = [['default', ''], ['acceptEdits', 'Allow edits'], ['auto', 'Auto'], ['plan', 'Plan only']];

export function AskForm({ images }: { images: Images }) {
  const agent = useChat(s => s.agent), draft = useChat(s => s.draft), mode = useChat(s => s.mode);
  const busy = useChat(s => s.busy), resumed = useChat(s => s.resumed), cwd = useChat(s => s.cwd);
  const text = CHAT_TEXT[agent];
  const form = useRef<HTMLFormElement>(null), prompt = useRef<HTMLTextAreaElement>(null);
  const menu = useCommandMenu(agent, cwd, form, prompt);

  // pasting a screenshot adds it and puts its label where you pasted
  async function paste(ev: ClipboardEvent<HTMLTextAreaElement>) {
    const files = [...(ev.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    ev.preventDefault();
    const ta = ev.currentTarget, at = ta.selectionStart, end = ta.selectionEnd;
    const labels = (await images.add(files)).filter(Boolean);
    if (!labels.length) return;
    const v = getChat().draft, added = labels.join(' ');
    flushSync(() => setDraft(v.slice(0, at) + added + v.slice(end)));
    ta.selectionStart = ta.selectionEnd = at + added.length;
    ta.focus();
  }

  return (
    <form id="ask" ref={form} onSubmit={e => { e.preventDefault(); send(); }}>
      {menu.element}
      <textarea id="prompt" ref={prompt} rows={1} aria-label={text.promptLabel} aria-controls="cmdmenu"
                aria-expanded={menu.open} aria-autocomplete="list" aria-activedescendant={menu.activeId}
                placeholder={text.prompt} value={draft}
                onChange={e => { setDraft(e.target.value); menu.update(e.target.value, true); }}
                onKeyDown={menu.keyDown} onBlur={menu.blur} onPaste={paste} />
      <span className="keys">Enter to send · Shift+Enter for a new line</span>
      <select id="mode" aria-label={text.modeLabel} title={MODE_HELP[agent][mode]} value={mode}
              onChange={e => setMode(e.target.value as Mode)}>
        {MODES.map(([value, label]) => <option key={value} value={value}>{label || text.defaultMode}</option>)}
      </select>
      <button className="primary" id="send" disabled={busy}>Send</button>
      <button type="button" id="stop" hidden={!busy} onClick={() => post('/stop')}>Stop</button>
      <button type="button" id="newchat" disabled={busy || !resumed} onClick={() => post('/new')}>New chat</button>
      <ImageDrop images={images} hint={text.dropHint} />
    </form>
  );
}

// ---------- the "/" menu ----------
interface Skill { name: string; description: string; mode?: Mode }
interface MenuView { note: string; matches: Skill[]; active: number }

const CODEX_MODES: Skill[] = [
  { name: 'plan', mode: 'plan', description: 'Switch to Plan only' },
  { name: 'read-only', mode: 'default', description: 'Switch to Read only' },
];

function useCommandMenu(agent: AgentId, cwd: string,
                        form: RefObject<HTMLFormElement | null>, prompt: RefObject<HTMLTextAreaElement | null>) {
  const [view, setView] = useState<MenuView | null>(null);
  const menuEl = useRef<HTMLUListElement>(null);
  // what the async skill lookup needs to see as it is now, not as it was when it started
  const live = useRef({ agent, cwd, view });
  live.current = { agent, cwd, view };
  const skills = useRef<{ list: Skill[] | null; cwd: string; loading: boolean; failed: boolean; generation: number; timer: number }>(
    { list: null, cwd: '', loading: false, failed: false, generation: 0, timer: 0 });
  const isCodex = agent === 'codex';

  function close() {
    const s = skills.current;
    s.generation++;
    clearTimeout(s.timer);
    s.loading = s.failed = false;
    s.list = null;
    setView(null);
  }

  async function load(id: number) {
    const s = skills.current;
    s.loading = true;
    try {
      const response = await fetch(apiFor(live.current.agent) + '/skills', { cache: 'no-store' });
      if (!response.ok) throw new Error('Skill lookup failed');
      const d = await response.json();
      if (id !== s.generation) return;
      if (!d.ready) {   // viewer.py is still collecting them
        s.timer = window.setTimeout(() => load(id), 1500);
        return;
      }
      if (live.current.cwd && d.cwd !== live.current.cwd) throw new Error('Folder changed');
      s.cwd = d.cwd;
      s.list = d.skills;
    } catch {
      if (id !== s.generation) return;
      s.failed = true;
      s.cwd = live.current.cwd;
      s.list = [];
    }
    s.loading = false;
    update(getChat().draft);
  }

  function update(text: string, typed = false) {
    const q = /^\/(\S*)$/.exec(text)?.[1].toLowerCase() ?? null;   // only while typing the command itself
    if (q === null) return close();
    const s = skills.current, { cwd, agent } = live.current;
    if (!s.list || (cwd && s.cwd !== cwd)) {   // not loaded, or you switched folders since
      setView({ note: 'Loading your skills…', matches: [], active: 0 });
      if (!s.loading) { s.failed = false; load(++s.generation); }
      return;
    }
    // names that start with the query first, then names or descriptions that contain it;
    // ties keep Claude's own order, which lists your own skills before the bundled ones
    const score = (k: Skill) => k.name.toLowerCase().startsWith(q) ? 0 : k.name.toLowerCase().includes(q) ? 1
      : k.description.toLowerCase().includes(q) ? 2 : 3;
    const commands = agent === 'codex' ? [...CODEX_MODES, ...s.list] : s.list;
    const matches = commands.filter(k => score(k) < 3).sort((a, b) => score(a) - score(b));
    const before = typed ? 0 : live.current.view?.active ?? 0;
    setView({
      note: s.failed ? 'Could not load skills. Reopen / to retry.' : matches.length ? '' : `No skill or command matches /${q}`,
      matches, active: Math.min(before, Math.max(0, matches.length - 1)),
    });
  }

  function pick(i: number) {
    const k = live.current.view?.matches[i];
    if (!k) return;
    if (isCodex && k.mode) { setMode(k.mode); setDraft(''); }
    else setDraft((isCodex ? '$' : '/') + k.name + ' ');
    close();
    prompt.current?.focus();
  }

  function keyDown(ev: KeyboardEvent<HTMLTextAreaElement>) {
    const composing = ev.nativeEvent.isComposing;
    if (view && !composing) {
      if (skills.current.loading && ev.key === 'Enter') { ev.preventDefault(); return; }
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        const n = view.matches.length;
        if (n) setView({ ...view, active: (view.active + (ev.key === 'ArrowDown' ? 1 : -1) + n) % n });
        return;
      }
      if ((ev.key === 'Enter' || ev.key === 'Tab') && view.matches.length) { ev.preventDefault(); pick(view.active); return; }
      if (ev.key === 'Escape') { ev.preventDefault(); close(); return; }
    }
    if (ev.key === 'Enter' && !ev.shiftKey && !composing) { ev.preventDefault(); form.current?.requestSubmit(); }
  }

  // a different assistant has its own skills
  useEffect(close, [agent]);
  useEffect(() => () => clearTimeout(skills.current.timer), []);

  // open above the message box, or below it when there's more room there; keep the choice in view
  useLayoutEffect(() => {
    const m = menuEl.current, f = form.current, p = prompt.current;
    if (!view || !m || !f || !p) return;
    const top = f.getBoundingClientRect().top, bottom = p.getBoundingClientRect().bottom;
    const below = top < 180 && window.innerHeight - bottom > top;
    m.style.bottom = below ? 'auto' : '';
    m.style.top = below ? (p.offsetTop + p.offsetHeight + 4) + 'px' : '';
    const space = below ? window.innerHeight - bottom : top;
    m.style.maxHeight = Math.max(80, Math.min(300, space - 12)) + 'px';
    if (view.matches.length) document.getElementById('cmd-' + view.active)?.scrollIntoView({ block: 'nearest' });
  }, [view]);

  const element = (
    <ul id="cmdmenu" ref={menuEl} role="listbox" aria-label="Skills and commands" hidden={!view}>
      {view?.note && <li className="empty">{view.note}</li>}
      {view?.matches.map((k, i) => (
        <li key={i} id={'cmd-' + i} role="option" aria-selected={i === view.active} title={k.description}
            onMouseDown={e => { e.preventDefault(); pick(i); }}>
          <span className="cmd">{(isCodex && !k.mode ? '$' : '/') + k.name}</span>
          <span className="desc">{k.description}</span>
        </li>))}
    </ul>
  );
  return {
    element, update, keyDown,
    open: !!view,
    activeId: view?.matches.length ? 'cmd-' + view.active : undefined,
    blur: () => { setTimeout(close, 100); },
  };
}
