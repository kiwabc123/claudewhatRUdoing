// Switch the folder the assistant works in, and optionally continue one of that folder's saved chats.
import { $, ago } from './util.js';
import { chatApi } from './agent.js';
import { lastCwd, lastSession, post } from './chat.js';

let sessionsFor = null, sessionsTimer = 0;
async function loadSessions() {
  const cwd = $('cwdinput').value.trim(), pick = $('sessionpick');
  if (cwd === sessionsFor) return;
  sessionsFor = cwd;
  pick.length = 1;   // keep "Start a new chat"
  if (!cwd) return;
  try {
    const d = await (await fetch(chatApi + '/sessions?cwd=' + encodeURIComponent(cwd))).json();
    if (cwd !== sessionsFor) return;   // the folder changed while loading
    for (const s of d.sessions) {
      const label = s.title + ' (' + ago(s.mtime) + (s.id === lastSession ? ', this chat' : '') + ')';
      pick.add(new Option(label, s.id, false, s.id === lastSession));
    }
    if (!d.sessions.length) pick.options[0].text = 'Start a new chat (no saved chats in this folder)';
    else pick.options[0].text = 'Start a new chat';
  } catch (err) { /* leave just "Start a new chat" */ }
}
$('cwdbrowse').onclick = async ev => {
  const button = ev.currentTarget, input = $('cwdinput');
  button.disabled = true;
  try {
    const response = await fetch('/pick-folder', {
      method:'POST', headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ cwd:input.value })
    });
    if (!response.ok) throw new Error();
    const { path } = await response.json();
    if (path && !$('cwdform').hidden) {
      input.value = path;
      loadSessions();
    }
  } catch {
    alert('Could not open the folder picker. Restart the viewer or type the path manually.');
  } finally {
    button.disabled = false;
  }
};

$('cwdinput').addEventListener('input', () => { clearTimeout(sessionsTimer); sessionsTimer = setTimeout(loadSessions, 300); });
$('cwdinput').addEventListener('change', loadSessions);
$('sessionpick').addEventListener('change', () => {
  $('cwdopen').textContent = $('sessionpick').value ? 'Continue this chat' : 'Open';
});

export function closeCwd() { $('cwdform').hidden = true; $('cwd').hidden = $('cwdedit').hidden = false; }
$('cwdedit').onclick = async () => {
  $('cwdinput').value = lastCwd;
  sessionsFor = null;
  $('cwdopen').textContent = 'Open';
  $('cwdform').hidden = false;
  $('cwd').hidden = $('cwdedit').hidden = true;
  $('cwdinput').focus();
  loadSessions();
  try {
    const d = await (await fetch(chatApi + '/projects')).json();
    $('projects').replaceChildren(...d.projects.map(p => new Option(ago(p.mtime) + ', ' + p.count + ' chats', p.cwd)));
  } catch (err) { /* typing a path still works */ }
};
$('cwdcancel').onclick = closeCwd;
$('cwdform').onsubmit = async ev => {
  ev.preventDefault();
  const path = $('cwdinput').value, session = $('sessionpick').value;
  if (session === lastSession && path.trim() === lastCwd) return closeCwd();   // already here
  if (await post(session ? '/resume' : '/cwd', { path, session })) closeCwd();
};
