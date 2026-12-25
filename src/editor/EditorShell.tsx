import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent } from 'react';
import { LuCircleAlert, LuUpload, LuX } from 'react-icons/lu';
import { getProjectDuration } from '../core/project.ts';
import type { Project } from '../core/types.ts';
import { ACCEPT_ALL } from '../media/fileTypes.ts';
import type { MediaLibrary } from '../media/library.ts';
import type { ActionResult } from '../state/actions.ts';
import { SessionContext, useLayout, useMediaVersion, useProject, useSession, type Layout } from '../state/hooks.ts';
import type { EditorSession } from '../state/session.ts';
import { useShortcuts } from '../state/useShortcuts.ts';
import { Button, IconButton } from '../ui/controls.tsx';
import { useFeedback } from '../ui/feedback.tsx';
import { useModalOpen } from '../ui/modalState.ts';
const ExportDialog = lazy(() => import('./ExportDialog.tsx').then((m) => ({ default: m.ExportDialog })));
import { Inspector } from './inspector/Inspector.tsx';
import { AudioPanel } from './panels/AudioPanel.tsx';
import { EffectsPanel } from './panels/EffectsPanel.tsx';
import { MediaPanel } from './panels/MediaPanel.tsx';
import { StickersPanel } from './panels/StickersPanel.tsx';
import { TemplatesPanel } from './panels/TemplatesPanel.tsx';
import { TextPanel } from './panels/TextPanel.tsx';
import { TransitionsPanel } from './panels/TransitionsPanel.tsx';
import { Preview } from './Preview.tsx';
import { ShortcutsDialog } from './ShortcutsDialog.tsx';
import { Timeline } from './timeline/Timeline.tsx';
import { useTimelineView } from './timeline/view.ts';
import { TopBar } from './TopBar.tsx';
import { ToolRail, TOOLS, type ToolId } from './ToolRail.tsx';
import { Transport } from './Transport.tsx';
import { useImport } from './useImport.ts';

interface Props {
  session: EditorSession;
  onExit: () => void;
  /** A template was set up: hand its new project over so the app can switch to it. */
  onUseTemplate: (project: Project, library: MediaLibrary) => void;
}

function PanelHost({ tool, onUseTemplate }: { tool: ToolId; onUseTemplate: Props['onUseTemplate'] }) {
  switch (tool) {
    case 'media':
      return <MediaPanel />;
    case 'templates':
      return <TemplatesPanel onUseTemplate={onUseTemplate} />;
    case 'text':
      return <TextPanel />;
    case 'audio':
      return <AudioPanel />;
    case 'effects':
      return <EffectsPanel />;
    case 'stickers':
      return <StickersPanel />;
    case 'transitions':
      return <TransitionsPanel />;
  }
}

/** Tells the person when files behind their clips could not be found, and where to fix it. */
function MissingBanner({ onOpenMedia }: { onOpenMedia: () => void }) {
  const session = useSession();
  const project = useProject();
  useMediaVersion();
  const [hidden, setHidden] = useState(false);
  const used = new Set(project.assets.map((a) => a.id));
  const missing = session.library.missingIds().filter((id) => used.has(id));
  const key = missing.join(',');
  useEffect(() => setHidden(false), [key]);
  if (!missing.length || hidden) return null;
  const names = missing.map((id) => project.assets.find((a) => a.id === id)?.name ?? 'a file');
  const shown = names.slice(0, 2).join(', ');
  return (
    <div className="banner" role="status">
      <LuCircleAlert size={16} aria-hidden="true" />
      <span>
        {missing.length === 1 ? 'One file' : `${missing.length} files`} from this project could not be found on this device ({shown}
        {names.length > 2 ? `, and ${names.length - 2} more` : ''}). Clips that use {missing.length === 1 ? 'it' : 'them'} show a striped placeholder.
      </span>
      <Button small onClick={onOpenMedia}>
        Choose the files again
      </Button>
      <IconButton small label="Hide this message" onClick={() => setHidden(true)}>
        <LuX size={14} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

function useFileDragState(): boolean {
  const [active, setActive] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setActive(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setActive(false);
    };
    const reset = () => {
      depth = 0;
      setActive(false);
    };
    document.addEventListener('dragenter', enter);
    document.addEventListener('dragleave', leave);
    document.addEventListener('drop', reset, true);
    document.addEventListener('dragend', reset, true);
    return () => {
      document.removeEventListener('dragenter', enter);
      document.removeEventListener('dragleave', leave);
      document.removeEventListener('drop', reset, true);
      document.removeEventListener('dragend', reset, true);
    };
  }, []);
  return active;
}

/** Provides the open session to everything below it. */
export function EditorShell({ session, onExit, onUseTemplate }: Props) {
  return (
    <SessionContext.Provider value={session}>
      <EditorLayout session={session} onExit={onExit} onUseTemplate={onUseTemplate} />
    </SessionContext.Provider>
  );
}

function EditorLayout({ session, onExit, onUseTemplate }: Props) {
  const layout = useLayout();
  const project = useProject();
  const { toast } = useFeedback();
  const modalOpen = useModalOpen();
  const importer = useImport();
  const view = useTimelineView(session);
  const [tool, setTool] = useState<ToolId>('media');
  const [panelOpen, setPanelOpen] = useState(layout !== 'compact');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const draggingFiles = useFileDragState();
  const duration = getProjectDuration(project);

  /* ---------------------------------------------------------- layout changes */
  const lastLayout = useRef<Layout>(layout);
  useEffect(() => {
    if (lastLayout.current === layout) return;
    lastLayout.current = layout;
    setPanelOpen(layout !== 'compact');
    setInspectorOpen(false);
  }, [layout]);

  /* ----------------------------------------------------------------- zoom */
  // Fit the timeline when the editor opens, and again when the first clip arrives in an empty project.
  const fitted = useRef(false);
  const lastDuration = useRef(duration);
  useLayoutEffect(() => {
    if (!fitted.current) {
      fitted.current = true;
      if (duration > 0) view.fit();
    } else if (lastDuration.current === 0 && duration > 0) {
      view.fit();
    }
    lastDuration.current = duration;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duration]);

  /* ------------------------------------------------------------ shortcuts */
  const notify = useCallback(
    (res: ActionResult) => {
      if (res.message) toast(res.message, { kind: res.ok ? 'info' : 'error' });
    },
    [toast],
  );
  const ui = useMemo(() => ({ zoom: view.zoom, fit: view.fit, help: () => setHelpOpen(true), notify }), [view.zoom, view.fit, notify]);
  useShortcuts(session, !modalOpen, ui);

  /* ------------------------------------------------------ leaving the page */
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const { status } = session.saver.getState();
      const risky = status === 'unsaved' || status === 'saving' || status === 'error' || (status === 'unavailable' && session.store.isDirty());
      if (!risky) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const flush = () => {
      if (document.visibilityState === 'hidden') void session.saver.flush();
    };
    const flushNow = () => void session.saver.flush();
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flushNow);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flushNow);
    };
  }, [session]);

  useEffect(() => {
    document.title = `${project.name} - MotionMint Studio`;
  }, [project.name]);

  /* ------------------------------------------------------------- tool rail */
  const selectTool = (next: ToolId) => {
    if (next === tool && panelOpen) setPanelOpen(false);
    else {
      setTool(next);
      setPanelOpen(true);
    }
  };
  const openMedia = useCallback(() => {
    setTool('media');
    setPanelOpen(true);
  }, []);
  const addMedia = useCallback(() => {
    openMedia();
    picker.current?.click();
  }, [openMedia]);
  const editText = useCallback(() => {
    if (layout !== 'wide') setInspectorOpen(true);
    requestAnimationFrame(() => {
      const ta = document.querySelector<HTMLTextAreaElement>('.inspector textarea');
      ta?.focus();
      ta?.select();
    });
  }, [layout]);

  /* ---------------------------------------------------- files dropped here */
  const onDrop = (e: ReactDragEvent) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return;
    openMedia();
    // The first files into an empty project go straight onto the timeline; after that they wait in the Media panel.
    void importer.run(files, { addToTimeline: getProjectDuration(session.store.getProject()) === 0 });
  };

  const panelTitle = TOOLS.find((t) => t.id === tool)?.label ?? 'Tools';
  const showPanel = panelOpen;
  const inspectorShown = layout === 'wide' || inspectorOpen;

  return (
    <>
      <div
        className={`editor editor--${layout}${showPanel ? ' has-panel' : ''}`}
        onDragOver={(e) => {
          if (Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault();
        }}
        onDrop={onDrop}
      >
        <TopBar layout={layout} onExit={onExit} onExport={() => setExportOpen(true)} onHelp={() => setHelpOpen(true)} onToggleInspector={() => setInspectorOpen((v) => !v)} inspectorOpen={inspectorOpen} />
        <MissingBanner onOpenMedia={openMedia} />

        <div className="editor__body">
          <ToolRail active={tool} panelOpen={showPanel} onSelect={selectTool} />

          {showPanel && (
            <aside className="editor__panel" aria-label={`${panelTitle} panel`}>
              {layout === 'compact' && (
                <div className="sheet__bar">
                  <span className="sheet__grab" aria-hidden="true" />
                  <IconButton small label="Close panel" onClick={() => setPanelOpen(false)}>
                    <LuX size={16} aria-hidden="true" />
                  </IconButton>
                </div>
              )}
              <PanelHost tool={tool} onUseTemplate={onUseTemplate} />
            </aside>
          )}

          <main className="editor__stage">
            <Preview onAddMedia={addMedia} onEditText={editText} />
            <Transport />
          </main>

          {inspectorShown && (
            <aside className={`editor__inspector${layout === 'wide' ? '' : ' is-drawer'}`} aria-label="Properties">
              {layout !== 'wide' && (
                <div className="drawer__bar">
                  <span className="sheet__grab" aria-hidden="true" />
                  <IconButton small label="Close properties" onClick={() => setInspectorOpen(false)}>
                    <LuX size={16} aria-hidden="true" />
                  </IconButton>
                </div>
              )}
              <Inspector />
            </aside>
          )}
        </div>

        <div className="editor__timeline">
          <Timeline view={view} onEditText={editText} />
        </div>

        <input ref={picker} type="file" hidden multiple accept={ACCEPT_ALL} onChange={(e) => { void importer.run(e.target.files, { addToTimeline: getProjectDuration(session.store.getProject()) === 0 }); e.target.value = ''; }} />

        {draggingFiles && (
          <div className="dropveil" aria-hidden="true">
            <div className="dropveil__card">
              <LuUpload size={28} />
              <strong>Drop to add to your project</strong>
              <span>Photos, videos and audio stay on this device.</span>
            </div>
          </div>
        )}
      </div>

      {exportOpen && (
        <Suspense fallback={null}>
          <ExportDialog onClose={() => setExportOpen(false)} />
        </Suspense>
      )}
      {helpOpen && <ShortcutsDialog onClose={() => setHelpOpen(false)} />}
    </>
  );
}
