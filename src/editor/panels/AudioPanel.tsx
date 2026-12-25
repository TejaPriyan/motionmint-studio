import { useMemo, useRef } from 'react';
import { LuMusic, LuPlus, LuTrash2, LuTriangleAlert, LuUpload } from 'react-icons/lu';
import type { Asset } from '../../core/types.ts';
import { formatDuration } from '../../core/util.ts';
import { ACCEPT_AUDIO } from '../../media/fileTypes.ts';
import { addAssetToTimeline, assetUsage, removeAsset } from '../../state/actions.ts';
import { useMediaVersion, useProject, useSession } from '../../state/hooks.ts';
import { Button, IconButton } from '../../ui/controls.tsx';
import { useFeedback } from '../../ui/feedback.tsx';
import { ASSET_DRAG_TYPE } from '../dnd.ts';
import { useImport } from '../useImport.ts';
import { EmptyNote, Panel } from './Panel.tsx';
import { relinkAccept, relinkAsset } from './relink.ts';

function wavePath(peaks: number[] | undefined, bars = 48): string {
  if (!peaks?.length) return '';
  let d = '';
  for (let i = 0; i < bars; i++) {
    const a = Math.floor((i / bars) * peaks.length);
    const b = Math.max(a + 1, Math.floor(((i + 1) / bars) * peaks.length));
    let peak = 0;
    for (let k = a; k < b; k++) peak = Math.max(peak, peaks[k] ?? 0);
    const h = Math.max(0.06, peak) * 11;
    d += `M${i * 2 + 1} ${12 - h}V${12 + h}`;
  }
  return d;
}

function AudioRow({ asset, missing }: { asset: Asset; missing: boolean }) {
  const session = useSession();
  const { toast, confirm } = useFeedback();
  const relink = useRef<HTMLInputElement>(null);
  const d = useMemo(() => wavePath(asset.peaks), [asset.peaks]);
  const used = assetUsage(session.store.getProject(), asset.id);

  const add = () => {
    const res = addAssetToTimeline(session, asset.id);
    if (!res.ok && res.message) toast(res.message, { kind: 'error' });
  };
  const remove = async () => {
    if (used > 0) {
      const ok = await confirm({ title: `Remove ${asset.name}?`, body: `It is used by ${used} ${used === 1 ? 'clip' : 'clips'} on the timeline. Those clips will be removed too. You can undo this.`, confirmLabel: 'Remove audio', danger: true });
      if (!ok) return;
    }
    removeAsset(session, asset.id);
  };

  return (
    <li className={`arow${missing ? ' is-missing' : ''}`}>
      <button
        type="button"
        className="arow__main"
        draggable={!missing}
        onDragStart={(e) => {
          e.dataTransfer.setData(ASSET_DRAG_TYPE, asset.id);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={missing ? () => relink.current?.click() : add}
        aria-label={missing ? `${asset.name} is missing. Choose the file again` : `Add ${asset.name} at the playhead`}
      >
        <span className="arow__icon" aria-hidden="true">{missing ? <LuTriangleAlert size={16} /> : <LuMusic size={16} />}</span>
        <span className="arow__text">
          <span className="arow__name">{asset.name}</span>
          <span className="arow__sub">{missing ? 'File missing. Choose it again' : `${formatDuration(asset.duration)}${used > 0 ? ` · on the timeline ${used}×` : ''}`}</span>
        </span>
        {d && !missing && (
          <svg className="arow__wave" viewBox="0 0 96 24" preserveAspectRatio="none" aria-hidden="true">
            <path d={d} stroke="currentColor" strokeWidth="1.2" fill="none" />
          </svg>
        )}
        {!missing && <LuPlus size={16} aria-hidden="true" className="arow__add" />}
      </button>
      <IconButton small label={`Remove ${asset.name} from this project`} onClick={remove}>
        <LuTrash2 size={14} aria-hidden="true" />
      </IconButton>
      <input ref={relink} type="file" hidden accept={relinkAccept(asset)} onChange={(e) => { void relinkAsset(session, asset, e.target.files?.[0], toast); e.target.value = ''; }} />
    </li>
  );
}

export function AudioPanel() {
  const session = useSession();
  const project = useProject();
  useMediaVersion();
  const importer = useImport();
  const picker = useRef<HTMLInputElement>(null);
  const tracks = useMemo(() => project.assets.filter((a) => a.kind === 'audio'), [project.assets]);

  return (
    <Panel
      title="Audio"
      lead="Add your own music, voice-over or sound effects. Set volume, fades and mute in the panel on the right."
      actions={
        <Button small variant="primary" onClick={() => picker.current?.click()} disabled={importer.progress !== null}>
          <LuUpload size={15} aria-hidden="true" /> Import audio
        </Button>
      }
    >
      <input ref={picker} type="file" hidden multiple accept={ACCEPT_AUDIO} onChange={(e) => { void importer.run(e.target.files, { allowed: ['audio'], addToTimeline: true }); e.target.value = ''; }} />
      {tracks.length === 0 ? (
        <EmptyNote icon={<LuMusic size={22} />} title="No audio yet">
          Import an MP3, WAV, M4A, AAC, OGG or FLAC file. It lands on the audio track at the start. MotionMint does not include music, so use audio you have the right to share.
        </EmptyNote>
      ) : (
        <ul className="arows">
          {tracks.map((a) => (
            <AudioRow key={a.id} asset={a} missing={session.library.isMissing(a.id)} />
          ))}
        </ul>
      )}
      <p className="psec__hint panel__foot">Videos keep their own sound. Mute or turn it down from the video clip's settings.</p>
    </Panel>
  );
}
