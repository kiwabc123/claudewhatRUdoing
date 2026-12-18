// The "/" menu: pick a skill or command while typing. Also sends the message on Enter.
import { $ } from './util.js';
import { isCodex } from './agent.js';
import { lastCwd } from './chat.js';

const menu = $('cmdmenu'), promptEl = $('prompt'), askForm = $('ask');
let skills = null, skillsCwd = '', matches = [], active = 0, skillsTimer = 0;

async function loadSkills() {
  try {
    const d = await (await fetch('/skills')).json();
    skillsCwd = d.cwd;
    skills = d.ready ? d.skills : null;
    if (!d.ready) { clearTimeout(skillsTimer); skillsTimer = setTimeout(() => { loadSkills().then(updateMenu); }, 1500); }
  } catch (err) { skills = null; }
}

function menuQuery() {
  const m = /^\/(\S*)$/.exec(promptEl.value);   // only while typing the command itself
  return m ? m[1].toLowerCase() : null;
}

export function closeMenu() {
  menu.hidden = true;
  promptEl.setAttribute('aria-expanded', 'false');
  promptEl.removeAttribute('aria-activedescendant');
}

function renderMenu(note) {
  menu.replaceChildren();
  if (note) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = note;
    menu.appendChild(li);
  }
  matches.forEach((s, i) => {
    const li = document.createElement('li');
    li.id = 'cmd-' + i;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(i === active));
    li.innerHTML = '<span class="cmd"></span><span class="desc"></span>';
    li.querySelector('.cmd').textContent = '/' + s.name;
    li.querySelector('.desc').textContent = s.description;
    li.title = s.description;
    li.addEventListener('mousedown', ev => { ev.preventDefault(); pickCommand(i); });
    menu.appendChild(li);
  });
  const top = askForm.getBoundingClientRect().top;
  const below = top < 180 && window.innerHeight - promptEl.getBoundingClientRect().bottom > top;
  menu.style.bottom = below ? 'auto' : '';
  menu.style.top = below ? (promptEl.offsetTop + promptEl.offsetHeight + 4) + 'px' : '';
  const space = below ? window.innerHeight - promptEl.getBoundingClientRect().bottom : top;
  menu.style.maxHeight = Math.max(80, Math.min(300, space - 12)) + 'px';
  menu.hidden = false;
  promptEl.setAttribute('aria-expanded', 'true');
  if (matches.length) {
    promptEl.setAttribute('aria-activedescendant', 'cmd-' + active);
    $('cmd-' + active).scrollIntoView({ block:'nearest' });
  }
}

function updateMenu() {
  const q = menuQuery();
  if (q === null) return closeMenu();
  const moved = lastCwd && skillsCwd !== lastCwd;   // switched folders since the list was loaded
  if (!isCodex && (!skills || moved)) {
    matches = [];
    renderMenu('Loading your skills…');
    if (!skillsTimer || moved) loadSkills().then(() => { if (skills && skillsCwd === (lastCwd || skillsCwd)) updateMenu(); });
    return;
  }
  // names that start with the query first, then names or descriptions that contain it
  const score = s => s.name.toLowerCase().startsWith(q) ? 0 : s.name.toLowerCase().includes(q) ? 1
                   : s.description.toLowerCase().includes(q) ? 2 : 3;
  // ties keep Claude's own order, which lists your own skills before the bundled ones
  const commands = isCodex ? [
    { name:'plan', mode:'plan', description:'Switch to Plan only' },
    { name:'read-only', mode:'default', description:'Switch to Read only' },
  ] : skills;
  matches = commands.filter(s => score(s) < 3).sort((a, b) => score(a) - score(b));
  active = Math.min(active, Math.max(0, matches.length - 1));
  renderMenu(matches.length ? '' : `No skill or command matches /${q}`);
}

function pickCommand(i) {
  const s = matches[i];
  if (!s) return;
  if (isCodex) {
    $('mode').value = s.mode;
    $('mode').dispatchEvent(new Event('change'));
    promptEl.value = '';
  } else {
    promptEl.value = '/' + s.name + ' ';
  }
  closeMenu();
  promptEl.focus();
}

promptEl.addEventListener('input', () => { active = 0; updateMenu(); });
promptEl.addEventListener('blur', () => setTimeout(closeMenu, 100));

promptEl.addEventListener('keydown', ev => {
  if (!menu.hidden && !ev.isComposing) {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (matches.length) {
        active = (active + (ev.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
        renderMenu();
      }
      return;
    }
    if ((ev.key === 'Enter' || ev.key === 'Tab') && matches.length) { ev.preventDefault(); pickCommand(active); return; }
    if (ev.key === 'Escape') { ev.preventDefault(); closeMenu(); return; }
  }
  if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); askForm.requestSubmit(); }
});
