import type { CSSProperties } from 'react';
import { LuPause, LuPlay, LuRepeat, LuSkipBack, LuVolume2, LuVolumeX } from 'react-icons/lu';
import { ASPECTS } from '../core/constants.ts';
import { getProjectDuration } from '../core/project.ts';
import { formatTime } from '../core/util.ts';
import { setAspect } from '../state/actions.ts';
import { usePlayerLooping, usePlayerMuted, usePlayerTime, usePlayerVolume, usePlaying, useProject, useSession } from '../state/hooks.ts';
import { IconButton } from '../ui/controls.tsx';

function TimeReadout() {
  const t = usePlayerTime();
  const project = useProject();
  const total = getProjectDuration(project);
  return (
    <span className="transport__time mono" role="timer" aria-label={`Playhead ${formatTime(t)} of ${formatTime(total)}`}>
      <span className="transport__now">{formatTime(t)}</span>
      <span className="transport__total"> / {formatTime(total)}</span>
    </span>
  );
}

function SeekBar() {
  const session = useSession();
  const t = usePlayerTime();
  const total = getProjectDuration(useProject());
  const pct = total > 0 ? Math.min(100, (t / total) * 100) : 0;
  return (
    <input
      className="transport__seek"
      type="range"
      min={0}
      max={Math.max(total, 0.001)}
      step={0.01}
      value={Math.min(t, total)}
      disabled={total <= 0}
      aria-label="Seek"
      aria-valuetext={formatTime(t)}
      style={{ '--pct': `${pct}%` } as CSSProperties}
      onChange={(e) => {
        session.player.pause();
        session.player.seek(Number(e.target.value));
      }}
    />
  );
}

/** Play / pause, time, volume and the project's aspect ratio. */
export function Transport() {
  const session = useSession();
  const project = useProject();
  const playing = usePlaying();
  const volume = usePlayerVolume();
  const muted = usePlayerMuted();
  const looping = usePlayerLooping();
  const empty = getProjectDuration(project) <= 0;
  const { player } = session;
  const audible = !muted && volume > 0;

  return (
    <div className="transport">
      <SeekBar />
      <div className="transport__row">
        <IconButton label="Go to start (Home)" onClick={() => player.seek(0)} disabled={empty}>
          <LuSkipBack size={18} aria-hidden="true" />
        </IconButton>
        <IconButton label={playing ? 'Pause (Space)' : 'Play (Space)'} variant="primary" onClick={() => player.toggle()} disabled={empty}>
          {playing ? <LuPause size={18} aria-hidden="true" /> : <LuPlay size={18} aria-hidden="true" />}
        </IconButton>
        <IconButton label={looping ? 'Loop playback is on' : 'Loop playback'} active={looping} onClick={() => player.setLooping(!looping)} disabled={empty}>
          <LuRepeat size={16} aria-hidden="true" />
        </IconButton>
        <TimeReadout />
        <span className="spacer" />
        <div className="transport__volume">
          <IconButton label={audible ? 'Mute preview' : 'Unmute preview'} onClick={() => player.setMuted(!muted)}>
            {audible ? <LuVolume2 size={18} aria-hidden="true" /> : <LuVolumeX size={18} aria-hidden="true" />}
          </IconButton>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round((muted ? 0 : volume) * 100)}
            aria-label="Preview volume"
            style={{ '--pct': `${(muted ? 0 : volume) * 100}%` } as CSSProperties}
            onChange={(e) => {
              const v = Number(e.target.value) / 100;
              if (muted && v > 0) player.setMuted(false);
              player.setVolume(v);
            }}
          />
        </div>
        <label className="transport__aspect">
          <span className="sr-only">Aspect ratio</span>
          <select className="select" value={project.settings.aspect} onChange={(e) => setAspect(session, e.target.value as (typeof ASPECTS)[number]['id'])} data-tip="Aspect ratio of the video you export" data-tip-pos="top">
            {ASPECTS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} - {a.hint}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
