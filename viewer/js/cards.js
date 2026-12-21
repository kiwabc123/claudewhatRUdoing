// The activity card shown above a character: what it is doing right now.
// Each action's start and finish events are merged under its id, so a card that is
// already showing updates in place: the dot becomes ✓ or ✕ and a command's output appears.
import { el, baseName, folderOf, shortDir } from './util.js';
import { roomOf, agentOf, AGENTS } from './rooms.js';
import { char, setBubble } from './office2d.js';

const cards = new Map();

export function trackCard(e) {
  if (e.status === 'finished') return null;
  const key = cardKeyOf(e);
  const old = cards.get(key);
  cards.delete(key);                                   // re-insert: newest last, oldest pruned
  cards.set(key, mergeCard(old, e));
  if (cards.size > 300) cards.delete(cards.keys().next().value);
  return key;
}

export function showCard(a, key) {
  char(a).shownKey = key;
  showCardData(a, (key && cards.get(key)) || null);
}

// show a card built from an action's merged events (also used by replays), and tell the
// 3D office what the character is doing, so the props there can show it too
export function showCardData(a, c) {
  setBubble(a, c ? buildCard(c) : null);
  if (window.view3d && window.view3d.activity) window.view3d.activity(a, c, c ? roomOf(c).id : null);
}

// the key an event's card is kept under: its action's id, or its prompt
export const cardKeyOf = e => e.status === 'prompt' ? 'prompt:' + e.ts : e.id || 'ts:' + e.ts;
export const mergeCard = (old, e) => old ? { ...old, ...e, tool:old.tool || e.tool, info:{ ...old.info, ...e.info } }
                                         : { ...e, info:{ ...e.info } };

export const clearCards = () => cards.clear();

function buildCard(c) {
  const i = c.info || {}, room = roomOf(c), card = el('div', 'card');
  const head = el('div', 'ch'), title = el('span', 'ct');
  head.append(el('span', 'ci', room.icon));
  if (agentOf(c) !== 'claude') {
    card.classList.add(agentOf(c));
    card.style.setProperty('--ac', AGENTS[agentOf(c)].color);
    head.append(el('span', 'who', AGENTS[agentOf(c)].name));
  }
  head.append(title);
  const verbName = (verb, name) => { title.append(verb + ' '); title.append(el('b', '', name)); };
  const lines = (cls, arr, mark) => (arr || []).map(t => el('span', cls, mark + t));
  let extra = [];

  if (c.status === 'prompt') {
    title.textContent = 'New request';
    extra.push(el('div', 'cx', c.detail || ''));
  } else if (room.id === 'coding' && i.path) {
    const verb = c.tool === 'Write' ? (i.new ? 'Creating' : 'Writing') : c.tool === 'Delete' ? 'Deleting' : 'Editing';
    verbName(verb, baseName(i.path));
    if (i.edits > 1) head.append(el('span', 'tag', i.edits + ' edits'));
    if (i.add != null || i.rm != null) {
      const n = el('span', 'cn');
      if (i.add) n.append(el('span', 'a', '+' + i.add));
      if (i.add && i.rm) n.append(' ');
      if (i.rm) n.append(el('span', 'r', '−' + i.rm));
      head.append(n);
    }
    extra.push(el('div', 'cf', folderOf(i)));
    const diff = [...lines('m', i.minus, '- '), ...lines('p', i.plus, c.tool === 'Write' ? '  ' : '+ ')];
    if (diff.length) { const pre = el('pre'); pre.append(...diff); extra.push(pre); }
  } else if (i.cmd) {
    title.textContent = i.desc || (c.tool === 'PowerShell' ? 'Running PowerShell' : 'Running a command');
    if (i.bg) head.append(el('span', 'tag', 'background'));
    extra.push(el('pre', 'cmd', (c.tool === 'PowerShell' ? 'PS> ' : '$ ') + i.cmd));
    if (i.cwd) extra.push(el('div', 'cf', 'in ' + shortDir(i.cwd)));
    if (i.out && i.out.length) { const pre = el('pre', 'out'); pre.append(...lines('', i.out, '')); extra.push(pre); }
  } else if (i.path) {
    verbName(room.id === 'library' ? 'Reading' : c.tool, baseName(i.path));
    extra.push(el('div', 'cf', folderOf(i)));
  } else {
    // older log entries, and tools with no extra details: the tool and what it was given
    title.append(el('b', '', c.tool || 'Working'));
    if (c.detail) extra.push(el('div', 'cx', c.detail));
  }
  if (c.status !== 'prompt') head.append(el('span', 'cs ' + (c.status === 'failed' ? 'failed' : c.status === 'running' ? 'running' : 'done')));
  if (c.status === 'failed') {
    card.classList.add('failed');
    const first = String(c.error || '').split('\n').find(s => s.trim()) || 'Failed';
    extra.push(el('div', 'ce', first.trim()));
  }
  card.append(head, ...extra.filter(n => n.textContent || n.tagName === 'PRE'));
  card.title = c.full || c.detail || '';
  return card;
}
