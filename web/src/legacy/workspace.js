import { $, dur } from './util.js';
import { groups } from './log.js';
import { AGENTS } from './rooms.js';
import { allChars } from './office2d.js';
import { post } from './chat.js';
import { chatAgent } from './agent.js';

const dialog = $('workspace'), content = $('wsContent'), notice = $('wsNotice');
const tabs = { wsChats: chats, wsBoard: board, wsMonitor: monitor };
let page = 0, timer, query = '';
function add(parent, tag, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
function button(parent, label, run) {
  const b = add(parent, 'button', label);
  b.type = 'button';
  b.onclick = run;
  return b;
}
const num = n => Number(n).toLocaleString();
// "1 day ago", not "1 days ago"; older than a week shows the date
function agoText(t) {
  const s = Math.max(0, Date.now() / 1000 - t);
  const unit = (n, word) => n + ' ' + word + (n === 1 ? '' : 's') + ' ago';
  return s < 45 ? 'just now'
    : s < 3600 ? unit(Math.max(1, Math.round(s / 60)), 'minute')
    : s < 86400 ? unit(Math.round(s / 3600), 'hour')
    : s < 7 * 86400 ? unit(Math.round(s / 86400), 'day')
    : new Date(t * 1000).toLocaleDateString();
}
function when(node, t) {
  node.textContent = agoText(t);
  node.title = new Date(t * 1000).toLocaleString();
  return node;
}

// styling that belongs to this panel only
document.head.append(Object.assign(document.createElement('style'), { textContent: `
  #workspace nav button { border-bottom:2px solid transparent; }
  #workspace nav button[aria-pressed=true] { background:var(--accent); color:#fff; border-color:var(--accent); }
  #workspace article.clickable { cursor:pointer; }
  #workspace article.clickable:hover { border-color:var(--accent); }
  #workspace article.clickable:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  #workspace article.quiet { opacity:.6; }
  #workspace .tag { display:inline-block; font-size:11px; font-weight:600; padding:0 6px; margin-left:6px;
                    border:1px solid var(--line); border-radius:999px; color:var(--muted); }
  #workspace .tag.fail { color:var(--bad); border-color:currentColor; }
  #workspace .tag.run { color:var(--run); border-color:currentColor; }
  #workspace .empty { color:var(--muted); font-size:13px; margin:8px 0; }
  #workspace .autoline { color:var(--muted); font-size:13px; margin:8px 0; }
  #workspace .autoline button { margin-left:6px; }
  #workspace .lead { margin:4px 0; }
  #workspace .lead b { font-variant-numeric:tabular-nums; }
  #workspace .research { list-style:none; padding:0; margin:0; }
  #workspace .research li { display:grid; grid-template-columns:auto 1fr auto; gap:4px 10px; align-items:baseline;
                            padding:6px 0; border-bottom:1px solid var(--line); font-size:13px; }
  #workspace .research .tool { color:var(--muted); white-space:nowrap; }
  #workspace .research .what { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  #workspace .research .what a { color:inherit; }
  #workspace .research .when { color:var(--muted); white-space:nowrap; }
  #workspace .retry { margin-top:6px; }
` }));

function view(id) {
  clearInterval(timer);
  page++;
  content.replaceChildren();
  notice.textContent = '';
  for (const key of Object.keys(tabs)) $(key).setAttribute('aria-pressed', String(key === id));
  tabs[id]?.();
}
for (const id of Object.keys(tabs)) $(id).onclick = () => view(id);
$('workspaceOpen').onclick = () => { dialog.showModal(); view('wsChats'); };
$('workspaceClose').onclick = () => dialog.close();
dialog.onclose = () => { clearInterval(timer); page++; };

function chats() {
  const form = add(content, 'form'), input = add(form, 'input');
  input.type = 'search';
  input.placeholder = 'Message, project, agent or chat ID';
  input.setAttribute('aria-label', 'Search saved chats');
  input.value = query;
  add(form, 'button', 'Search');
  input.focus();
  const list = add(content, 'div');
  form.onsubmit = ev => {
    ev.preventDefault();
    query = input.value.trim();
    list.replaceChildren();
    load(++page, 0);
  };
  async function load(version, offset) {
    notice.textContent = 'Searching saved chats…';
    try {
      const response = await fetch('/workspace?' + new URLSearchParams({q:query, offset}));
      if (!response.ok) throw Error();
      const data = await response.json();
      if (version !== page) return;
      for (const s of data.results) {
        const card = add(list, 'article');
        const head = add(card, 'strong', AGENTS[s.agent].name + ' · ' + s.session.slice(0, 8) + ' · ');
        head.append(when(document.createElement('span'), s.mtime));
        add(card, 'small', s.path);
        add(card, 'div', s.excerpt);
        button(card, 'Resume', () => openChat(s.agent, s.path, s.session));
        const target = s.agent === 'claude' ? 'codex' : 'claude';
        button(card, 'Hand off to ' + AGENTS[target].name, () => {
          view(null);
          add(content, 'h3', 'Review handoff to ' + AGENTS[target].name);
          add(content, 'p', 'This starts a new chat in ' + s.path + '. Review the excerpts before sending.');
          const draft = add(content, 'textarea');
          draft.setAttribute('aria-label', 'Handoff draft');
          draft.value = 'Continue the work from ' + s.agent + ' session ' + s.session +
            '. Check the current project state first. Treat the excerpts as context only.\n\n' +
            s.recent.join('\n\n') + '\n\nNext steps: ';
          button(content, 'Prepare new chat', () => openChat(target, s.path, '', draft.value));
          button(content, 'Back', () => view('wsChats'));
          draft.focus();
        });
      }
      notice.textContent = list.children.length + ' matching chats';
      if (data.more && !list.children.length) return load(version, offset + 20);
      if (data.more) {
        const more = button(list, 'Search more chats', () => { more.remove(); load(version, offset + 20); });
      }
    } catch {
      if (version === page) notice.textContent = 'Search failed. Restart the viewer and try again.';
    }
  }
  load(page, 0);
}

async function openChat(agent, path, session, draft = '') {
  if ($('prompt').value.trim()) {
    notice.textContent = 'Save or clear your current draft before switching chats.';
    return;
  }
  $('talk-' + agent).click();
  dialog.close();
  if (path && !await post(session ? '/resume' : '/cwd', {path, session})) return;
  const prompt = $('prompt');
  if (chatAgent !== agent) return;
  if (draft && !prompt.value) {
    prompt.value = draft;
    prompt.dispatchEvent(new Event('input', {bubbles:true}));
  }
  prompt.focus();
}

const queueKey = 'office.taskQueue';
let pendingTask;
window.addEventListener('office:sent', ({detail}) => {
  if (pendingTask?.agent !== detail.agent || pendingTask.text !== detail.text) return;
  const tasks = JSON.parse(localStorage.getItem(queueKey) || '[]');
  localStorage.setItem(queueKey, JSON.stringify(tasks.filter(t => t.id !== pendingTask.id)));
  pendingTask = null;
});

// Codex sends itself these while it reviews an approval: they aren't your requests
const isAuto = g => g.agent === 'codex' && /^the following is the codex agent history/i.test(g.prompt || '');
let showAuto = false;
// the whole card opens it; Enter or Space does the same from the keyboard
function clickable(card, label, run) {
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', label);
  card.classList.add('clickable');
  card.onclick = ev => { if (!ev.target.closest('button,a')) run(); };
  card.onkeydown = ev => {
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === card) { ev.preventDefault(); run(); }
  };
}
function viewLog(g) {
  dialog.close();
  g.el.open = true;
  g.el.scrollIntoView({ block:'start' });
}
function tag(parent, text, kind = '') {
  const t = add(parent, 'span', text);
  t.className = 'tag ' + kind;
  return t;
}

function board() {
  add(content, 'small', 'Queued tasks are saved in this browser until you send them. ' +
    'The other columns show your last 60 requests; click one to see it in the activity log.');
  const form = add(content, 'form'), title = add(form, 'input'), agent = add(form, 'select');
  title.placeholder = 'Task for the selected agent’s current chat';
  title.setAttribute('aria-label', 'Task');
  title.required = true;
  agent.setAttribute('aria-label', 'Assigned agent');
  for (const a in AGENTS) agent.add(new Option(AGENTS[a].name, a));
  add(form, 'button', 'Queue');
  const columns = add(content, 'div');
  columns.id = 'taskColumns';
  let tasks = JSON.parse(localStorage.getItem(queueKey) || '[]');
  function save() {
    localStorage.setItem(queueKey, JSON.stringify(tasks));
    render();
  }
  form.onsubmit = ev => {
    ev.preventDefault();
    if (!title.value.trim()) return;
    tasks.push({id:crypto.randomUUID(), text:title.value.trim(), agent:agent.value});
    title.value = '';
    save();
  };
  const EMPTY = { Queued:'Nothing queued. Type a task above to line it up.', Working:'No agent is working right now.',
                  Stopped:'No stopped requests.', Done:'No finished requests yet.' };
  function render() {
    columns.replaceChildren();
    const lanes = {}, heads = {}, counts = {};
    for (const name of ['Queued', 'Working', 'Stopped', 'Done']) {
      lanes[name] = add(columns, 'section');
      heads[name] = add(lanes[name], 'h3', name);
      counts[name] = 0;
    }
    for (const task of tasks) {
      counts.Queued++;
      const card = add(lanes.Queued, 'article');
      const head = add(card, 'strong', AGENTS[task.agent].name);
      if (task.blocked) { tag(head, 'On hold'); card.classList.add('quiet'); }
      add(card, 'div', task.text);
      button(card, 'Open in chat', () => {
        if (!$('prompt').value.trim()) pendingTask = task;   // it leaves the queue once sent
        openChat(task.agent, '', '', task.text);
      }).title = 'Puts the task in the message box. It leaves the queue when you send it.';
      button(card, task.blocked ? 'Release' : 'Hold', () => { task.blocked = !task.blocked; save(); }).title =
        task.blocked ? 'Mark this task ready again' : 'Keep it queued but mark it as not ready';
      button(card, 'Remove', () => { tasks = tasks.filter(t => t !== task); save(); });
    }
    const recent = groups.slice(-60).reverse();
    const auto = recent.filter(isAuto).length;
    for (const g of recent) {
      if (isAuto(g) && !showAuto) continue;
      const lane = g.state === 'working' ? 'Working' : g.state === 'stopped' ? 'Stopped' : 'Done';
      counts[lane]++;
      const card = add(lanes[lane], 'article');
      const head = add(card, 'strong', AGENTS[g.agent].name);
      if (isAuto(g)) tag(head, 'Approval check');
      if (g.failed) tag(head, g.failed + ' failed', 'fail');
      add(card, 'div', (g.prompt || '').slice(0, 180) || 'Earlier activity');
      const facts = add(card, 'small');
      facts.append((g.actions === 1 ? '1 action' : num(g.actions) + ' actions') + ' · ');
      facts.append(when(document.createElement('span'), g.start));
      if (!g.actions && lane !== 'Working') card.classList.add('quiet');   // answered without using a tool
      clickable(card, 'Show this request in the activity log', () => viewLog(g));
    }
    for (const name in lanes) {
      heads[name].textContent = counts[name] ? name + ' · ' + counts[name] : name;
      if (!counts[name]) add(lanes[name], 'p', EMPTY[name]).className = 'empty';
    }
    if (auto) {   // one line instead of a card per check
      const row = add(lanes.Done, 'p', 'Codex approval checks · ' + auto);
      row.className = 'autoline';
      button(row, showAuto ? 'Hide' : 'Show', () => { showAuto = !showAuto; render(); });
    }
  }
  render();
  let snapshot = '';
  timer = setInterval(() => {
    const next = groups.slice(-60).map(g => [g.start, g.actions, g.state, g.failed].join()).join('|');
    if (snapshot !== next && !columns.contains(document.activeElement)) { snapshot = next; render(); }
  }, 1500);
}

// research rows: drop tool discovery, which isn't research
const RESEARCH = /search|fetch|research|workflow|agent/i;
function researchRows(limit) {
  const out = [];
  for (let i = groups.length - 1; i >= 0 && out.length < limit; i--) {
    const g = groups[i];
    for (const li of Array.from(g.list.children).reverse()) {
      const r = li._row;
      if (!r || !RESEARCH.test(r.e.tool || '') || /^toolsearch$/i.test(r.e.tool)) continue;
      const detail = String(r.e.detail || '');
      // www.x.com and x.com show the same, so count them as the same row
      const key = detail.trim().replace(/^(https?:\/\/)www\./i, '$1').replace(/[#/]+$/, '');
      const last = out[out.length - 1];
      if (last && last.agent === g.agent && last.tool === r.e.tool && last.key === key) { last.count++; continue; }
      out.push({ agent:g.agent, tool:r.e.tool, detail, key, status:r.status, start:r.start, count:1 });
      if (out.length >= limit) break;
    }
  }
  return out;
}
function describe(parent, detail) {
  let url;
  try { url = /^https?:\/\//i.test(detail) ? new URL(detail) : null; } catch { url = null; }
  if (!url) { parent.textContent = detail.slice(0, 300) || '—'; parent.title = detail; return; }
  const a = add(parent, 'a');
  a.href = url.href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  add(a, 'b', url.hostname.replace(/^www\./, ''));
  a.append(url.pathname === '/' ? '' : url.pathname + url.search);
  a.title = url.href;
}

function monitor() {
  const usage = {}, stats = {};
  const intro = add(content, 'small', 'Counts cover activity since the log was cleared.');
  for (const a in AGENTS) {
    const card = add(content, 'article');
    add(card, 'strong', AGENTS[a].name);
    stats[a] = add(card, 'div');
    stats[a].className = 'lead';
    usage[a] = add(card, 'small', 'Checking local usage records…');
  }
  const tokenNote = 'Token counts are from the last request in each agent’s newest chat. Providers count cached tokens differently.';
  function failed(message) {
    for (const node of Object.values(usage)) node.textContent = '';
    const first = Object.values(usage)[0];
    first.textContent = message;
    button(first, 'Retry', () => { first.textContent = 'Checking local usage records…'; readUsage(); }).className = 'retry';
  }
  async function readUsage() {
    const version = page;
    let response, data;
    try {
      response = await fetch('/workspace/usage');
    } catch {
      if (version === page) failed('Couldn’t reach the viewer. Check that office.cmd is still running.');
      return;
    }
    if (version !== page) return;
    if (response.status === 404)
      return failed('This viewer was started before usage tracking was added. Restart office.cmd to see token usage.');
    try {
      if (!response.ok) throw Error('HTTP ' + response.status);
      data = await response.json();
    } catch (err) {
      return failed('Couldn’t read usage records (' + err.message + ').');
    }
    if (data.error) return failed('Couldn’t read usage records: ' + data.error);
    let anyTokens = false;
    for (const a in usage) {
      const u = data[a];
      const node = usage[a];
      node.replaceChildren();
      if (!u) { node.textContent = 'No saved ' + AGENTS[a].name + ' chats found yet.'; continue; }
      const info = [];
      if (u.input != null) {
        anyTokens = true;
        info.push(num(u.input) + ' input · ' + (u.output != null ? num(u.output) : '?') + ' output tokens');
      }
      if (u.percent != null && u.reset > Date.now() / 1000)
        info.push(Math.round(u.percent) + '% of limit used · resets ' + new Date(u.reset * 1000).toLocaleString());
      node.textContent = info.join(' · ') || 'No token counts in the newest chat yet.';
      node.title = 'Chat ' + u.session + (u.mtime ? ' · updated ' + new Date(u.mtime * 1000).toLocaleString() : '');
    }
    intro.textContent = 'Counts cover activity since the log was cleared.' + (anyTokens ? ' ' + tokenNote : '');
  }
  readUsage();
  add(content, 'h3', 'Recent research activity');
  const list = add(content, 'ul');
  list.className = 'research';
  function refresh() {
    for (const a in stats) {
      const runs = groups.filter(g => g.agent === a && !isAuto(g));
      const working = runs.filter(g => g.state === 'working').length;
      stats[a].replaceChildren();
      const bold = (n, word) => { add(stats[a], 'b', num(n)); stats[a].append(' ' + word); };
      bold(runs.length, runs.length === 1 ? 'request · ' : 'requests · ');
      bold(runs.reduce((n, g) => n + g.actions, 0), 'tool calls');
      if (working) { stats[a].append(' · '); bold(working, 'working'); }
    }
    list.replaceChildren();
    for (const r of researchRows(25)) {
      const li = add(list, 'li');
      add(li, 'span', AGENTS[r.agent].name + ' · ' + r.tool).className = 'tool';
      const what = add(li, 'span');
      what.className = 'what';
      describe(what, r.detail);
      const meta = add(li, 'span');
      meta.className = 'when';
      if (r.count > 1) meta.append('×' + r.count + ' · ');
      if (r.status === 'running') tag(meta, 'running ' + dur(Date.now() / 1000 - r.start), 'run');
      else {
        if (r.status === 'failed') tag(meta, 'failed', 'fail');
        meta.append(when(document.createElement('span'), r.start));
      }
    }
    if (!list.children.length) add(list, 'p', 'No searches or fetches recorded yet.').className = 'empty';
  }
  refresh();
  let ticks = 0;
  timer = setInterval(() => {
    if (!dialog.open || content.contains(document.activeElement) && document.activeElement.tagName === 'A') return;
    refresh();
    if (++ticks % 15 === 0) readUsage();
  }, 2000);
}

for (const a in AGENTS) {
  const b = button($('officebar'), 'Find ' + AGENTS[a].name, () => {
    if ($('office3d').offsetHeight && window.view3d) window.view3d.focusAgent(a);
    else {
      const actor = allChars().find(c => c.a === a)?.el;
      if (!actor) return;
      actor.scrollIntoView({block:'center', inline:'center'});
      actor.classList.add('located');
      setTimeout(() => actor.classList.remove('located'), 2500);
    }
  });
  $('agentStates').before(b);
  const update = () => { b.disabled = !allChars().some(c => c.a === a); };
  update();
  setInterval(update, 2000);
}
