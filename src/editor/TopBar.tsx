import { useEffect, useState } from 'react';
import { LuChevronLeft, LuCircleCheck, LuClock, LuDownload, LuKeyboard, LuLoader, LuPanelRight, LuRedo2, LuTriangleAlert, LuUndo2 } from 'react-icons/lu';
import { Mark } from '../home/Wordmark.tsx';
import { renameProject } from '../state/actions.ts';
import { useCanRedo, useCanUndo, useProject, useSaveLabel, useSaveState, useSelectedId, useSession, type Layout } from '../state/hooks.ts';
import { Button, IconButton } from '../ui/controls.tsx';

function ProjectName() {
  const session = useSession();
  const project = useProject();
  const [draft, setDraft] = useState(project.name);
  useEffect(() => setDraft(project.name), [project.name]);
  const finish = () => {
    const name = draft.trim() || 'Untitled project';
    setDraft(name);
    if (name !== project.name) renameProject(session, name);
  };
  return (
    <input
      className="topbar__name"
      value={draft}
      maxLength={80}
      aria-label="Project name"
      data-tip="Rename project"
      style={{ width: `${Math.min(34, Math.max(10, draft.length + 2))}ch` }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setDraft(project.name);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function SaveStatus() {
  const session = useSession();
  const state = useSaveState();
  const label = useSaveLabel();
  const Icon = state.status === 'saving' ? LuLoader : state.status === 'saved' ? LuCircleCheck : state.status === 'unsaved' ? LuClock : LuTriangleAlert;
  return (
    <span className={`savestate savestate--${state.status}`} role="status" data-tip={state.message ?? 'Changes save automatically in this browser'}>
      <Icon size={15} aria-hidden="true" className={state.status === 'saving' ? 'spin' : undefined} />
      <span className="savestate__text">{label}</span>
      {state.status === 'error' && (
        <button type="button" className="savestate__retry" onClick={() => void session.saver.flush()}>
          Try again
        </button>
      )}
    </span>
  );
}

interface Props {
  layout: Layout;
  onExit: () => void;
  onExport: () => void;
  onHelp: () => void;
  onToggleInspector: () => void;
  inspectorOpen: boolean;
}

export function TopBar({ layout, onExit, onExport, onHelp, onToggleInspector, inspectorOpen }: Props) {
  const { store } = useSession();
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();
  const hasSelection = useSelectedId() !== null;
  return (
    <header className="topbar">
      <IconButton label="Back to projects" onClick={onExit}>
        <LuChevronLeft size={20} aria-hidden="true" />
      </IconButton>
      {layout !== 'compact' && <Mark size={24} />}
      <ProjectName />
      <SaveStatus />
      <span className="spacer" />
      <IconButton label="Undo (Ctrl/Cmd+Z)" onClick={() => store.undo()} disabled={!canUndo}>
        <LuUndo2 size={18} aria-hidden="true" />
      </IconButton>
      <IconButton label="Redo (Ctrl/Cmd+Shift+Z)" onClick={() => store.redo()} disabled={!canRedo}>
        <LuRedo2 size={18} aria-hidden="true" />
      </IconButton>
      {layout !== 'compact' && (
        <IconButton label="Keyboard shortcuts (?)" onClick={onHelp}>
          <LuKeyboard size={18} aria-hidden="true" />
        </IconButton>
      )}
      {layout !== 'wide' && (
        <span className="topbar__inspector">
          <IconButton label={inspectorOpen ? 'Hide properties' : 'Show properties'} active={inspectorOpen} onClick={onToggleInspector}>
            <LuPanelRight size={18} aria-hidden="true" />
          </IconButton>
          {hasSelection && !inspectorOpen && <i className="topbar__dot" aria-hidden="true" />}
        </span>
      )}
      <Button variant="primary" className="topbar__export" aria-label="Export" onClick={onExport}>
        <LuDownload size={17} aria-hidden="true" />
        <span className="topbar__exportText">Export</span>
      </Button>
    </header>
  );
}
