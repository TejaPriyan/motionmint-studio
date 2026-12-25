import { SHORTCUT_HELP } from '../state/shortcuts.ts';
import { Modal } from '../ui/Modal.tsx';
import { Button } from '../ui/controls.tsx';

function Keys({ keys }: { keys: string }) {
  return (
    <span className="keys">
      {keys.split(/\s{2}or\s{2}/).map((alt, i) => (
        <span key={alt} className="keys__alt">
          {i > 0 && <span className="keys__or">or</span>}
          {alt.split(/\s+\+\s+/).map((k, j) => (
            <span key={k + j}>
              {j > 0 && <span className="keys__plus">+</span>}
              <kbd className="kbd">{k}</kbd>
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal
      title="Keyboard shortcuts"
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose} data-autofocus>
          Done
        </Button>
      }
    >
      <dl className="shortcuts">
        {SHORTCUT_HELP.map((s) => (
          <div key={s.keys} className="shortcuts__row">
            <dt>
              <Keys keys={s.keys} />
            </dt>
            <dd>{s.action}</dd>
          </div>
        ))}
      </dl>
      <p style={{ color: 'var(--text-faint)', fontSize: 'var(--fs-sm)' }}>Shortcuts pause while you type in a field or while a dialog is open.</p>
    </Modal>
  );
}
