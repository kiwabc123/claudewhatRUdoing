import { useEffect } from 'react';
import { startEvents } from './events';
import { startMovement } from './office/movement';
import { Header } from './components/Header';
import { Toolbar } from './components/Toolbar';
import { Workspace } from './components/Workspace';
import { ChatPanel } from './components/ChatPanel';
import { LogSection } from './components/LogSection';
import { ReplayBar } from './components/ReplayBar';
import { Office2D } from './components/Office2D';
import { Office3D } from './components/Office3D';

// The whole page. App itself has no state: components that change read the shared stores
// (./store, ./chat, ./log, ./replay, ./office/office) themselves.

export function App() {
  // the event poll feeds the log, the office and the status line; the walks play the office's queue
  useEffect(() => {
    const stopEvents = startEvents(), stopWalks = startMovement();
    return () => { stopEvents(); stopWalks(); };
  }, []);
  return (
    <>
      <Header />

      <div id="stage">
        <div id="officecol">
          <Toolbar />
          <Office3D />
          <Office2D />
          <ReplayBar />
        </div>

        <ChatPanel />
      </div>

      <LogSection />

      <Workspace />
    </>
  );
}
