// The chat panel: prompts run as a background `claude -p` (or `codex exec`) in viewer.py,
// and the replies are polled from /chat (or /codex/chat).
import { $, fmt, oneAtATime } from './util.js';
import { isCodex, chatAgent, chatName, chatApi } from './agent.js';
import { nowBy, onStatusChange } from './status.js';
import { md, withImageRefs } from './text.js';

const msgs = $('msgs'), promptEl = $('prompt'), askForm = $('ask');
const who = { you:'You', claude:'Claude', codex:'Codex', error:'Error' };
let chatEpoch = 0, chatNext = 0, chatBusy = false;
export let lastCwd = '', lastSession = '';

export function addMsg(m) {
  const d = document.createElement('div');
  d.className = 'msg ' + m.role;
  if (who[m.role]) {
    const w = document.createElement('span');
    w.className = 'who'; w.textContent = who[m.role] + ', ' + fmt(m.ts);
    d.appendChild(w);
  }
  const body = document.createElement('div');
  body.className = 'body';
  if (m.role === chatAgent) { body.classList.add('md'); body.innerHTML = md(m.text); }
  else if (m.role === 'you') withImageRefs(body, m.text);
  else body.textContent = m.text;
  d.appendChild(body);
  const atBottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 40;
  msgs.appendChild(d);
  if (atBottom) msgs.scrollTop = msgs.scrollHeight;
}

export function updateWorking() {
  $('working').hidden = !chatBusy;
  $('working').textContent = chatName + ' is working. ' + (nowBy[chatAgent] && !nowBy[chatAgent].idle ? nowBy[chatAgent].text : 'Starting up…');
}
onStatusChange(updateWorking);

async function pollChat() {
  try {
    const epoch = chatEpoch;
    const d = await (await fetch(chatApi + '/chat?since=' + chatNext)).json();
    if (epoch !== chatEpoch) return;
    if (d.next < chatNext) { msgs.innerHTML = ''; chatNext = 0; return pollChat(); }  // new chat started
    d.messages.forEach(addMsg);
    chatNext = d.next;
    chatBusy = d.busy;
    lastCwd = d.cwd;
    lastSession = d.session || '';
    $('copyresume').hidden = !lastSession;
    $('send').disabled = d.busy;
    $('stop').hidden = !d.busy;
    $('newchat').disabled = d.busy || !d.resumed;
    $('cwdedit').disabled = d.busy;
    $('cwd').textContent = chatName + ' works in ' + d.cwd + (d.resumed ? '. Follow-ups continue this chat.' : '');
    updateWorking();
  } catch (err) { /* the event poll already shows that the viewer is offline */ }
}
// the guarded poll, so a manual poll never overlaps the timer's
export const pollMsgs = oneAtATime(pollChat);
export function startChat() { pollMsgs(); setInterval(pollMsgs, 1000); }

// forget the chat on screen, e.g. after switching between Claude and Codex
export function resetChat() {
  chatEpoch++;                       // drop a reply still on its way from the other chat
  msgs.replaceChildren();
  chatNext = 0; chatBusy = false; lastCwd = ''; lastSession = '';
}

export async function post(path, body) {
  try {
    const r = await fetch(chatApi + path, { method:'POST', headers:{ 'Content-Type':'application/json' },
                                  body:JSON.stringify(body || {}) });
    const d = await r.json().catch(() => ({
      error:'The running viewer.py is an older version. Stop it (Ctrl+C) and start it again.' }));
    if (!d.error && ['/resume','/new','/cwd'].includes(path)) {
      chatEpoch++;
      msgs.replaceChildren();
      chatNext = 0;
    }
    if (d.error) addMsg({ role:'error', text:d.error, ts:Date.now() / 1000 });
    return !d.error;
  } catch (err) {
    addMsg({ role:'error', text:'The viewer is offline. Start viewer.py again.', ts:Date.now() / 1000 });
    return false;
  } finally { pollMsgs(); }
}

askForm.onsubmit = async ev => {
  ev.preventDefault();
  const text = promptEl.value.trim();
  if (!text) return;
  const agent = chatApi ? 'codex' : 'claude';
  if (await post('/ask', { prompt:text, mode:$('mode').value })) {
    promptEl.value = '';
    window.dispatchEvent(new CustomEvent('office:sent', {detail:{agent, text}}));
  }
};
$('stop').onclick = () => post('/stop');
$('newchat').onclick = () => post('/new');

// copy a command that continues this chat in the terminal (`;` works in PowerShell and bash)
$('copyresume').onclick = async () => {
  const btn = $('copyresume'), cmd = `cd '${lastCwd.replaceAll("'", "''")}'; ${isCodex ? 'codex resume' : 'claude --resume'} ${lastSession}`;
  try {
    await navigator.clipboard.writeText(cmd);
    btn.textContent = 'Copied. Paste it in a terminal';
    setTimeout(() => { btn.textContent = 'Copy resume command'; }, 2500);
  } catch (err) {
    addMsg({ role:'note', text:'Copy failed. Run this in a terminal to continue the chat:\n' + cmd, ts:Date.now() / 1000 });
  }
};
