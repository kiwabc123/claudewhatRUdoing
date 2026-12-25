// Reads new events from viewer.py every second and sends each one to the log, the office and
// the status line. <App> starts it once the page has rendered; <Header> calls clearAll.
import { roomFor, agentOf, AGENTS } from './office/rooms';
import { counts, setCount, char, allChars, place } from './office/office';
import { trackCard, showCard, clearCards } from './office/cards';
import { trackFile, clearFiles } from './office/files';
import { remember, replay, stopReplay, clearHistory } from './replay';
import { setNow, setConnected } from './status';
import { getState, setState, type AgentId, type AgentState } from './store';
import { rows, openGroup, groups, dayKey, newGroup, touch, settle, newRow, setRowStatus,
         logChanged, clearLog, type LogEvent } from './log';

let next = 0, firstLoad = true;

interface AgentRun { busy?: boolean; issue?: AgentState; ts?: number }
const finishedAt: Partial<Record<AgentId, number>> = {};   // when each agent last logged a finish
const nudged = new Set<AgentId>();                         // sent to the desk only because it was busy

// each agent's badge in the toolbar (<AgentStates> shows them)
function updateIndicators(agents: Partial<Record<AgentId, AgentRun>> | null, offline = false) {
  const cutoff = Date.now() / 1000 - 900;
  const sessions = Object.values(openGroup);
  const states = {} as Record<AgentId, AgentState>;
  for (const id of Object.keys(AGENTS) as AgentId[]) {
    const run = agents?.[id] || {};
    const active = sessions.filter(g => g.agent === id && g.state === 'working' && g.last >= cutoff);
    const issue = run.issue && (run.ts || 0) >= cutoff && !sessions.some(g => g.agent === id && g.start > (run.ts || 0));
    states[id] = offline ? 'Offline'
      : active.some(g => g.running.size) ? 'Working'
      : run.busy || active.length ? 'Thinking'
      : issue ? run.issue! : 'Idle';
  }
  // Codex can think for a while before its first logged step: if the viewer says it's busy but it's
  // still on the sofa with nowhere to go, send it to the front desk so it doesn't look idle
  // (and back to the sofa if it stops being busy without logging anything). Just after a finish the
  // run can still read as busy for a moment, so that doesn't count.
  for (const id of Object.keys(AGENTS) as AgentId[]) {
    const c = allChars().find(x => x.a === id);
    if (!c || c.queue.length || replay.on) continue;
    const busy = !!agents?.[id]?.busy && Date.now() - (finishedAt[id] || 0) > 5000;
    if (busy && c.current === 'lounge') {
      nudged.add(id);
      c.queue.push({ room: 'desk', key: c.shownKey, file: null });
    } else if (!busy && nudged.has(id) && c.current === 'desk') {
      nudged.delete(id);
      c.queue.push({ room: 'lounge', key: c.shownKey, file: null });
    }
  }
  const old = getState().agentStates;
  if ((Object.keys(states) as AgentId[]).some(id => states[id] !== old[id])) setState({ agentStates: states });
}

function render(e: LogEvent) {
  remember(e);                                       // kept for replays
  const rid = roomFor(e);
  let g = openGroup[e.session || ''];
  if (e.status === 'prompt') {
    if (g) settle(g, 'stopped', e.ts);
    g = newGroup(e, e.detail || null);
    counts.desk++; setCount('desk');
  } else if (e.status === 'finished') {
    if (g) settle(g, e.stopped ? 'stopped' : 'done', e.ts);
  } else {
    let r = e.id ? rows[e.id] : undefined;
    // A tool can finish after the session has moved on to another prompt.
    g = r?.owner ?? g ?? newGroup(e, null);
    const wasFailed = r?.status === 'failed';
    if (!r) { r = newRow(e, g); counts[rid]++; setCount(rid); }
    setRowStatus(r, e.status, e);
    if (e.status === 'running') { g.running.add(e.id!); g.state = 'working'; }
    else g.running.delete(e.id!);
    g.failed += Number(e.status === 'failed') - Number(wasFailed);
    touch(g);
  }
  if (g) g.last = e.ts;
  setNow(e);

  // move on start of an action, a prompt, a failure, or finishing;
  // a finished action only refreshes its card if that card is showing
  // reads and edits also name the file, so the 3D view can walk to its block in the code city
  const a = agentOf(e), c = char(a), key = trackCard(e), file = trackFile(e, rid);
  nudged.delete(a);   // real events decide where it goes from here
  if (e.status === 'finished' && !firstLoad) finishedAt[a] = Date.now();
  if (e.status !== 'done') {
    if (firstLoad) { c.current = rid; c.file = file; showCard(a, key); }
    else c.queue.push({ room: rid, key, file });
  } else if (key && key === c.shownKey && !replay.on) showCard(a, key);
}

async function poll() {
  try {
    const r = await fetch('/events?since=' + next);
    const d: { events: LogEvent[]; next: number; agents?: Partial<Record<AgentId, AgentRun>> } = await r.json();
    if (d.next < next) { reset(); return; }          // log was cleared
    d.events.forEach(render);
    next = d.next;
    if (firstLoad) {
      for (const c of allChars()) place(c.a, c.current, false, false, c.file);
      // keep the newest 3 requests open, but only today's
      const today = dayKey(Date.now() / 1000);
      groups.forEach((g, i) => { if (i < groups.length - 3 || g.day !== today) { g.open = false; touch(g); } });
      // requests silent for 15+ minutes were cut off (Ctrl+C, closed window) and will never finish
      const stale = Date.now() / 1000 - 900;
      groups.forEach(g => { if (g.state === 'working' && g.last < stale) settle(g, 'stopped', g.last); });
      firstLoad = false;
      logChanged();
    } else if (d.events.length) logChanged();
    updateIndicators(d.agents || null);
    setConnected(true);
  } catch {
    updateIndicators(null, true);
    setConnected(false);
  }
}

function reset() {
  next = 0;
  stopReplay(false);
  clearHistory();
  clearLog();
  for (const k in counts) { counts[k] = 0; setCount(k); }
  clearCards();
  clearFiles();
  for (const c of allChars()) { c.queue.length = 0; showCard(c.a, null); place(c.a, 'lounge', true); }
}

let polling = false;
/** polls every second; returns a function that stops it */
export function startEvents() {
  // never start a poll while the last one is still waiting, or a slow viewer gets every event twice
  const pollLog = async () => {
    if (polling) return;
    polling = true;
    try { await poll(); } finally { polling = false; }
  };
  pollLog();
  const timer = setInterval(pollLog, 1000);
  return () => clearInterval(timer);
}

/** "Clear log" in the header (<Header> asks for the second click) */
export async function clearAll() {
  await fetch('/clear', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  reset();
}
