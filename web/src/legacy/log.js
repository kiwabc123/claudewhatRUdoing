// The activity log: one section per day, one group per request, its actions in order inside it.
import { $, fmt, dur, hue } from './util.js';
import { roomOf, agentOf, AGENTS } from './rooms.js';

const feed = $('feed');
export const rows = {}, openGroup = {}, groups = [];
const days = {};
const label = { running:'Running', done:'Done', failed:'Failed', stopped:'Stopped', info:'Info' };

// one section per day, newest first, headed "Today", "Yesterday" or the date
export const dayKey = ts => new Date(ts * 1000).toDateString();
function dayName(key) {
  const today = new Date(), yest = new Date(today - 864e5);
  if (key === today.toDateString()) return 'Today';
  const d = new Date(key), date = d.toLocaleDateString('en-GB', {day:'numeric', month:'short'});
  return key === yest.toDateString() ? 'Yesterday, ' + date
       : d.toLocaleDateString('en-GB', {weekday:'short'}) + ', ' + date;
}
function dayFor(ts) {
  const key = dayKey(ts);
  if (days[key]) return days[key];
  const el = document.createElement('section');
  el.className = 'day';
  el.innerHTML = '<h3></h3><div></div>';
  el.querySelector('h3').textContent = dayName(key);
  feed.prepend(el);
  return days[key] = { key, el, list:el.querySelector('div') };
}
// past midnight, "Today" becomes "Yesterday"
setInterval(() => { for (const k in days) days[k].el.querySelector('h3').textContent = dayName(k); }, 60000);

export function newGroup(e, prompt) {
  const g = { session:e.session, start:e.ts, end:0, state:'working', actions:0, failed:0,
              agent:agentOf(e), running:new Set(), prompt:prompt || '' };
  const el = g.el = document.createElement('details');
  el.className = 'group';
  el.open = true;
  el.innerHTML = '<summary><span class="time"></span><span class="ask"></span>' +
                 '<span class="meta"><span class="state"></span><span class="sess"></span></span></summary><ol class="acts"></ol>';
  el.querySelector('.time').textContent = fmt(e.ts);
  const ask = el.querySelector('.ask');
  ask.textContent = prompt || 'Earlier activity';
  ask.title = prompt || 'Actions from before the first request in this log';
  ask.classList.toggle('quiet', !prompt);
  const s = el.querySelector('.sess');
  const a = agentOf(e);
  s.textContent = (a !== 'claude' ? AGENTS[a].name + ' ' : e.source === 'page' ? 'chat box ' : 'terminal ') + (e.session || '').slice(0, 4);
  s.title = AGENTS[a].name + ' session ' + (e.session || 'unknown');
  s.style.setProperty('--h', hue(e.session || ''));
  g.list = el.querySelector('.acts');
  g.day = dayFor(e.ts);
  g.day.list.prepend(el);
  groups.push(g);
  openGroup[e.session] = g;
  return g;
}

export function updateGroup(g) {
  const st = g.el.querySelector('.state');
  const n = g.actions + (g.actions === 1 ? ' action' : ' actions');
  const head = g.state === 'working' ? 'Working' : g.state === 'stopped' ? 'Stopped'
             : 'Done' + (g.end > g.start ? ' in ' + dur(g.end - g.start) : '');
  st.className = 'state ' + g.state;
  st.textContent = head + ', ' + n;
  g.el.classList.toggle('live', g.state === 'working');
  if (g.failed) {
    const f = document.createElement('span');
    f.className = 'f';
    f.textContent = ', ' + g.failed + ' failed';
    st.appendChild(f);
  }
}

// the agent finished (or moved on to a new request): anything still "Running" never reported back
export function settle(g, state, ts) {
  for (const id of g.running) if (rows[id]) setRowStatus(rows[id], 'stopped');
  g.running.clear();
  if (g.state === 'working') { g.state = state; g.end = ts; }
  updateGroup(g);
}

export function newRow(e, g) {
  const li = document.createElement('li');
  li.className = 'act';
  li.tabIndex = 0;
  li.setAttribute('role', 'button');
  li.setAttribute('aria-expanded', 'false');
  li.innerHTML = '<span class="time"></span><span class="badge"></span>' +
                 '<span class="what"><span class="tool"></span><span class="detail"></span></span><span class="dur"></span>' +
                 '<div class="more" hidden></div>';
  li.querySelector('.time').textContent = fmt(e.ts);
  li.querySelector('.tool').textContent = e.tool || '';
  li.querySelector('.detail').textContent = e.detail || '';
  const r = li._row = { li, e, g, start:e.ts, room:roomOf(e).name };
  g.list.appendChild(li);
  g.actions++;
  if (e.id) rows[e.id] = r;
  return r;
}

export function setRowStatus(r, status, e) {
  const b = r.li.querySelector('.badge');
  b.textContent = label[status] || status;
  b.className = 'badge ' + status;
  r.status = status;
  if (!e) return;
  if (e.full) r.full = e.full;
  if (e.error) r.error = e.error;
  if (status !== 'running' && e.ts > r.start) r.li.querySelector('.dur').textContent = dur(e.ts - r.start);
}

function toggleRow(li) {
  const r = li._row, more = li.querySelector('.more'), opening = more.hidden;
  if (opening) {
    more.textContent = '';
    const pre = document.createElement('pre');
    pre.textContent = r.full || r.e.detail || '(no details)';
    more.appendChild(pre);
    if (r.error) {
      const err = document.createElement('pre');
      err.className = 'err';
      err.textContent = r.error;
      more.appendChild(err);
    }
    const where = document.createElement('div');
    where.className = 'where';
    where.textContent = `${r.room}, session ${r.e.session || 'unknown'}`;
    more.appendChild(where);
  }
  more.hidden = !opening;
  li.setAttribute('aria-expanded', String(opening));
}
feed.addEventListener('click', ev => {
  const li = ev.target.closest('.act');
  if (li && !ev.target.closest('.more')) toggleRow(li);
});
feed.addEventListener('keydown', ev => {
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.classList.contains('act')) {
    ev.preventDefault();
    toggleRow(ev.target);
  }
});

// ---------- search & filter ----------
export function applyFilter() {
  const q = $('search').value.trim().toLowerCase(), f = $('filter').value, active = q || f !== 'all';
  let shown = 0;
  for (const g of groups) {
    const promptHit = !q || g.prompt.toLowerCase().includes(q);
    let any = false;
    for (const li of g.list.children) {
      const r = li._row;
      const text = ((r.e.tool || '') + ' ' + (r.full || r.e.detail || '') + ' ' + (r.error || '')).toLowerCase();
      const hit = (f === 'all' || r.status === f) && (promptHit || text.includes(q));
      li.hidden = active && !hit;
      any = any || hit;
    }
    const show = !active || any || (f === 'all' && promptHit);
    g.el.hidden = !show;
    if (active && show) g.el.open = true;
    shown += show;
  }
  for (const k in days) days[k].el.hidden = ![...days[k].list.children].some(el => !el.hidden);
  $('nomatch').hidden = !(active && groups.length && !shown);
}
$('search').addEventListener('input', applyFilter);
$('filter').addEventListener('change', applyFilter);

// empty the log (it was cleared on the server)
export function clearLog() {
  feed.innerHTML = ''; groups.length = 0;
  for (const k in rows) delete rows[k];
  for (const k in openGroup) delete openGroup[k];
  for (const k in days) delete days[k];
  $('empty').hidden = false;
  $('nomatch').hidden = true;
}
