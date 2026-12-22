import { useEffect } from 'react';
import { startLegacy } from './legacy';
import { Header } from './components/Header';
import { Toolbar } from './components/Toolbar';
import { Workspace } from './components/Workspace';
import { ChatPanel } from './components/ChatPanel';

// The move to React goes a panel at a time. The header, toolbar (with the agents' badges), chat
// and Workspace are components; the office and the activity log are still markup here that the
// original page code in ./legacy (plain ES modules that find their elements by id) runs after the
// first render.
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
        </div>

        <ChatPanel />
      </div>

      <div className="sectionhead">
        <h2>Activity log</h2>
        <input id="search" type="search" placeholder="Search the log" aria-label="Search the log" />
        <select id="filter" aria-label="Show">
          <option value="all">All actions</option>
          <option value="failed">Failed only</option>
          <option value="running">Still running</option>
        </select>
      </div>
      <div id="empty">No activity yet. Ask Claude something above, or start a task in Claude Code.</div>
      <div id="nomatch" hidden>Nothing in the log matches this search or filter.</div>
      <div id="feed"></div>

      <Workspace />
    </>
  );
}
