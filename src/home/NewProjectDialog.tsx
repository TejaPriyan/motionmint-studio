import { useState } from 'react';
import { ASPECTS } from '../core/constants.ts';
import type { AspectId } from '../core/types.ts';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/controls.tsx';

interface Props {
  onCreate: (opts: { name: string; aspect: AspectId }) => void;
  onClose: () => void;
  defaultAspect?: AspectId;
}

/** Name and shape for a blank project. The shapes are drawn to scale. */
export function NewProjectDialog({ onCreate, onClose, defaultAspect = '9:16' }: Props) {
  const [name, setName] = useState('Untitled project');
  const [aspect, setAspect] = useState<AspectId>(defaultAspect);
  const submit = () => onCreate({ name: name.trim() || 'Untitled project', aspect });
  return (
    <Modal
      title="Create new project"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit}>
            Create project
          </Button>
        </>
      }
    >
      <form
        className="field"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="field">
          <span className="field__label">Project name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} data-autofocus onFocus={(e) => e.currentTarget.select()} />
        </label>
      </form>
      <div className="field" role="radiogroup" aria-label="Shape">
        <span className="field__label" aria-hidden="true">
          Shape
        </span>
        <div className="shape-grid">
          {ASPECTS.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={aspect === a.id} className="shape" onClick={() => setAspect(a.id)}>
              <span className="shape__box" style={{ aspectRatio: `${a.w} / ${a.h}` }} aria-hidden="true" />
              <span className="shape__name">{a.label}</span>
              <span className="shape__hint">{a.hint}</span>
            </button>
          ))}
        </div>
        <span style={{ color: 'var(--text-faint)', fontSize: 'var(--fs-xs)' }}>You can change the shape later in the editor.</span>
      </div>
    </Modal>
  );
}
