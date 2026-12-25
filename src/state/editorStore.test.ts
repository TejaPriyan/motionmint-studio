import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addSequence, imageAsset, projectWith, videoAsset } from '../core/testkit.ts';
import { deleteClip, patchClip, splitClip } from '../core/timeline.ts';
import { EditorStore } from './editorStore.ts';

function setup() {
  const base = projectWith([videoAsset('v1', 10), imageAsset('i1')]);
  const { project, ids } = addSequence(base, [{ asset: videoAsset('v1', 10), duration: 4 }, { asset: imageAsset('i1'), duration: 3 }]);
  return { store: new EditorStore(project), ids };
}

describe('EditorStore', () => {
  it('commits edits, undoes and redoes them', () => {
    const { store, ids } = setup();
    const original = store.getProject();
    assert.equal(store.canUndo(), false);
    store.commit((p) => deleteClip(p, ids[0]!));
    assert.equal(store.canUndo(), true);
    assert.notEqual(store.getProject(), original);
    assert.ok(store.undo());
    assert.equal(store.getProject(), original);
    assert.equal(store.canRedo(), true);
    assert.ok(store.redo());
    assert.equal(store.canRedo(), false);
    assert.equal(store.undo(), true);
    assert.equal(store.undo(), false, 'nothing left to undo');
  });

  it('ignores edits that change nothing', () => {
    const { store } = setup();
    assert.equal(store.commit((p) => p), false);
    assert.equal(store.canUndo(), false);
  });

  it('keeps the selection valid when its clip disappears', () => {
    const { store, ids } = setup();
    store.select(ids[1]!);
    assert.equal(store.getSelectedId(), ids[1]);
    store.commit((p) => deleteClip(p, ids[1]!));
    assert.equal(store.getSelectedId(), null);
    store.undo();
    assert.equal(store.getSelectedId(), null, 'undo does not resurrect a stale selection');
    store.select('does-not-exist');
    assert.equal(store.getSelectedId(), null);
  });

  it('can select the clip created by an edit', () => {
    const { store, ids } = setup();
    let right: string | undefined;
    store.commit(
      (p) => {
        const res = splitClip(p, ids[0]!, 2);
        right = res.rightId;
        return res.project;
      },
      { select: undefined },
    );
    assert.ok(right);
    store.select(right!);
    assert.equal(store.getSelectedId(), right);
  });

  it('collapses rapid edits that share a key into one undo step', () => {
    const { store, ids } = setup();
    for (const v of [0.9, 0.8, 0.7, 0.6]) store.commit((p) => patchClip(p, ids[0]!, { opacity: v }), { key: `opacity:${ids[0]}` });
    assert.equal(store.undoDepth(), 1);
    store.undo();
    const clip = store.getProject().tracks.flatMap((t) => t.clips).find((c) => c.id === ids[0]);
    assert.equal(clip && 'opacity' in clip ? clip.opacity : undefined, 1);
  });

  it('treats a drag gesture as a single step and can cancel it', () => {
    const { store, ids } = setup();
    const before = store.getProject();
    store.beginGesture();
    store.commit((p) => patchClip(p, ids[0]!, { opacity: 0.5 }));
    store.commit((p) => patchClip(p, ids[0]!, { opacity: 0.4 }));
    assert.equal(store.isGesturing(), true);
    store.endGesture();
    assert.equal(store.undoDepth(), 1);
    store.undo();
    assert.equal(store.getProject(), before);

    store.beginGesture();
    store.commit((p) => patchClip(p, ids[0]!, { opacity: 0.2 }));
    store.cancelGesture();
    assert.equal(store.getProject(), before);
    assert.equal(store.canUndo(), false, 'a cancelled gesture leaves no history');
  });

  it('tracks unsaved changes', () => {
    const { store, ids } = setup();
    assert.equal(store.isDirty(), false);
    store.commit((p) => deleteClip(p, ids[0]!));
    assert.equal(store.isDirty(), true);
    store.markSaved(store.getProject());
    assert.equal(store.isDirty(), false);
    store.undo();
    assert.equal(store.isDirty(), true, 'undoing past the saved point is a change');
  });

  it('notifies subscribers, and project subscribers only for document changes', () => {
    const { store, ids } = setup();
    let any = 0;
    let docs = 0;
    const offAny = store.subscribe(() => any++);
    const offDoc = store.subscribeProject(() => docs++);
    store.select(ids[0]!);
    assert.deepEqual([any, docs], [1, 0]);
    store.commit((p) => deleteClip(p, ids[1]!));
    assert.deepEqual([any, docs], [2, 1]);
    offAny();
    offDoc();
    store.undo();
    assert.deepEqual([any, docs], [2, 1]);
  });

  it('limits the undo depth', () => {
    const { store, ids } = setup();
    const limited = new EditorStore(store.getProject(), 5);
    for (let i = 0; i < 12; i++) limited.commit((p) => patchClip(p, ids[0]!, { opacity: 1 - (i + 1) / 20 }));
    assert.equal(limited.undoDepth(), 5);
  });

  it('load() replaces the project and clears history and selection', () => {
    const { store, ids } = setup();
    store.select(ids[0]!);
    store.commit((p) => deleteClip(p, ids[1]!));
    store.load(projectWith([]));
    assert.equal(store.canUndo(), false);
    assert.equal(store.getSelectedId(), null);
    assert.equal(store.isDirty(), false);
  });
});
