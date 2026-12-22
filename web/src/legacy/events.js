// Reads new events from viewer.py every second and sends each one to the log, the office and
// the status line. Also the "Clear log" button.
import { $, oneAtATime } from './util.js';
import { roomFor, agentOf, AGENTS } from './rooms.js';
import { counts, setCount, char, allChars, place } from './office2d.js';
import { trackCard, showCard, clearCards } from './cards.js';
import { trackFile, clearFiles } from './files.js';
import { remember, replay, stopReplay, clearHistory } from './replay.js';
import { setNow, setConnected } from '../status';
import { getState, setState } from '../store';
import { rows, openGroup, groups, dayKey, newGroup, updateGroup, settle, newRow, setRowStatus,
         applyFilter, clearLog } from './log.js';

let next = 0, firstLoad = true;

// each agent's badge in the toolbar (<AgentStates> shows them)
function updateIndicators(agents, offline = false) {
  const cutoff = Date.now() / 1000 - 900;
  const sessions = Object.values(openGroup);
  const states = {};
  for (const id of Object.keys(AGENTS)) {
    const run = agents?.[id] || {};
    const active = sessions.filter(g => g.agent === id && g.state === 'working' && g.last >= cutoff);
    const issue = run.issue && run.ts >= cutoff && !sessions.some(g => g.agent === id && g.start > run.ts);
    states[id] = offline ? 'Offline'
      : active.some(g => g.running.size) ? 'Working'
      : run.busy || active.length ? 'Thinking'
      : issue ? run.issue : 'Idle';
  }
  const old = getState().agentStates;
  if (Object.keys(states).some(id => states[id] !== old[id])) setState({ agentStates: states });
}

function render(e) {
  remember(e);                                       // kept for replays
  const rid = roomFor(e);
  let g = openGroup[e.session];
  if (e.status === 'prompt') {
    if (g) settle(g, 'stopped', e.ts);
    g = newGroup(e, e.detail);
    counts.desk++; setCount('desk');
    updateGroup(g);
  } else if (e.status === 'finished') {
    if (g) settle(g, e.stopped ? 'stopped' : 'done', e.ts);
  } else {
    g = g || newGroup(e, null);
    let r = e.id && rows[e.id];
    if (!r) { r = newRow(e, g); counts[rid]++; setCount(rid); }
    setRowStatus(r, e.status, e);
    if (e.status === 'running') { g.running.add(e.id); g.state = 'working'; }
    else { g.running.delete(e.id); if (e.status === 'failed') g.failed++; }
    updateGroup(g);
  }
  if (g) g.last = e.ts;
  $('empty').hidden = true;
  setNow(e);

  // move on start of an action, a prompt, a failure, or finishing;
  // a finished action only refreshes its card if that card is showing
  // reads and edits also name the file, so the 3D view can walk to its block in the code city
  const a = agentOf(e), c = char(a), key = trackCard(e), file = trackFile(e, rid);
  if (e.status !== 'done') {
    if (firstLoad) { c.current = rid; c.file = file; showCard(a, key); }
    else c.queue.push({ room: rid, key, file });
  } else if (key && key === c.shownKey && !replay.on) showCard(a, key);
}

async function poll() {
  try {
    const r = await fetch('/events?since=' + next);
    const d = await r.json();
    if (d.next < next) { reset(); return; }          // log was cleared
    d.events.forEach(render);
    next = d.next;
    if (firstLoad) {
      for (const c of allChars()) place(c.a, c.current, false, false, c.file);
      // keep the newest 3 requests open, but only today's
      const today = dayKey(Date.now() / 1000);
      groups.forEach((g, i) => { if (i < groups.length - 3 || g.day.key !== today) g.el.open = false; });
      // requests silent for 15+ minutes were cut off (Ctrl+C, closed window) and will never finish
      const stale = Date.now() / 1000 - 900;
      groups.forEach(g => { if (g.state === 'working' && g.last < stale) settle(g, 'stopped', g.last); });
      firstLoad = false;
    }
    if (d.events.length) applyFilter();
    updateIndicators(d.agents);
    setConnected(true);
  } catch (err) {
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

export function startEvents() {
  const pollLog = oneAtATime(poll);
  pollLog(); setInterval(pollLog, 1000);
}

// "Clear log" in the header (<Header> asks for the second click)
export async function clearAll() {
  await fetch('/clear', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:'{}' });
  reset();
}
