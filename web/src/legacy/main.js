// Starts the page code not yet moved to React: the office, the characters' walks and the event
// poll (which feeds the activity log). Loaded by ../legacy.ts after React's first render; the 3D
// office (office3d.js) loads after it, so the page still works if the 3D view can't start.
import { place } from './office2d.js';
import { startMovement } from './movement.js';
import { startEvents } from './events.js';

// sticky things below the header need its height
new ResizeObserver(() => document.documentElement.style.setProperty('--headh', document.querySelector('header').offsetHeight + 'px'))
  .observe(document.querySelector('header'));

place('claude', 'lounge', false);
startMovement();
startEvents();
