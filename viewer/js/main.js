// Entry point for the page (except the 3D office, which loads on its own in office3d.js so the
// page still works if Three.js can't be downloaded). Importing a module sets up its part of the page.
import { $ } from './util.js';
import { pickAgent, agentInUrl, modeHelp, chatAgent } from './agent.js';
import { place } from './office2d.js';
import { startMovement } from './movement.js';
import { startEvents } from './events.js';
import { startChat, resetChat, updateWorking, pollMsgs } from './chat.js';
import { closeMenu } from './commandMenu.js';
import { closeCwd } from './sessions.js';
import './images.js';

pickAgent(agentInUrl());
modeHelp();
// sticky things below the header need its height
new ResizeObserver(() => document.documentElement.style.setProperty('--headh', document.querySelector('header').offsetHeight + 'px'))
  .observe(document.querySelector('header'));

place('claude', 'lounge', false);
startMovement();
startEvents();
startChat();

// Claude / Codex links: swap the chat panel in place instead of loading a new page,
// so the 3D office isn't rebuilt (camera, models and walks stay as they are)
function switchChat(a) {
  if (a === chatAgent) return;
  pickAgent(a);
  resetChat();
  closeMenu(); closeCwd(); modeHelp(); updateWorking();
  pollMsgs();
}
for (const a of ['claude', 'codex']) $('talk-' + a).addEventListener('click', ev => {
  if (ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;   // new tab or window: let it
  ev.preventDefault();
  if (a !== chatAgent) history.pushState(null, '', '?agent=' + a);
  switchChat(a);
});
addEventListener('popstate', () => switchChat(agentInUrl()));   // browser Back / Forward
