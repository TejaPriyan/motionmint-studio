import { useMemo, useRef, useState } from 'react';
import { LuFilm, LuImage, LuLayoutTemplate, LuMusic, LuPlus, LuTrash2, LuTriangleAlert, LuUpload } from 'react-icons/lu';
import { getAspect } from '../../core/constants.ts';
import { findClip } from '../../core/project.ts';
import { listSlots } from '../../core/timeline.ts';
import type { Asset } from '../../core/types.ts';
import { formatBytes, formatDuration } from '../../core/util.ts';
import { ACCEPT_ALL, ACCEPT_VISUAL, SUPPORTED_SUMMARY } from '../../media/fileTypes.ts';
import { createSampleAsset, SAMPLE_VISUALS } from '../../media/placeholders.ts';
import { assetThumb } from '../../media/thumbs.ts';
import { addAssets, addAssetToTimeline, assetUsage, fillTemplateSlots, removeAsset } from '../../state/actions.ts';
import { useMediaVersion, useProject, useSession } from '../../state/hooks.ts';
import { Button, IconButton } from '../../ui/controls.tsx';
import { useFeedback } from '../../ui/feedback.tsx';
import { ASSET_DRAG_TYPE } from '../dnd.ts';
import { useImport } from '../useImport.ts';
import { EmptyNote, Panel, PanelSection } from './Panel.tsx';
import { relinkAccept, relinkAsset } from './relink.ts';

const KIND_ICON = { image: LuImage, video: LuFilm, audio: LuMusic } as const;

function AssetTile({ asset, used, missing }: { asset: Asset; used: number; missing: boolean }) {
  const session = useSession();
  const { toast, confirm } = useFeedback();
  const relink = useRef<HTMLInputElement>(null);
  const thumb = assetThumb(asset);
  const Icon = KIND_ICON[asset.kind];
  const detail = asset.kind === 'image' ? `${asset.width}×${asset.height}` : formatDuration(asset.duration);

  const add = () => {
    const res = addAssetToTimeline(session, asset.id);
    if (!res.ok && res.message) toast(res.message, { kind: 'error' });
  };

  const remove = async () => {
    const n = assetUsage(session.store.getProject(), asset.id);
    if (n > 0) {
      const ok = await confirm({
        title: `Remove ${asset.name}?`,
        body: `It is used by ${n} ${n === 1 ? 'clip' : 'clips'} on the timeline. Those clips will be removed too. You can undo this.`,
        confirmLabel: 'Remove media',
        danger: true,
      });
      if (!ok) return;
    }
    removeAsset(session, asset.id);
  };

  return (
    <li className={`asset${missing ? ' is-missing' : ''}`}>
      <button
        type="button"
        className="asset__main"
        draggable={!missing}
        onDragStart={(e) => {
          e.dataTransfer.setData(ASSET_DRAG_TYPE, asset.id);
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={missing ? () => relink.current?.click() : add}
        aria-label={missing ? `${asset.name} is missing. Choose the file again` : `Add ${asset.name} to the timeline`}
        data-tip={missing ? 'Choose the file again' : asset.kind === 'audio' ? 'Add at the playhead. Or drag it onto a track' : 'Add to the end of the video. Or drag it onto a track'}
      >
        <span className="asset__thumb" style={thumb ? { backgroundImage: `url("${thumb}")` } : undefined}>
          {!thumb && <Icon size={26} aria-hidden="true" />}
          <span className="asset__badge">
            <Icon size={11} aria-hidden="true" /> {detail}
          </span>
          {missing ? (
            <span className="asset__over">
              <LuTriangleAlert size={16} aria-hidden="true" /> File missing
            </span>
          ) : (
            <span className="asset__over asset__over--add">
              <LuPlus size={18} aria-hidden="true" />
            </span>
          )}
        </span>
        <span className="asset__name">{asset.name}</span>
        <span className="asset__sub">{missing ? 'Choose the file again' : used > 0 ? `On the timeline ${used}×` : asset.size ? formatBytes(asset.size) : 'Generated visual'}</span>
      </button>
      <IconButton small className="asset__remove" label={`Remove ${asset.name} from this project`} onClick={remove}>
        <LuTrash2 size={14} aria-hidden="true" />
      </IconButton>
      <input ref={relink} type="file" hidden accept={relinkAccept(asset)} onChange={(e) => { void relinkAsset(session, asset, e.target.files?.[0], toast); e.target.value = ''; }} />
    </li>
  );
}

/** Fill the template's photo slots from many pictures in one go, and see which slots are still empty. */
function SlotsSection() {
  const session = useSession();
  const project = useProject();
  const { toast } = useFeedback();
  const importer = useImport();
  const picker = useRef<HTMLInputElement>(null);
  const [replaceAll, setReplaceAll] = useState(false);
  const slots = useMemo(() => listSlots(project), [project]);
  if (!slots.length) return null;
  const empty = slots.filter((s) => !s.filled).length;

  const fill = async (files: FileList | null) => {
    const assets = await importer.run(files, { allowed: ['image', 'video'], addToTimeline: false });
    if (!assets.length) return;
    const res = fillTemplateSlots(session, assets, !replaceAll);
    const bits = [`Filled ${res.filled} ${res.filled === 1 ? 'slot' : 'slots'}`];
    if (res.unused > 0) bits.push(`${res.unused} ${res.unused === 1 ? 'file was' : 'files were'} left over. They are in your media`);
    toast(bits.join('. ') + '.', { kind: res.filled ? 'ok' : 'info' });
  };

  const go = (clipId: string) => {
    session.store.select(clipId);
    const loc = findClip(session.store.getProject(), clipId);
    if (loc) {
      session.player.pause();
      session.player.seek(loc.clip.start);
    }
  };

  return (
    <PanelSection
      title="Template slots"
      hint={empty === 0 ? 'Every slot has your media. Select a slot to swap it.' : `${empty} of ${slots.length} slots still show placeholder visuals. Pick many photos or videos at once and they fill the slots in order.`}
    >
      <div className="slotbar">
        <Button variant="primary" onClick={() => picker.current?.click()} disabled={importer.progress !== null}>
          <LuUpload size={16} aria-hidden="true" /> {empty === 0 ? 'Replace slots with new media' : 'Fill slots from photos'}
        </Button>
        <label className="check">
          <input type="checkbox" checked={replaceAll} onChange={(e) => setReplaceAll(e.target.checked)} />
          <span>Start again from slot 1</span>
        </label>
        <input ref={picker} type="file" hidden multiple accept={ACCEPT_VISUAL} onChange={(e) => { void fill(e.target.files); e.target.value = ''; }} />
      </div>
      <ol className="slotlist">
        {slots.map((s) => (
          <li key={s.clipId}>
            <button type="button" className={`slot${s.filled ? ' is-filled' : ''}`} onClick={() => go(s.clipId)} aria-label={`${s.label}, ${s.filled ? 'filled' : 'empty'}. Select this slot`}>
              <span className="slot__n">{s.index + 1}</span>
              <span className="slot__label">{s.label}</span>
              <span className="slot__state">{s.filled ? 'Filled' : 'Empty'}</span>
            </button>
          </li>
        ))}
      </ol>
    </PanelSection>
  );
}

export function MediaPanel() {
  const session = useSession();
  const project = useProject();
  useMediaVersion();
  const importer = useImport();
  const picker = useRef<HTMLInputElement>(null);
  const portrait = (() => {
    const a = getAspect(project.settings.aspect);
    return a.h > a.w;
  })();

  const media = useMemo(() => project.assets.filter((a) => !(a.placeholder && a.id.startsWith('ph_'))), [project.assets]);
  const usage = useMemo(() => new Map(media.map((a) => [a.id, assetUsage(project, a.id)])), [media, project]);
  const hasFiles = media.some((a) => !a.placeholder);

  const addSample = (index: number) => {
    const sample = SAMPLE_VISUALS[index]!;
    const asset = createSampleAsset(sample, portrait);
    addAssets(session, [asset], { addToTimeline: true });
  };

  return (
    <Panel
      title="Media"
      lead="Your photos, videos and audio. Click one to add it, or drag it onto a track."
      actions={
        <Button small variant="primary" onClick={() => picker.current?.click()} disabled={importer.progress !== null}>
          <LuUpload size={15} aria-hidden="true" /> Import
        </Button>
      }
    >
      <input ref={picker} type="file" hidden multiple accept={ACCEPT_ALL} onChange={(e) => { void importer.run(e.target.files); e.target.value = ''; }} />

      {importer.progress && (
        <div className="progressnote" role="status">
          Importing {Math.min(importer.progress.done + 1, importer.progress.total)} of {importer.progress.total}: <strong>{importer.progress.name}</strong>
        </div>
      )}

      <SlotsSection />

      <PanelSection title={`In this project${media.length ? ` (${media.length})` : ''}`}>
        {media.length === 0 ? (
          <EmptyNote icon={<LuUpload size={22} />} title="No media yet">
            Import files, or drop them anywhere in the editor. {SUPPORTED_SUMMARY}. Your files stay on this device.
          </EmptyNote>
        ) : (
          <ul className="assets">
            {media.map((asset) => (
              <AssetTile key={asset.id} asset={asset} used={usage.get(asset.id) ?? 0} missing={session.library.isMissing(asset.id)} />
            ))}
          </ul>
        )}
        {media.length > 0 && !hasFiles && <p className="psec__hint">These are generated visuals. Import your own photos or videos to replace them.</p>}
      </PanelSection>

      <PanelSection title="Sample visuals" hint="Made on your device, no download. Handy for trying things out.">
        <ul className="samples">
          {SAMPLE_VISUALS.map((s, i) => (
            <li key={s.name}>
              <button type="button" className="sample" onClick={() => addSample(i)} aria-label={`Add the ${s.name} sample visual to the timeline`}>
                <SampleSwatch index={i} portrait={portrait} />
                <span>{s.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </PanelSection>

      <p className="psec__hint panel__foot">
        <LuLayoutTemplate size={13} aria-hidden="true" /> Looking for a ready-made layout? Open Templates.
      </p>
    </Panel>
  );
}

const swatchCache = new Map<string, string>();
function SampleSwatch({ index, portrait }: { index: number; portrait: boolean }) {
  const key = `${index}:${portrait}`;
  let url = swatchCache.get(key);
  if (!url) {
    url = assetThumb(createSampleAsset(SAMPLE_VISUALS[index]!, portrait)) ?? '';
    swatchCache.set(key, url);
  }
  return <span className="sample__img" style={{ backgroundImage: `url("${url}")` }} aria-hidden="true" />;
}
