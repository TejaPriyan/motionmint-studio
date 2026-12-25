import { useCallback, useEffect, useRef, useState } from 'react';
import { LuArchive, LuFolderOpen, LuPlus, LuTriangleAlert, LuUpload } from 'react-icons/lu';
import { TEMPLATES, type TemplateDef } from '../core/templates.ts';
import type { AspectId, Project } from '../core/types.ts';
import { downloadBlob } from '../engine/export/index.ts';
import type { MediaLibrary } from '../media/library.ts';
import { ACCEPT_ALL, SUPPORTED_SUMMARY } from '../media/fileTypes.ts';
import { BACKUP_EXTENSION, exportSavedProjectArchive, importProjectBackup } from '../storage/archive.ts';
import { getStorage, isStorageAvailable } from '../storage/indexedDb.ts';
import { deleteProjectState, duplicateProjectState, listProjectSummaries, renameProjectState } from '../storage/persistence.ts';
import type { ProjectSummary } from '../storage/types.ts';
import { Button } from '../ui/controls.tsx';
import { useFeedback } from '../ui/feedback.tsx';
import { NewProjectDialog } from './NewProjectDialog.tsx';
import { RecentProjects } from './RecentProjects.tsx';
import { TemplateGallery } from './TemplateGallery.tsx';
import { TemplateSetupDialog } from './TemplateSetupDialog.tsx';
import { useTemplateThumbs } from './templateThumbs.ts';
import { Wordmark } from './Wordmark.tsx';

interface Props {
  onCreateBlank: (opts: { name: string; aspect: AspectId }) => void;
  onImport: (files: File[]) => void;
  onImportBackup: (file: File) => void;
  onUseTemplate: (project: Project, library: MediaLibrary) => void;
  onOpen: (id: string) => void;
  /** Shown when the last attempt to open a project failed. */
  problem?: string | null;
}

const STRIP = ['travel-postcard', 'product-reveal', 'film-diary', 'recipe-reel', 'cinematic-collage', 'daily-recap'];

function Filmstrip() {
  const thumbs = useTemplateThumbs();
  const ids = STRIP.filter((id) => TEMPLATES.some((t) => t.id === id));
  return (
    <div className="strip" aria-hidden="true">
      <div className="strip__frames">
        {ids.map((id) => (thumbs[id] ? <img key={id} src={thumbs[id]} alt="" draggable={false} /> : <span key={id} className="strip__blank" />))}
      </div>
      <div className="strip__ruler">
        {['00:00', '00:05', '00:10', '00:15', '00:20'].map((t) => (
          <span key={t} className="mono">
            {t}
          </span>
        ))}
      </div>
      <i className="strip__playhead" />
    </div>
  );
}

export function HomeScreen({ onCreateBlank, onImport, onImportBackup, onUseTemplate, onOpen, problem }: Props) {
  const { toast } = useFeedback();
  const storageOk = isStorageAvailable();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(storageOk ? null : []);
  const [newOpen, setNewOpen] = useState(false);
  const [template, setTemplate] = useState<TemplateDef | null>(null);
  const [dragging, setDragging] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const backupInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    if (!storageOk) return;
    try {
      setProjects(await listProjectSummaries(getStorage()));
    } catch {
      setProjects([]);
      toast('Your saved projects could not be read from this browser.', { kind: 'error' });
    }
  }, [storageOk, toast]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (job: () => Promise<unknown>, failure: string) => {
    try {
      await job();
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : failure, { kind: 'error' });
    }
  };

  const isBackupFile = (f: File) => f.name.toLowerCase().endsWith(`.${BACKUP_EXTENSION}`);

  const takeBackup = async (file: File) => {
    if (restoringBackup) return;
    if (!storageOk) {
      onImportBackup(file);
      return;
    }
    setRestoringBackup(true);
    try {
      const res = await importProjectBackup(getStorage(), file);
      await refresh();
      toast(
        res.missingCount > 0
          ? `Restored "${res.name}" (${res.missingCount} media ${res.missingCount === 1 ? 'file was' : 'files were'} not inside the backup).`
          : `Restored "${res.name}" from backup.`,
        { kind: 'ok' },
      );
      onOpen(res.projectId);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'That backup file could not be imported.', { kind: 'error' });
    } finally {
      setRestoringBackup(false);
    }
  };

  const downloadBackup = async (id: string) => {
    try {
      const { blob, fileName } = await exportSavedProjectArchive(getStorage(), id);
      downloadBlob(blob, fileName);
      toast(`Backup downloaded (${fileName}).`, { kind: 'ok' });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not download a backup of this project.', { kind: 'error' });
    }
  };

  const takeFiles = (list: FileList | File[] | null) => {
    const files = list ? Array.from(list) : [];
    if (!files.length) return;
    if (files.length === 1 && isBackupFile(files[0]!)) {
      void takeBackup(files[0]!);
      return;
    }
    onImport(files);
  };

  return (
    <div
      className={`home${dragging ? ' home--drop' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDragEnd={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        takeFiles(e.dataTransfer.files);
      }}
    >
      <header className="home__bar">
        <Wordmark />
      </header>

      <main className="home__main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero__copy">
            <h1 id="hero-title">Edit video in your browser. Your files never leave it.</h1>
            <p>Cut clips, add captions and music, then export an MP4 from photos and footage on this device. No account, no upload, no watermark.</p>
            <div className="row hero__actions">
              <Button variant="primary" onClick={() => setNewOpen(true)}>
                <LuPlus size={18} aria-hidden="true" />
                Create new project
              </Button>
              <Button onClick={() => fileInput.current?.click()}>
                <LuUpload size={17} aria-hidden="true" />
                Import media
              </Button>
              <Button variant="ghost" disabled={restoringBackup} onClick={() => backupInput.current?.click()} data-tip="Restore a saved .motionmint backup file">
                <LuArchive size={17} aria-hidden="true" />
                {restoringBackup ? 'Restoring backup...' : 'Open backup'}
              </Button>
              <input
                ref={fileInput}
                type="file"
                multiple
                accept={ACCEPT_ALL}
                className="sr-only"
                tabIndex={-1}
                aria-label="Import media files"
                onChange={(e) => {
                  takeFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={backupInput}
                type="file"
                accept={`.${BACKUP_EXTENSION}`}
                className="sr-only"
                tabIndex={-1}
                aria-label="Open project backup file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void takeBackup(file);
                }}
              />
            </div>
            <p className="hero__fine">Drop files anywhere on this page to start. Supports {SUPPORTED_SUMMARY}.</p>
          </div>
          <Filmstrip />
        </section>

        {problem && (
          <div className="notice notice--error" role="alert">
            <LuTriangleAlert size={16} aria-hidden="true" />
            <span>{problem}</span>
          </div>
        )}

        <section aria-labelledby="recent-title" className="home__section">
          <div className="home__head">
            <h2 id="recent-title">Recent projects</h2>
            {projects && projects.length > 0 && <span className="home__count">{projects.length}</span>}
          </div>
          <RecentProjects
            projects={projects}
            storageAvailable={storageOk}
            onCreate={() => setNewOpen(true)}
            onOpen={onOpen}
            onRename={(id, name) => void run(() => renameProjectState(getStorage(), id, name), 'The project could not be renamed.')}
            onDuplicate={(id) => void run(() => duplicateProjectState(getStorage(), id), 'The project could not be duplicated.')}
            onBackup={(id) => void downloadBackup(id)}
            onDelete={(id) => void run(() => deleteProjectState(getStorage(), id), 'The project could not be deleted.')}
          />
        </section>

        <section aria-labelledby="tpl-title" className="home__section">
          <div className="home__head">
            <h2 id="tpl-title">Templates</h2>
            <span className="home__hint">
              <LuFolderOpen size={15} aria-hidden="true" /> Every template is a normal project: change any clip, caption or sticker.
            </span>
          </div>
          <TemplateGallery onPick={setTemplate} onBlank={() => setNewOpen(true)} />
        </section>

        <section aria-labelledby="faq-title" className="home__section">
          <div className="home__head">
            <h2 id="faq-title">Frequently asked questions</h2>
          </div>
          <div className="faq-grid">
            <article className="faq-card">
              <h3>Does MotionMint Studio upload my videos to a server?</h3>
              <p>No. Editing, canvas rendering, WebCodecs MP4 encoding, and IndexedDB project storage all run 100% locally in your browser with zero uploads and no watermark.</p>
            </article>
            <article className="faq-card">
              <h3>What export formats and resolutions are supported?</h3>
              <p>Export hardware- or software-encoded MP4 (H.264) via WebCodecs up to 4K at 24, 25, 30, or 60 fps, with automatic real-time WebM (VP9/VP8 + Opus) fallback.</p>
            </article>
            <article className="faq-card">
              <h3>How do portable .motionmint project backups work?</h3>
              <p>Download any saved project as a single binary .motionmint archive containing your timeline, text, stickers, and media blobs to restore later or move to another device.</p>
            </article>
            <article className="faq-card">
              <h3>Can I customize every part of the 15 templates?</h3>
              <p>Yes. Every template creates an editable multi-track project where you can swap media slots, edit animated captions, tweak filters and transitions, or change aspect ratios.</p>
            </article>
          </div>
        </section>
      </main>

      <footer className="home__foot">Projects are saved in this browser. Download a <span className="mono">.motionmint</span> backup to move or archive a project, or export finished MP4/WebM videos you want to keep.</footer>

      {dragging && (
        <div className="dropveil" aria-hidden="true">
          <LuUpload size={30} />
          <strong>Drop to start a project</strong>
        </div>
      )}
      {newOpen && (
        <NewProjectDialog
          onClose={() => setNewOpen(false)}
          onCreate={(opts) => {
            setNewOpen(false);
            onCreateBlank(opts);
          }}
        />
      )}
      {template && (
        <TemplateSetupDialog
          def={template}
          onClose={() => setTemplate(null)}
          onUse={(project, library) => {
            setTemplate(null);
            onUseTemplate(project, library);
          }}
        />
      )}
    </div>
  );
}
