import { useState } from 'react';
import { LuCopy, LuDownload, LuFilm, LuPencil, LuTrash2 } from 'react-icons/lu';
import { formatDate, formatDuration } from '../core/util.ts';
import type { ProjectSummary } from '../storage/types.ts';
import { Modal } from '../ui/Modal.tsx';
import { Button, IconButton } from '../ui/controls.tsx';
import { useFeedback } from '../ui/feedback.tsx';

interface Props {
  /** null while loading. */
  projects: ProjectSummary[] | null;
  storageAvailable: boolean;
  onOpen: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onBackup: (id: string) => void;
  onDelete: (id: string) => void;
  onCreate: () => void;
}

export function RecentProjects({ projects, storageAvailable, onOpen, onRename, onDuplicate, onBackup, onDelete, onCreate }: Props) {
  const { confirm } = useFeedback();
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);
  const [draft, setDraft] = useState('');

  if (!storageAvailable) {
    return (
      <div className="notice notice--warn" role="status">
        This browser isn't allowing local storage (private windows often block it), so projects can't be saved or listed here. You can still edit and export in this session.
      </div>
    );
  }
  if (projects === null) return <p style={{ color: 'var(--text-faint)' }}>Loading your projects...</p>;
  if (projects.length === 0) {
    return (
      <div className="empty">
        <LuFilm size={28} aria-hidden="true" />
        <h3>No projects yet</h3>
        <p>Create a project, import a few clips, or start from a template below. Your work saves automatically in this browser.</p>
        <Button variant="primary" onClick={onCreate}>
          Create new project
        </Button>
      </div>
    );
  }

  const finishRename = () => {
    if (renaming) onRename(renaming.id, draft);
    setRenaming(null);
  };

  return (
    <>
      <ul className="pgrid">
        {projects.map((p) => (
          <li key={p.id} className="pcard">
            <button type="button" className="pcard__open" onClick={() => onOpen(p.id)} aria-label={`Open ${p.name}`}>
              <span className="pcard__thumb">{p.thumbnail ? <img src={p.thumbnail} alt="" draggable={false} /> : <LuFilm size={26} aria-hidden="true" />}</span>
              <span className="pcard__name">{p.name}</span>
              <span className="pcard__meta">
                <span className="badge">{p.aspect}</span>
                <span className="badge">{formatDuration(p.duration)}</span>
              </span>
              <span className="pcard__date">Edited {formatDate(p.updatedAt)}</span>
            </button>
            <div className="pcard__actions">
              <IconButton
                label={`Rename ${p.name}`}
                small
                onClick={() => {
                  setDraft(p.name);
                  setRenaming(p);
                }}
              >
                <LuPencil size={15} aria-hidden="true" />
              </IconButton>
              <IconButton label={`Duplicate ${p.name}`} small onClick={() => onDuplicate(p.id)}>
                <LuCopy size={15} aria-hidden="true" />
              </IconButton>
              <IconButton label={`Download backup of ${p.name}`} small onClick={() => onBackup(p.id)}>
                <LuDownload size={15} aria-hidden="true" />
              </IconButton>
              <IconButton
                label={`Delete ${p.name}`}
                small
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Delete this project?',
                    body: (
                      <>
                        <strong>{p.name}</strong> and the media stored with it will be removed from this browser. Videos you already exported are not affected. This can't be undone.
                      </>
                    ),
                    confirmLabel: 'Delete project',
                    danger: true,
                  });
                  if (ok) onDelete(p.id);
                }}
              >
                <LuTrash2 size={15} aria-hidden="true" />
              </IconButton>
            </div>
          </li>
        ))}
      </ul>
      {renaming && (
        <Modal
          title="Rename project"
          onClose={() => setRenaming(null)}
          footer={
            <>
              <Button onClick={() => setRenaming(null)}>Cancel</Button>
              <Button variant="primary" onClick={finishRename}>
                Save name
              </Button>
            </>
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              finishRename();
            }}
          >
            <label className="field">
              <span className="field__label">Project name</span>
              <input className="input" value={draft} maxLength={80} onChange={(e) => setDraft(e.target.value)} data-autofocus onFocus={(e) => e.currentTarget.select()} />
            </label>
          </form>
        </Modal>
      )}
    </>
  );
}
