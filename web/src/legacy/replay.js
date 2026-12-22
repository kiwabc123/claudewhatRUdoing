// Replay an earlier request: step through its actions in the office (2D and 3D) while the live
// feed waits. It moves by steps, not real time, so long thinking pauses don't drag.
import { $, el } from './util.js';
import { allChars, place } from './office2d.js';
import { showCard, showCardData, cardKeyOf, mergeCard } from './cards.js';
import { roomFor, agentOf, AGENTS } from './rooms.js';
import { fileKeyFor } from './files.js';

export const history = [];                 // every event since the log was last cleared
export const replay = { on:false };
let listTimer = 0;
export function remember(e) {
  history.push(e);
  if (history.length > 20000) history.splice(0, 5000);
  if (e.status === 'prompt' && !listTimer) listTimer = setTimeout(() => { listTimer = 0; fillList(); }, 500);
}
export function clearHistory() { history.length = 0; fillList(); }

// ---------- the bar under the office ----------
const bar = el('div');
bar.id = 'replaybar';
bar.innerHTML = `
  <select id="rp-pick" aria-label="Replay an earlier request"><option value="">▶ Replay a request…</option></select>
  <span class="rp-ctl" hidden>
    <button id="rp-prev" title="Previous step" aria-label="Previous step">⏮</button>
    <button id="rp-play" title="Play or pause" aria-label="Play">▶</button>
    <button id="rp-next" title="Next step" aria-label="Next step">⏭</button>
    <input id="rp-pos" type="range" min="0" max="0" value="0" aria-label="Step">
    <select id="rp-speed" aria-label="Speed"><option value="1">1×</option><option value="3" selected>3×</option><option value="8">8×</option></select>
    <span id="rp-label" aria-live="polite"></span>
    <button id="rp-live">Back to live</button>
  </span>`;
($('officecol') || $('office').parentNode).appendChild(bar);
const css = document.createElement('style');
css.textContent = `
  #replaybar { display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px; margin:0 16px 12px; font-size:12px; }
  #replaybar select, #replaybar button { font-size:12px; }
  #replaybar .rp-ctl { display:contents; }
  #replaybar .rp-ctl[hidden] { display:none; }
  #replaybar #rp-pick { max-width:min(420px, 100%); }
  #replaybar #rp-pos { flex:1; min-width:120px; accent-color:var(--accent, #d97757); }
  #replaybar #rp-label { color:var(--muted, #aaa); font-variant-numeric:tabular-nums; overflow:hidden;
    text-overflow:ellipsis; white-space:nowrap; max-width:100%; }
  body.replaying #office3d, body.replaying #office { outline:2px dashed var(--accent, #d97757); outline-offset:-2px; }
`;
document.head.appendChild(css);
const pick = $('rp-pick'), ctl = bar.querySelector('.rp-ctl'), pos = $('rp-pos'), playBtn = $('rp-play');
const label = $('rp-label'), speedSel = $('rp-speed');

const clock = ts => new Date(ts * 1000).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' });
function fillList() {
  const keep = pick.value;
  pick.length = 1;
  const prompts = [];
  history.forEach((e, i) => { if (e.status === 'prompt') prompts.push(i); });
  for (const i of prompts.slice(-15).reverse()) {
    const e = history[i], a = agentOf(e), who = a === 'claude' ? '' : AGENTS[a].name + ' · ';
    const text = String(e.detail || 'Request').replace(/\s+/g, ' ');
    const o = el('option', '', `${clock(e.ts)} · ${who}${text.length > 60 ? text.slice(0, 59) + '…' : text}`);
    o.value = e.ts + '|' + e.session;
    pick.append(o);
  }
  pick.value = [...pick.options].some(o => o.value === keep) ? keep : '';
}

// ---------- the steps of one request ----------
let run = null;      // { evs, steps, k, a }
let saved = null;    // where each character was live, to go back to
let timer = 0, playing = false;

function load(value) {
  const cut = value.indexOf('|'), ts = value.slice(0, cut), session = value.slice(cut + 1);
  const start = history.findIndex(e => e.status === 'prompt' && String(e.ts) === ts && e.session === session);
  if (start < 0) return null;
  const evs = [];
  for (let i = start; i < history.length; i++) {
    const e = history[i];
    if (e.session !== session) continue;
    if (i > start && e.status === 'prompt') break;
    evs.push(e);
  }
  const steps = [];
  evs.forEach((e, i) => { if (e.status !== 'done') steps.push(i); });   // like the live feed: starts, failures, finish
  return { evs, steps, k:0, a:agentOf(evs[0]) };
}
// the card of step k: its action's events merged, up to the next step (so it shows how it ended)
function cardAt(k) {
  const e = run.evs[run.steps[k]];
  if (e.status === 'finished') return null;
  const key = cardKeyOf(e), end = k + 1 < run.steps.length ? run.steps[k + 1] : run.evs.length;
  let c = null;
  for (let i = run.steps[k]; i < end; i++) if (cardKeyOf(run.evs[i]) === key) c = mergeCard(c, run.evs[i]);
  return c;
}
function go(k, animate = true) {
  run.k = Math.max(0, Math.min(run.steps.length - 1, k));
  const e = run.evs[run.steps[run.k]], room = roomFor(e);
  const walk = place(run.a, room, animate, playing && +speedSel.value > 1, fileKeyFor(e, room));
  showCardData(run.a, cardAt(run.k));
  pos.value = run.k;
  const what = e.status === 'prompt' ? 'new request' : e.status === 'finished' ? 'finished'
             : (e.tool || '') + (e.status === 'failed' ? ' (failed)' : '');
  label.textContent = `Step ${run.k + 1} of ${run.steps.length} · ${clock(e.ts)} · ${what}`;
  return walk || 0;
}
function tick() {
  if (!playing || !run) return;
  if (run.k >= run.steps.length - 1) { setPlaying(false); return; }
  const walk = go(run.k + 1);
  timer = setTimeout(tick, Math.max(walk + 150, 1500 / +speedSel.value));
}
function setPlaying(p) {
  playing = p;
  clearTimeout(timer);
  playBtn.textContent = p ? '⏸' : '▶';
  playBtn.setAttribute('aria-label', p ? 'Pause' : 'Play');
  if (p) {
    if (run.k >= run.steps.length - 1) go(0, false);
    timer = setTimeout(tick, 1500 / +speedSel.value);
  }
}

function start(value) {
  const r = load(value);
  if (!r || !r.steps.length) return;
  if (!replay.on) saved = allChars().map(c => ({ a:c.a, room:c.current, file:c.file, key:c.shownKey }));
  setPlaying(false);
  replay.on = true;
  document.body.classList.add('replaying');
  run = r;
  pos.max = run.steps.length - 1;
  ctl.hidden = false;
  go(0);
  setPlaying(true);
}
// leave the replay; back = put the characters where the live feed has them
export function stopReplay(back = true) {
  if (!replay.on) return;
  setPlaying(false);
  replay.on = false;
  run = null;
  document.body.classList.remove('replaying');
  ctl.hidden = true;
  pick.value = '';
  if (back && saved) for (const s of saved) { place(s.a, s.room, true, false, s.file); showCard(s.a, s.key); }
  saved = null;
}

pick.addEventListener('change', () => pick.value ? start(pick.value) : stopReplay());
playBtn.addEventListener('click', () => run && setPlaying(!playing));
$('rp-prev').addEventListener('click', () => { if (run) { setPlaying(false); go(run.k - 1); } });
$('rp-next').addEventListener('click', () => { if (run) { setPlaying(false); go(run.k + 1); } });
pos.addEventListener('input', () => { if (run) { setPlaying(false); go(+pos.value); } });
$('rp-live').addEventListener('click', () => stopReplay());
addEventListener('keydown', ev => { if (ev.key === 'Escape' && replay.on) stopReplay(); });
