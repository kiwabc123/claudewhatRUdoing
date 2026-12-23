import { useEffect } from 'react';
import { AGENT_IDS, AGENT_NAMES, setState, useStore, type AgentId, type AgentState } from '../store';
import { useSavedSetting } from '../hooks';
import { LIGHTING, view3d, type Lighting } from '../office/view3d';
import { allChars } from '../office/office';

const LIGHTING_NAMES: Record<Lighting, string> = { auto: 'Auto', day: 'Day', sunset: 'Sunset', night: 'Night' };
const LEGEND_2D = 'Numbers count the actions in each room since the log was last cleared.';
const LEGEND_3D = 'Each block in the middle is a file. Hover one to see it, click it to find it in the log. '
  + 'Drag to rotate, scroll to zoom.';

/** The bar above the office: Workspace, the 3D view's settings, Find buttons and agent badges. */
export function Toolbar() {
  const has3d = useStore(s => s.has3d);
  // saved under the same keys as before the move to React
  const [view, setView] = useSavedSetting('activity-feed-view', '3d', ['2d', '3d'] as const);
  const [detail, setDetail] = useSavedSetting('activity-feed-carddetail', '0', ['0', '1'] as const);
  const [lighting, setLighting] = useSavedSetting<Lighting>('activity-feed-lighting', 'auto', LIGHTING);
  const flat = view === '2d';
  const show3dControls = has3d && !flat;

  // hand the settings to the 3D office once it has loaded, and whenever they change
  useEffect(() => { if (has3d) view3d()?.setFlat(flat); }, [has3d, flat]);
  useEffect(() => { if (has3d) view3d()?.setDetail(detail === '1'); }, [has3d, detail]);
  useEffect(() => { if (has3d) view3d()?.setLighting(lighting); }, [has3d, lighting]);

  return (
    <div id="officebar">
      <button id="workspaceOpen" aria-haspopup="dialog" onClick={() => setState({ workspaceOpen: true })}>
        Workspace
      </button>
      {has3d && <button id="view" onClick={() => setView(flat ? '3d' : '2d')}>{flat ? '3D view' : '2D view'}</button>}
      {show3dControls && <>
        <button id="resetview" onClick={() => view3d()?.resetView()}>Reset view</button>
        <button id="carddetail" aria-pressed={detail === '1'} onClick={() => setDetail(detail === '1' ? '0' : '1')}>
          {detail === '1' ? 'Short cards' : 'Card details'}
        </button>
        <select aria-label="Office lighting" value={lighting}
                title="Auto uses local time. Sunset starts at 5 PM and night begins at 6 PM."
                onChange={e => setLighting(e.target.value as Lighting)}>
          {LIGHTING.map(mode => <option key={mode} value={mode}>{LIGHTING_NAMES[mode]}</option>)}
        </select>
      </>}
      {AGENT_IDS.map(a => <FindButton key={a} agent={a} />)}
      <AgentStates />
      <span id="legend">{show3dControls ? LEGEND_3D : LEGEND_2D}</span>
    </div>
  );
}

function FindButton({ agent }: { agent: AgentId }) {
  const present = useStore(s => s.present.includes(agent));
  const find = () => {
    const view = view3d();
    if (document.getElementById('office3d')?.offsetHeight && view) view.focusAgent(agent);
    else {
      const actor = allChars().find(c => c.a === agent)?.el;
      if (!actor) return;
      actor.scrollIntoView({ block: 'center', inline: 'center' });
      actor.classList.add('located');
      setTimeout(() => actor.classList.remove('located'), 2500);
    }
  };
  return <button type="button" disabled={!present} onClick={find}>Find {AGENT_NAMES[agent]}</button>;
}

const STATE_HELP: Record<AgentState, string | undefined> = {
  Connecting: undefined,
  Working: 'Running a tool',
  Thinking: 'Active request with no running tool reported',
  Idle: 'No recent active request',
  Offline: 'Viewer disconnected',
  Blocked: 'Last request needed permission. Check the chat.',
  'Rate limited': 'Last request reported a usage limit. Check the chat for reset details.',
  Error: 'Last request failed. Check the chat.',
};

function AgentStates() {
  const states = useStore(s => s.agentStates);
  return (
    <div id="agentStates" role="status" aria-label="Agent activity">
      {AGENT_IDS.map(a => (
        <span key={a} id={'state-' + a} data-state={states[a] === 'Connecting' ? undefined : states[a]}
              title={STATE_HELP[states[a]]}>
          {AGENT_NAMES[a]} · {states[a]}
        </span>
      ))}
    </div>
  );
}
