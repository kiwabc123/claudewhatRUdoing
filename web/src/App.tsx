import { useEffect } from 'react';
import { startLegacy } from './legacy';
import { Header } from './components/Header';
import { Toolbar } from './components/Toolbar';
import { Workspace } from './components/Workspace';
import { ChatPanel } from './components/ChatPanel';
import { LogSection } from './components/LogSection';
import { ReplayBar } from './components/ReplayBar';

// The move to React goes a panel at a time. Everything is a component except the 2D and 3D
// office: its two boxes are still markup here that the original page code in ./legacy (plain ES
// modules that find their elements by id) fills after the first render.
// App itself has no state, so it never re-renders over what that code changes: components that
// change read the shared store (./store) themselves.

export function App() {
  useEffect(() => { startLegacy(); }, []);
  return (
    <>
      <Header />

      <div id="stage">
        <div id="officecol">
          <Toolbar />
          <div id="office3d" role="img" aria-label="3D office"></div>
          <div id="office"></div>
          <ReplayBar />
        </div>

        <ChatPanel />
      </div>

      <LogSection />

      <Workspace />
    </>
  );
}
