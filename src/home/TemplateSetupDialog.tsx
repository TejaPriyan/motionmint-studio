import { useEffect, useMemo, useRef, useState } from 'react';
import { LuArrowDown, LuArrowUp, LuImagePlus, LuTriangleAlert, LuX } from 'react-icons/lu';
import { buildTemplateProject, templateDuration, type TemplateDef } from '../core/templates.ts';
import { listSlots } from '../core/timeline.ts';
import type { Asset, Project } from '../core/types.ts';
import { formatDuration } from '../core/util.ts';
import type { ImportIssue } from '../media/fileTypes.ts';
import { ACCEPT_VISUAL } from '../media/fileTypes.ts';
import { MediaLibrary, importFiles } from '../media/library.ts';
import { Modal } from '../ui/Modal.tsx';
import { Button, IconButton } from '../ui/controls.tsx';
import { templateThumbnail } from './templateThumbs.ts';

interface Props {
  def: TemplateDef;
  onClose: () => void;
  /** Hands over the new project and the media library that holds its files. */
  onUse: (project: Project, library: MediaLibrary) => void;
}

/**
 * Pick a template, drop in photos and videos, and see exactly which slot each
 * one lands in before the project is created. Empty slots keep a generated placeholder.
 */
export function TemplateSetupDialog({ def, onClose, onUse }: Props) {
  const [library] = useState(() => new MediaLibrary());
  const handedOver = useRef(false);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [issues, setIssues] = useState<ImportIssue[]>([]);
  const [busy, setBusy] = useState<{ done: number; total: number; name: string } | null>(null);
  const [name, setName] = useState(def.name);
  const [thumb, setThumb] = useState('');
  const [over, setOver] = useState(false);

  useEffect(() => {
    let live = true;
    void templateThumbnail(def).then((u) => live && setThumb(u));
    return () => {
      live = false;
    };
  }, [def]);
  useEffect(
    () => () => {
      if (!handedOver.current) library.dispose();
    },
    [library],
  );

  const preview = useMemo(() => buildTemplateProject(def, { assets }), [def, assets]);
  const slots = useMemo(() => listSlots(preview), [preview]);
  const filled = slots.filter((s) => s.filled).length;
  const extra = Math.max(0, assets.length - filled);
  const assetById = (id: string) => preview.assets.find((a) => a.id === id);

  async function addFiles(list: FileList | File[] | null) {
    const files = list ? Array.from(list) : [];
    if (!files.length) return;
    setBusy({ done: 0, total: files.length, name: files[0]!.name });
    const res = await importFiles(files, library, { allowed: ['image', 'video'], onProgress: (done, total, n) => setBusy({ done, total, name: n }) });
    setBusy(null);
    setAssets((a) => [...a, ...res.assets]);
    setIssues(res.issues);
  }
  function move(i: number, d: -1 | 1) {
    setAssets((a) => {
      const j = i + d;
      if (j < 0 || j >= a.length) return a;
      const next = [...a];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  }
  function remove(i: number) {
    const gone = assets[i];
    if (gone) library.remove(gone.id);
    setAssets((a) => a.filter((_, k) => k !== i));
  }
  function use() {
    handedOver.current = true;
    onUse({ ...preview, name: name.trim() || def.name }, library);
  }

  return (
    <Modal
      title={def.name}
      wide
      onClose={onClose}
      dismissable={!busy}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={use} disabled={!!busy}>
            {filled > 0 ? `Create with ${filled} ${filled === 1 ? 'file' : 'files'}` : 'Create with placeholders'}
          </Button>
        </>
      }
    >
      <div className="setup">
        <div className="setup__side">
          <div className="setup__thumb" style={{ aspectRatio: '1 / 1' }}>
            {thumb ? <img src={thumb} alt={`Preview of the ${def.name} template`} /> : null}
          </div>
          <p style={{ color: 'var(--text-dim)' }}>{def.blurb}</p>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <span className="badge">{def.aspect}</span>
            <span className="badge">{formatDuration(templateDuration(def))}</span>
            <span className="badge">{slots.length} media slots</span>
            <span className="badge">{def.category}</span>
          </div>
          <label className="field">
            <span className="field__label">Project name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </label>
        </div>

        <div className="setup__main">
          <label
            className={`drop${over ? ' drop--over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              void addFiles(e.dataTransfer.files);
            }}
          >
            <input
              className="sr-only"
              type="file"
              multiple
              accept={ACCEPT_VISUAL}
              onChange={(e) => {
                void addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <LuImagePlus size={22} aria-hidden="true" />
            <strong>Add photos or videos</strong>
            <span>
              Choose several at once or drop them here. They fill the {slots.length} slots in order, and you can reorder them below.
            </span>
          </label>

          {busy && (
            <div className="notice" role="status">
              Reading {busy.name} ({Math.min(busy.done + 1, busy.total)} of {busy.total})...
            </div>
          )}
          {issues.map((i) => (
            <div key={i.fileName + i.message} className={`notice ${i.severity === 'error' ? 'notice--error' : 'notice--warn'}`} role="alert">
              <LuTriangleAlert size={16} aria-hidden="true" />
              <span>
                <strong>{i.fileName}</strong>: {i.message}
              </span>
            </div>
          ))}

          {assets.length > 0 && (
            <ol className="filelist" aria-label="Chosen files, in slot order">
              {assets.map((a, i) => {
                const landed = slots.find((s) => s.assetId === a.id);
                return (
                <li key={a.id} className="filelist__item">
                  <span className="filelist__thumb">{a.thumbnail ? <img src={a.thumbnail} alt="" /> : null}</span>
                  <span className="filelist__name" title={a.name}>
                    {a.name}
                  </span>
                  <span className="filelist__slot">{landed ? `Slot ${landed.index + 1}` : 'Extra'}</span>
                  <IconButton label={`Move ${a.name} earlier`} small disabled={i === 0} onClick={() => move(i, -1)}>
                    <LuArrowUp size={15} aria-hidden="true" />
                  </IconButton>
                  <IconButton label={`Move ${a.name} later`} small disabled={i === assets.length - 1} onClick={() => move(i, 1)}>
                    <LuArrowDown size={15} aria-hidden="true" />
                  </IconButton>
                  <IconButton label={`Remove ${a.name}`} small onClick={() => remove(i)}>
                    <LuX size={15} aria-hidden="true" />
                  </IconButton>
                </li>
                );
              })}
            </ol>
          )}

          <div className="field">
            <span className="field__label">
              Slots: {filled} of {slots.length} filled
              {extra > 0 ? `, ${extra} extra ${extra === 1 ? 'file stays' : 'files stay'} in your media library` : ''}
            </span>
            <ol className="slotlist">
              {slots.map((s) => {
                const a = assetById(s.assetId);
                return (
                  <li key={s.clipId} className={s.filled ? 'is-filled' : undefined}>
                    <span className="slotlist__thumb">{a?.thumbnail ? <img src={a.thumbnail} alt="" /> : <span className="slotlist__ph" aria-hidden="true" />}</span>
                    <span className="slotlist__label">{s.label}</span>
                    <span className="slotlist__state">{s.filled ? 'Your file' : 'Placeholder'}</span>
                  </li>
                );
              })}
            </ol>
            {filled < slots.length && <span style={{ color: 'var(--text-faint)', fontSize: 'var(--fs-xs)' }}>Slots without a file keep a placeholder you can replace in the editor.</span>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
