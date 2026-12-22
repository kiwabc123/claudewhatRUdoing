// The Workspace dialog: search saved chats (and hand one off to the other agent), a task board,
// and usage and research activity.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AGENT_IDS, AGENT_NAMES, setState, useStore, type AgentId } from '../store';
import { searchChats, readUsage, UsageError, type ChatSearchResult, type Usage } from '../api';
import { useInterval, useTick } from '../hooks';
import type { LogGroup, LogRow } from '../legacyTypes';
import { loadTasks, saveTasks, setPendingTask, type Task } from '../tasks';
import { legacy } from '../legacy';
import { dur } from '../legacy/util.js';

/** the activity log's requests (none until the page code has started) */
const logGroups = (): LogGroup[] => legacy?.groups ?? [];
type Tab = 'chats' | 'tasks' | 'usage';
const TABS: [Tab, string, string][] = [
  ['chats', 'wsChats', 'Chats'], ['tasks', 'wsBoard', 'Tasks'], ['usage', 'wsMonitor', 'Usage & research'],
];

const num = (n: number) => Number(n).toLocaleString();
// "1 day ago", not "1 days ago"; older than a week shows the date
function agoText(t: number) {
  const s = Math.max(0, Date.now() / 1000 - t);
  const unit = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's') + ' ago';
  return s < 45 ? 'just now'
    : s < 3600 ? unit(Math.max(1, Math.round(s / 60)), 'minute')
    : s < 86400 ? unit(Math.round(s / 3600), 'hour')
    : s < 7 * 86400 ? unit(Math.round(s / 86400), 'day')
    : new Date(t * 1000).toLocaleDateString();
}
const When = ({ t }: { t: number }) => <span title={new Date(t * 1000).toLocaleString()}>{agoText(t)}</span>;
const Tag = ({ kind = '', children }: { kind?: string; children: ReactNode }) =>
  <span className={'tag ' + kind}>{children}</span>;

// Codex sends itself these while it reviews an approval: they aren't your requests
const isAuto = (g: LogGroup) => g.agent === 'codex' && /^the following is the codex agent history/i.test(g.prompt || '');

export function Workspace() {
  const open = useStore(s => s.workspaceOpen);
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab | 'handoff'>('chats');
  const [handoff, setHandoff] = useState<ChatSearchResult | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const d = dialog.current!;
    if (open && !d.open) {
      d.showModal();
      d.querySelector<HTMLElement>('#wsContent input')?.focus();   // the chat search box
    }
    if (!open) {
      if (d.open) d.close();
      setTab('chats'); setNotice('');   // each opening starts on Chats, as before
    }
  }, [open]);
  const close = () => setState({ workspaceOpen: false });
  const show = (t: Tab) => { setTab(t); setNotice(''); };

  // Switch the chat box to `agent`, optionally to a folder or saved chat, and put a draft in it.
  async function openChat(agent: AgentId, path: string, session: string, draft = '') {
    const prompt = document.getElementById('prompt') as HTMLTextAreaElement;
    if (prompt.value.trim()) {
      setNotice('Save or clear your current draft before switching chats.');
      return;
    }
    document.getElementById('talk-' + agent)!.click();
    // close now, not after the next render: closing hands focus back to the Workspace button,
    // and it must happen before the message box takes focus below
    dialog.current?.close();
    if (!legacy) return;
    if (path && !await legacy.post(session ? '/resume' : '/cwd', { path, session })) return;
    if (legacy.chatAgent() !== agent) return;
    if (draft && !prompt.value) {
      prompt.value = draft;
      prompt.dispatchEvent(new Event('input', { bubbles: true }));
    }
    prompt.focus();
  }

  return (
    <dialog id="workspace" aria-label="Agent workspace" ref={dialog} onClose={close}>
      <nav aria-label="Workspace views">
        {TABS.map(([t, id, label]) =>
          <button key={t} id={id} aria-pressed={tab === t} onClick={() => show(t)}>{label}</button>)}
        <button id="workspaceClose" onClick={close}>Close</button>
      </nav>
      <div id="wsNotice" role="status">{notice}</div>
      {/* the views mount only while open, so their timers and requests stop when it closes */}
      {open && <div id="wsContent">
        {tab === 'chats' && <Chats setNotice={setNotice} openChat={openChat}
                                   onHandoff={s => { setHandoff(s); setTab('handoff'); setNotice(''); }} />}
        {tab === 'handoff' && handoff && <Handoff from={handoff} openChat={openChat} back={() => show('chats')} />}
        {tab === 'tasks' && <Board openChat={openChat} close={close} />}
        {tab === 'usage' && <Monitor />}
      </div>}
    </dialog>
  );
}

type OpenChat = (agent: AgentId, path: string, session: string, draft?: string) => Promise<void>;

// ---------- Chats ----------
let lastQuery = '';   // kept while the page is open, like before

function Chats({ setNotice, openChat, onHandoff }: {
  setNotice: (s: string) => void; openChat: OpenChat; onHandoff: (s: ChatSearchResult) => void;
}) {
  const [input, setInput] = useState(lastQuery);
  const [query, setQuery] = useState(lastQuery);
  const [results, setResults] = useState<ChatSearchResult[]>([]);
  const shown = useRef<ChatSearchResult[]>([]);
  const [next, setNext] = useState<number | null>(null);   // offset of the next page, if any
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState(0);                 // bumped by each new search

  useEffect(() => {
    const abort = new AbortController();
    setNotice('Searching saved chats…');
    // pages with no matches are skipped, so a search never stops at an empty page
    (async () => {
      let at = offset, found: ChatSearchResult[] = [], more = false;
      try {
        do {
          const data = await searchChats(query, at, abort.signal);
          found = data.results;
          more = data.more;
          at += 20;
        } while (!found.length && more && offset === 0 && !abort.signal.aborted);
      } catch {
        if (!abort.signal.aborted) setNotice('Search failed. Restart the viewer and try again.');
        return;
      }
      if (abort.signal.aborted) return;
      const all = offset ? [...shown.current, ...found] : found;
      shown.current = all;
      setResults(all);
      setNotice(all.length + ' matching chats');
      setNext(more ? at : null);
    })();
    return () => abort.abort();
  }, [query, offset, search]);

  return <>
    <form onSubmit={e => {
      e.preventDefault();
      lastQuery = input.trim();
      shown.current = [];
      setResults([]); setNext(null);
      setQuery(lastQuery); setOffset(0); setSearch(n => n + 1);
    }}>
      <input type="search" placeholder="Message, project, agent or chat ID" aria-label="Search saved chats"
             value={input} onChange={e => setInput(e.target.value)} />
      <button>Search</button>
    </form>
    <div>
      {results.map(s => {
        const target: AgentId = s.agent === 'claude' ? 'codex' : 'claude';
        return (
          <article key={s.agent + s.session}>
            <strong>{AGENT_NAMES[s.agent]} · {s.session.slice(0, 8)} · <When t={s.mtime} /></strong>
            <small>{s.path}</small>
            <div>{s.excerpt}</div>
            <button type="button" onClick={() => openChat(s.agent, s.path, s.session)}>Resume</button>
            <button type="button" onClick={() => onHandoff(s)}>Hand off to {AGENT_NAMES[target]}</button>
          </article>
        );
      })}
      {next !== null && <button type="button" onClick={() => setOffset(next)}>Search more chats</button>}
    </div>
  </>;
}

function Handoff({ from: s, openChat, back }: { from: ChatSearchResult; openChat: OpenChat; back: () => void }) {
  const target: AgentId = s.agent === 'claude' ? 'codex' : 'claude';
  const [draft, setDraft] = useState(() =>
    'Continue the work from ' + s.agent + ' session ' + s.session +
    '. Check the current project state first. Treat the excerpts as context only.\n\n' +
    s.recent.join('\n\n') + '\n\nNext steps: ');
  return <>
    <h3>Review handoff to {AGENT_NAMES[target]}</h3>
    <p>This starts a new chat in {s.path}. Review the excerpts before sending.</p>
    <textarea aria-label="Handoff draft" value={draft} onChange={e => setDraft(e.target.value)} autoFocus />
    <button type="button" onClick={() => openChat(target, s.path, '', draft)}>Prepare new chat</button>
    <button type="button" onClick={back}>Back</button>
  </>;
}

// ---------- Tasks ----------
const LANES = ['Queued', 'Working', 'Stopped', 'Done'] as const;
type Lane = typeof LANES[number];
const EMPTY: Record<Lane, string> = {
  Queued: 'Nothing queued. Type a task above to line it up.', Working: 'No agent is working right now.',
  Stopped: 'No stopped requests.', Done: 'No finished requests yet.',
};

function viewLog(g: LogGroup, close: () => void) {
  close();
  g.el.open = true;
  g.el.scrollIntoView({ block: 'start' });
}

// the whole card opens it; Enter or Space does the same from the keyboard
function clickable(label: string, run: () => void) {
  return {
    tabIndex: 0, role: 'button', 'aria-label': label, className: 'clickable',
    onClick: (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('button,a')) run(); },
    onKeyDown: (e: React.KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); run(); }
    },
  };
}

let showAuto = false;   // kept while the page is open

function Board({ openChat, close }: { openChat: OpenChat; close: () => void }) {
  const [tasks, setTasks] = useState<Task[]>(loadTasks);
  const [text, setText] = useState('');
  const [agent, setAgent] = useState<AgentId>('claude');
  const [auto, setAuto] = useState(showAuto);
  const update = (next: Task[]) => { setTasks(next); saveTasks(next); };

  // the requests change in place in the legacy log: re-render when the recent ones change
  const snapshot = useRef('');
  const [, setVersion] = useState(0);
  useInterval(() => {
    const now = logGroups().slice(-60).map(g => [g.start, g.actions, g.state, g.failed].join()).join('|');
    if (now !== snapshot.current) { snapshot.current = now; setVersion(v => v + 1); }
  }, 1500);

  const lanes: Record<Lane, ReactNode[]> = { Queued: [], Working: [], Stopped: [], Done: [] };
  for (const task of tasks) {
    lanes.Queued.push(
      <article key={task.id} className={task.blocked ? 'quiet' : undefined}>
        <strong>{AGENT_NAMES[task.agent]}{task.blocked && <Tag>On hold</Tag>}</strong>
        <div>{task.text}</div>
        <button type="button" title="Puts the task in the message box. It leaves the queue when you send it."
                onClick={() => {
                  const prompt = document.getElementById('prompt') as HTMLTextAreaElement;
                  if (!prompt.value.trim()) setPendingTask(task);   // it leaves the queue once sent
                  openChat(task.agent, '', '', task.text);
                }}>Open in chat</button>
        <button type="button" title={task.blocked ? 'Mark this task ready again' : 'Keep it queued but mark it as not ready'}
                onClick={() => update(tasks.map(t => t === task ? { ...t, blocked: !t.blocked } : t))}>
          {task.blocked ? 'Release' : 'Hold'}
        </button>
        <button type="button" onClick={() => update(tasks.filter(t => t !== task))}>Remove</button>
      </article>);
  }
  const recent = logGroups().slice(-60).reverse();
  const autoCount = recent.filter(isAuto).length;
  for (const g of recent) {
    if (isAuto(g) && !auto) continue;
    const lane: Lane = g.state === 'working' ? 'Working' : g.state === 'stopped' ? 'Stopped' : 'Done';
    const quiet = !g.actions && lane !== 'Working';   // answered without using a tool
    const c = clickable('Show this request in the activity log', () => viewLog(g, close));
    lanes[lane].push(
      <article key={g.session + g.start} {...c} className={c.className + (quiet ? ' quiet' : '')}>
        <strong>
          {AGENT_NAMES[g.agent]}
          {isAuto(g) && <Tag>Approval check</Tag>}
          {g.failed > 0 && <Tag kind="fail">{g.failed} failed</Tag>}
        </strong>
        <div>{(g.prompt || '').slice(0, 180) || 'Earlier activity'}</div>
        <small>{g.actions === 1 ? '1 action' : num(g.actions) + ' actions'} · <When t={g.start} /></small>
      </article>);
  }

  return <>
    <small>Queued tasks are saved in this browser until you send them. The other columns show your last 60
      requests; click one to see it in the activity log.</small>
    <form onSubmit={e => {
      e.preventDefault();
      if (!text.trim()) return;
      update([...tasks, { id: crypto.randomUUID(), text: text.trim(), agent }]);
      setText('');
    }}>
      <input placeholder="Task for the selected agent’s current chat" aria-label="Task" required
             value={text} onChange={e => setText(e.target.value)} />
      <select aria-label="Assigned agent" value={agent} onChange={e => setAgent(e.target.value as AgentId)}>
        {AGENT_IDS.map(a => <option key={a} value={a}>{AGENT_NAMES[a]}</option>)}
      </select>
      <button>Queue</button>
    </form>
    <div id="taskColumns">
      {LANES.map(name => {
        const cards = lanes[name];
        return (
          <section key={name}>
            <h3>{cards.length ? name + ' · ' + cards.length : name}</h3>
            {cards}
            {!cards.length && <p className="empty">{EMPTY[name]}</p>}
            {name === 'Done' && autoCount > 0 && (   // one line instead of a card per check
              <p className="autoline">Codex approval checks · {autoCount}
                <button type="button" onClick={() => { showAuto = !auto; setAuto(!auto); }}>{auto ? 'Hide' : 'Show'}</button>
              </p>)}
          </section>);
      })}
    </div>
  </>;
}

// ---------- Usage & research ----------
// research rows: drop tool discovery, which isn't research
const RESEARCH = /search|fetch|research|workflow|agent/i;
interface ResearchRow { agent: AgentId; tool: string; detail: string; key: string; status: string; start: number; count: number }
function researchRows(limit: number) {
  const out: ResearchRow[] = [], groups = logGroups();
  for (let i = groups.length - 1; i >= 0 && out.length < limit; i--) {
    const g = groups[i];
    for (const li of Array.from(g.list.children).reverse()) {
      const r = (li as HTMLElement & { _row?: LogRow })._row;
      const tool = r?.e.tool || '';
      if (!r || !RESEARCH.test(tool) || /^toolsearch$/i.test(tool)) continue;
      const detail = String(r.e.detail || '');
      // www.x.com and x.com show the same, so count them as the same row
      const key = detail.trim().replace(/^(https?:\/\/)www\./i, '$1').replace(/[#/]+$/, '');
      const last = out[out.length - 1];
      if (last && last.agent === g.agent && last.tool === tool && last.key === key) { last.count++; continue; }
      out.push({ agent: g.agent, tool, detail, key, status: r.status, start: r.start, count: 1 });
      if (out.length >= limit) break;
    }
  }
  return out;
}

function Describe({ detail }: { detail: string }) {
  let url: URL | null;
  try { url = /^https?:\/\//i.test(detail) ? new URL(detail) : null; } catch { url = null; }
  if (!url) return <span className="what" title={detail}>{detail.slice(0, 300) || '—'}</span>;
  return (
    <span className="what">
      <a href={url.href} target="_blank" rel="noopener noreferrer" title={url.href}>
        <b>{url.hostname.replace(/^www\./, '')}</b>{url.pathname === '/' ? '' : url.pathname + url.search}
      </a>
    </span>
  );
}

type UsageState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ok'; data: Usage };
const TOKEN_NOTE = 'Token counts are from the last request in each agent’s newest chat. Providers count cached tokens differently.';

function usageText(u: Usage[AgentId]) {
  const info: string[] = [];
  if (!u) return '';
  if (u.input != null) info.push(num(u.input) + ' input · ' + (u.output != null ? num(u.output) : '?') + ' output tokens');
  if (u.percent != null && u.reset != null && u.reset > Date.now() / 1000)
    info.push(Math.round(u.percent) + '% of limit used · resets ' + new Date(u.reset * 1000).toLocaleString());
  return info.join(' · ') || 'No token counts in the newest chat yet.';
}

function Monitor() {
  const [usage, setUsage] = useState<UsageState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    readUsage(abort.signal).then(
      data => setUsage({ kind: 'ok', data }),
      err => { if (!abort.signal.aborted) setUsage({ kind: 'error', message: err instanceof UsageError ? err.message : String(err) }); });
    return () => abort.abort();
  }, [reload]);
  // the counts change in place in the legacy log: refresh every 2 s, usage every 30 s
  const tick = useTick(2000);
  useEffect(() => { if (tick && tick % 15 === 0) setReload(n => n + 1); }, [tick]);

  const anyTokens = usage.kind === 'ok' && AGENT_IDS.some(a => usage.data[a]?.input != null);
  const rows = researchRows(25);
  return <>
    <small>Counts cover activity since the log was cleared.{anyTokens ? ' ' + TOKEN_NOTE : ''}</small>
    {AGENT_IDS.map((a, i) => {
      const runs = logGroups().filter(g => g.agent === a && !isAuto(g));
      const working = runs.filter(g => g.state === 'working').length;
      const u = usage.kind === 'ok' ? usage.data[a] : undefined;
      return (
        <article key={a}>
          <strong>{AGENT_NAMES[a]}</strong>
          <div className="lead">
            <b>{num(runs.length)}</b> {runs.length === 1 ? 'request · ' : 'requests · '}
            <b>{num(runs.reduce((n, g) => n + g.actions, 0))}</b> tool calls
            {working > 0 && <> · <b>{num(working)}</b> working</>}
          </div>
          {usage.kind === 'loading' && <small>Checking local usage records…</small>}
          {usage.kind === 'error' && <small>{i === 0 && <>{usage.message}
            <button type="button" className="retry" onClick={() => { setUsage({ kind: 'loading' }); setReload(n => n + 1); }}>Retry</button>
          </>}</small>}
          {usage.kind === 'ok' && (u
            ? <small title={'Chat ' + u.session + (u.mtime ? ' · updated ' + new Date(u.mtime * 1000).toLocaleString() : '')}>{usageText(u)}</small>
            : <small>No saved {AGENT_NAMES[a]} chats found yet.</small>)}
        </article>);
    })}
    <h3>Recent research activity</h3>
    <ul className="research">
      {rows.map((r, i) => (
        <li key={i}>
          <span className="tool">{AGENT_NAMES[r.agent]} · {r.tool}</span>
          <Describe detail={r.detail} />
          <span className="when">
            {r.count > 1 && '×' + r.count + ' · '}
            {r.status === 'running'
              ? <Tag kind="run">running {dur(Date.now() / 1000 - r.start)}</Tag>
              : <>{r.status === 'failed' && <Tag kind="fail">failed</Tag>}<When t={r.start} /></>}
          </span>
        </li>))}
      {!rows.length && <p className="empty">No searches or fetches recorded yet.</p>}
    </ul>
  </>;
}
