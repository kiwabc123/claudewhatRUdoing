// The bar under the office: replay an earlier request step by step.
import { setPlaying, setSpeed, startReplay, stepBy, stepTo, stopReplay, useReplay, type Speed } from '../replay';

export function ReplayBar() {
  const prompts = useReplay(s => s.prompts), pick = useReplay(s => s.pick), playing = useReplay(s => s.playing);
  const speed = useReplay(s => s.speed), step = useReplay(s => s.step), steps = useReplay(s => s.steps);
  const label = useReplay(s => s.label);
  return (
    <div id="replaybar">
      <select id="rp-pick" aria-label="Replay an earlier request" value={pick} onChange={e => startReplay(e.target.value)}>
        <option value="">▶ Replay a request…</option>
        {prompts.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
      <span className="rp-ctl" hidden={!pick}>
        <button id="rp-prev" title="Previous step" aria-label="Previous step" onClick={() => stepBy(-1)}>⏮</button>
        <button id="rp-play" title="Play or pause" aria-label={playing ? 'Pause' : 'Play'}
                onClick={() => setPlaying(!playing)}>{playing ? '⏸' : '▶'}</button>
        <button id="rp-next" title="Next step" aria-label="Next step" onClick={() => stepBy(1)}>⏭</button>
        <input id="rp-pos" type="range" min={0} max={Math.max(0, steps - 1)} value={step} aria-label="Step"
               onChange={e => stepTo(+e.target.value)} />
        <select id="rp-speed" aria-label="Speed" value={speed} onChange={e => setSpeed(+e.target.value as Speed)}>
          <option value={1}>1×</option><option value={3}>3×</option><option value={8}>8×</option>
        </select>
        <span id="rp-label" aria-live="polite">{label}</span>
        <button id="rp-live" onClick={() => stopReplay()}>Back to live</button>
      </span>
    </div>
  );
}
