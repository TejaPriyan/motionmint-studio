import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { createBlankProject } from './core/project.ts';
import type { AspectId, Asset, Project } from './core/types.ts';
import { HomeScreen } from './home/HomeScreen.tsx';

const EditorShell = lazy(() => import('./editor/EditorShell.tsx').then((m) => ({ default: m.EditorShell })));
import { MediaLibrary, importFiles } from './media/library.ts';
import { placeAsset } from './state/actions.ts';
import { createSession, openSession, type EditorSession } from './state/session.ts';
import { unpackProjectArchive } from './storage/archive.ts';
import { ErrorBoundary } from './ui/ErrorBoundary.tsx';
import { TooltipLayer } from './ui/TooltipLayer.tsx';
import { FeedbackProvider, useFeedback } from './ui/feedback.tsx';

type View = { kind: 'home' } | { kind: 'busy'; label: string } | { kind: 'editor'; session: EditorSession };

/** The shape that suits the first picture or clip: tall for portrait footage, wide for landscape, square otherwise. */
function aspectFor(asset: Asset | undefined): AspectId {
  if (!asset || !asset.width || !asset.height) return '9:16';
  const r = asset.width / asset.height;
  return r < 0.95 ? '9:16' : r > 1.05 ? '16:9' : '1:1';
}

function baseName(file: string): string {
  return file.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 60) || 'Untitled project';
}

function Shell() {
  const { toast } = useFeedback();
  const [view, setView] = useState<View>({ kind: 'home' });
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    document.title = view.kind === 'editor' ? 'MotionMint Studio' : 'MotionMint Studio - edit video in your browser';
  }, [view.kind]);

  const start = useCallback((session: EditorSession) => {
    setProblem(null);
    setView({ kind: 'editor', session });
  }, []);

  const createBlank = useCallback(
    (opts: { name: string; aspect: AspectId }) => {
      start(createSession(createBlankProject({ name: opts.name, aspect: opts.aspect })));
    },
    [start],
  );

  const importAndCreate = useCallback(
    async (files: File[]) => {
      setView({ kind: 'busy', label: `Reading ${files.length} ${files.length === 1 ? 'file' : 'files'}...` });
      const library = new MediaLibrary();
      const { assets, issues } = await importFiles(files, library, { allowed: ['image', 'video', 'audio'] });
      if (!assets.length) {
        library.dispose();
        setView({ kind: 'home' });
        const first = issues[0];
        setProblem(first ? `${first.fileName}: ${first.message}${issues.length > 1 ? ` (and ${issues.length - 1} more)` : ''}` : 'None of those files could be imported.');
        return;
      }
      const firstVisual = assets.find((a) => a.kind !== 'audio');
      let project: Project = { ...createBlankProject({ name: baseName(assets[0]!.name), aspect: aspectFor(firstVisual) }), assets };
      for (const asset of assets) project = placeAsset(project, asset).project;
      start(createSession(project, library));
      for (const issue of issues) toast(`${issue.fileName}: ${issue.message}`, { kind: issue.severity === 'error' ? 'error' : 'info', ms: 9000 });
    },
    [start, toast],
  );

  const openBackupDirect = useCallback(
    async (file: File) => {
      setView({ kind: 'busy', label: 'Opening backup...' });
      try {
        const unpacked = await unpackProjectArchive(file, { freshId: true });
        const library = new MediaLibrary();
        for (const [id, blob] of unpacked.blobs) library.setBlob(id, blob);
        for (const id of unpacked.missing) library.markMissing(id);
        start(createSession(unpacked.project, library));
      } catch (err) {
        setView({ kind: 'home' });
        setProblem(err instanceof Error ? err.message : 'That backup file could not be opened.');
      }
    },
    [start],
  );

  const open = useCallback(
    async (id: string) => {
      setView({ kind: 'busy', label: 'Opening project...' });
      try {
        start(await openSession(id));
      } catch (err) {
        setView({ kind: 'home' });
        setProblem(err instanceof Error ? err.message : 'That project could not be opened.');
      }
    },
    [start],
  );

  const closeEditor = useCallback(async (session: EditorSession) => {
    setView({ kind: 'busy', label: 'Saving...' });
    await session.close();
    setView({ kind: 'home' });
  }, []);

  /** Leaves the open project (saving it) and starts editing a different one, e.g. one made from a template. */
  const switchProject = useCallback(
    async (from: EditorSession, project: Project, library: MediaLibrary) => {
      setView({ kind: 'busy', label: 'Saving...' });
      await from.close();
      start(createSession(project, library));
    },
    [start],
  );

  if (view.kind === 'editor') {
    const current = view.session;
    return (
      <Suspense
        fallback={
          <div className="busy" role="status">
            Loading editor...
          </div>
        }
      >
        <EditorShell
          key={current.store.getProject().id}
          session={current}
          onExit={() => void closeEditor(current)}
          onUseTemplate={(project, library) => void switchProject(current, project, library)}
        />
      </Suspense>
    );
  }
  if (view.kind === 'busy') {
    return (
      <div className="busy" role="status">
        {view.label}
      </div>
    );
  }
  return (
    <HomeScreen
      problem={problem}
      onCreateBlank={createBlank}
      onImport={(files) => void importAndCreate(files)}
      onImportBackup={(file) => void openBackupDirect(file)}
      onUseTemplate={(project, library) => start(createSession(project, library))}
      onOpen={(id) => void open(id)}
    />
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <FeedbackProvider>
        <Shell />
        <TooltipLayer />
      </FeedbackProvider>
    </ErrorBoundary>
  );
}
