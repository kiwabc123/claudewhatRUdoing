// Which assistant the chat box talks to. Switching only swaps the chat panel (see switchChat in
// main.js): the office, the log and the 3D view keep running, so the page is never reloaded.
import { $ } from './util.js';

export let isCodex = false, chatAgent = 'claude', chatName = 'Claude', chatApi = '';

// Claude's labels are the page's own; Codex's replace them while Codex is picked
const CHAT_LABELS = [   // [element id, property or @attribute, Codex's text]
  ['talktitle', 'textContent', 'Talk to Codex'],
  ['prompt', 'placeholder', $('prompt').placeholder.replace('Claude', 'Codex')],
  ['prompt', '@aria-label', 'Message to Codex'],
  ['mode', '@aria-label', 'Codex permissions'],
  ['cwdinput', 'placeholder', 'Pick a Codex folder or type a path'],
  ['copyresume', 'title', 'Continue this Codex chat in your terminal'],
];
const getLabel = (id, k) => k[0] === '@' ? $(id).getAttribute(k.slice(1)) : $(id)[k];
const setLabel = (id, k, v) => {
  if (k[0] !== '@') $(id)[k] = v;
  else if (v == null) $(id).removeAttribute(k.slice(1));
  else $(id).setAttribute(k.slice(1), v);
};
for (const l of CHAT_LABELS) l.push(getLabel(l[0], l[1]));   // [3]: Claude's text
const claudeMode0 = $('mode').options[0].text, claudeDrop = $('drophint').firstChild.textContent;

export function pickAgent(a) {
  isCodex = a === 'codex';
  chatAgent = isCodex ? 'codex' : 'claude';
  chatName = isCodex ? 'Codex' : 'Claude';
  chatApi = isCodex ? '/codex' : '';
  for (const [id, k, codexText, claudeText] of CHAT_LABELS) setLabel(id, k, isCodex ? codexText : claudeText);
  $('mode').options[0].text = isCodex ? 'Read only' : claudeMode0;
  $('drophint').firstChild.textContent = isCodex
    ? 'Drop or paste images here, then include their labels in your message to Codex. ' : claudeDrop;
  $('chatcol').classList.toggle('codex-chat', isCodex);
  for (const x of ['claude', 'codex']) {
    if (x === chatAgent) $('talk-' + x).setAttribute('aria-current', 'page');
    else $('talk-' + x).removeAttribute('aria-current');
  }
}
export const agentInUrl = () => new URLSearchParams(location.search).get('agent') === 'codex' ? 'codex' : 'claude';

// short labels in the mode menu, the full meaning on hover
const MODE_HELP = { codex:{
  default:'Codex can inspect files. Requests needing approval are skipped.',
  acceptEdits:'Codex can edit workspace files and run sandboxed commands.',
  auto:'Codex uses automatic approval review with workspace write access.',
  plan:'Codex inspects files in read-only mode and proposes a plan.',
}, claude:{
  default:'Skip unapproved actions — Claude skips anything that would need your approval',
  acceptEdits:'Allow edits: Claude may change files, but skips other actions that need approval',
  auto:'Auto: Claude decides what is safe to run without asking',
  plan:'Plan only: Claude looks around and proposes a plan, changing nothing',
} };
export const modeHelp = () => { $('mode').title = MODE_HELP[chatAgent][$('mode').value]; };
$('mode').addEventListener('change', modeHelp);
