import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { legacy } from '../legacy';

const OFFLINE = 'Viewer offline. Start viewer.py again to reconnect.';

export function Header() {
  const connected = useStore(s => s.connected);
  const now = useStore(s => s.now);
  const offline = connected === false;
  return (
    <header>
      <span className={connected ? 'dot live' : 'dot'} id="live"
            title={connected ? 'Connected to the viewer' : 'Not connected to the viewer'}></span>
      <h1>Claude's office</h1>
      <p id="now" className={offline || now.idle ? 'idle' : ''} role="status">{offline ? OFFLINE : now.text}</p>
      <ClearButton />
    </header>
  );
}

// Clear asks for a second click within 4 seconds, since it deletes the whole log
function ClearButton() {
  const [armed, setArmed] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const click = async () => {
    clearTimeout(timer.current);
    if (!armed) {
      setArmed(true);
      timer.current = window.setTimeout(() => setArmed(false), 4000);
      return;
    }
    setArmed(false);
    await legacy?.clearAll();
  };
  return (
    <button id="clear" className={armed ? 'danger' : undefined} onClick={click}>
      {armed ? 'Click again to delete the whole log' : 'Clear log'}
    </button>
  );
}
