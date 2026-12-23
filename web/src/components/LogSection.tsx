// The activity log: one section per day, one collapsible group per request, its actions inside.
// Click an action (or Enter / Space) to see the full command and any error output.
import { memo, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { groups, logChanged, matchGroup, setFilter, setQuery, touch, useLog, type LogFilter, type LogGroup, type LogRow } from '../log';
import { useTick } from '../hooks';
import { AGENT_NAMES } from '../store';
import { fmt, dur, hue } from '../util';

const LABEL: Record<string, string> = { running: 'Running', done: 'Done', failed: 'Failed', stopped: 'Stopped', info: 'Info' };

// "Today", "Yesterday, 22 Dec" or "Mon, 21 Dec"
function dayName(key: string) {
  const today = new Date(), yest = new Date(today);
  yest.setDate(today.getDate() - 1);
  if (key === today.toDateString()) return 'Today';
  const d = new Date(key), date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return key === yest.toDateString() ? 'Yesterday, ' + date
       : d.toLocaleDateString('en-GB', { weekday: 'short' }) + ', ' + date;
}

export function LogSection() {
  useLog(s => s.version);   // re-render when events arrive
  const query = useLog(s => s.query), filter = useLog(s => s.filter), hasEvents = useLog(s => s.hasEvents);
  useTick(60000);           // past midnight, "Today" becomes "Yesterday"
  const q = query.trim().toLowerCase(), active = !!q || filter !== 'all';

  // newest day first, newest request first within it
  const days: { key: string; items: { g: LogGroup; show: boolean }[] }[] = [];
  let shown = 0;
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i], show = matchGroup(g, q, filter).show;
    shown += +show;
    let day = days.find(d => d.key === g.day);
    if (!day) days.push(day = { key: g.day, items: [] });
    day.items.push({ g, show });
  }
  // Delayed sessions can arrive after newer days. Keep the source log in arrival order.
  days.sort((a, b) => b.items[0].g.start - a.items[0].g.start);
  for (const day of days) day.items.sort((a, b) => b.g.start - a.g.start);

  return <>
    <div className="sectionhead">
      <h2>Activity log</h2>
      <input id="search" type="search" placeholder="Search the log" aria-label="Search the log"
             value={query} onChange={e => setQuery(e.target.value)} />
      <select id="filter" aria-label="Show" value={filter} onChange={e => setFilter(e.target.value as LogFilter)}>
        <option value="all">All actions</option>
        <option value="failed">Failed only</option>
        <option value="running">Still running</option>
      </select>
    </div>
    <div id="empty" hidden={hasEvents}>No activity yet. Ask Claude something above, or start a task in Claude Code.</div>
    <div id="nomatch" hidden={!(active && groups.length && !shown)}>Nothing in the log matches this search or filter.</div>
    <div id="feed">
      {days.map(day => (
        <section key={day.key} className="day" hidden={!day.items.some(x => x.show)}>
          <h3>{dayName(day.key)}</h3>
          <div>
            {day.items.map(({ g, show }) =>
              <Group key={g.key} g={g} v={g.v} q={q} filter={filter} show={show} />)}
          </div>
        </section>
      ))}
    </div>
  </>;
}

// memo: a request re-renders only when it changed (v) or the search did
const Group = memo(function Group({ g, q, filter, show }: { g: LogGroup; v: number; q: string; filter: LogFilter; show: boolean }) {
  const active = !!q || filter !== 'all';
  const { hits } = matchGroup(g, q, filter);
  const head = g.state === 'working' ? 'Working' : g.state === 'stopped' ? 'Stopped'
             : 'Done' + (g.end > g.start ? ' in ' + dur(g.end - g.start) : '');
  const name = AGENT_NAMES[g.agent];
  const sess = (g.agent !== 'claude' ? name + ' ' : g.source === 'page' ? 'chat box ' : 'terminal ') + g.session.slice(0, 4);
  return (
    // while searching, matching requests are shown open
    <details id={'group-' + g.key} className={'group' + (g.state === 'working' ? ' live' : '')} hidden={!show}
             open={active && show ? true : g.open}
             onToggle={e => {
               if (active) {
                 // Native details toggles can bypass React's unchanged open prop.
                 if (show && !e.currentTarget.open) e.currentTarget.open = true;
                 return;
               }
               if (g.open === e.currentTarget.open) return;
               g.open = e.currentTarget.open;
               touch(g);
               logChanged();
             }}>
      <summary onClick={e => { if (active && show) e.preventDefault(); }}>
        <span className="time">{fmt(g.start)}</span>
        <span className={'ask' + (g.prompt ? '' : ' quiet')} title={g.prompt || 'Actions from before the first request in this log'}>
          {g.prompt || 'Earlier activity'}
        </span>
        <span className="meta">
          <span className={'state ' + g.state}>
            {head + ', ' + g.actions + (g.actions === 1 ? ' action' : ' actions')}
            {g.failed > 0 && <span className="f">{', ' + g.failed + ' failed'}</span>}
          </span>
          <span className="sess" title={name + ' session ' + (g.session || 'unknown')}
                style={{ '--h': hue(g.session) } as CSSProperties}>{sess}</span>
        </span>
      </summary>
      <ol className="acts">
        {g.rows.map((r, i) => <Row key={r.key} r={r} v={r.v} session={g.session} hidden={active && !hits[i]} />)}
      </ol>
    </details>
  );
});

const Row = memo(function Row({ r, session, hidden }: { r: LogRow; v: number; session: string; hidden: boolean }) {
  const [open, setOpen] = useState(false);
  const toggle = (ev: MouseEvent) => { if (!(ev.target as HTMLElement).closest('.more')) setOpen(o => !o); };
  const key = (ev: KeyboardEvent) => {
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === ev.currentTarget) { ev.preventDefault(); setOpen(o => !o); }
  };
  return (
    <li className="act" tabIndex={0} role="button" aria-expanded={open} hidden={hidden} onClick={toggle} onKeyDown={key}>
      <span className="time">{fmt(r.e.ts)}</span>
      <span className={'badge ' + r.status}>{LABEL[r.status] || r.status}</span>
      <span className="what"><span className="tool">{r.e.tool || ''}</span><span className="detail">{r.e.detail || ''}</span></span>
      <span className="dur">{r.took ? dur(r.took) : ''}</span>
      {open && (
        <div className="more">
          <pre>{r.full || r.e.detail || '(no details)'}</pre>
          {r.error && <pre className="err">{r.error}</pre>}
          <div className="where">{`${r.room}, session ${r.e.session || 'unknown'}`}</div>
        </div>
      )}
    </li>
  );
});
