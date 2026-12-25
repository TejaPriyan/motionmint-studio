import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { History } from './history.ts';

describe('History', () => {
  test('undo and redo walk through snapshots', () => {
    const h = new History(0);
    h.push(1);
    h.push(2);
    assert.equal(h.present, 2);
    assert.equal(h.undo(), 1);
    assert.equal(h.undo(), 0);
    assert.equal(h.undo(), undefined);
    assert.equal(h.redo(), 1);
    assert.equal(h.redo(), 2);
    assert.equal(h.redo(), undefined);
    assert.equal(h.canUndo, true);
    assert.equal(h.canRedo, false);
  });

  test('a new edit after an undo discards the redo branch', () => {
    const h = new History(0);
    h.push(1);
    h.push(2);
    h.undo();
    h.push(9);
    assert.equal(h.canRedo, false);
    assert.equal(h.undo(), 1);
  });

  test('pushes with the same key inside the window collapse into one step', () => {
    const h = new History(0);
    h.push(1, 'slider', 1000);
    h.push(2, 'slider', 1200);
    h.push(3, 'slider', 1400);
    assert.equal(h.present, 3);
    assert.equal(h.past.length, 1);
    assert.equal(h.undo(), 0);
  });

  test('different keys, or a long pause, start a new step', () => {
    const h = new History(0);
    h.push(1, 'a', 1000);
    h.push(2, 'b', 1100);
    h.push(3, 'b', 5000);
    assert.equal(h.past.length, 3);
  });

  test('a gesture is one undo step no matter how many updates it contains', () => {
    const h = new History(0);
    h.begin();
    h.push(1);
    h.push(2);
    h.push(3);
    assert.equal(h.canUndo, false);
    h.end();
    assert.equal(h.past.length, 1);
    assert.equal(h.undo(), 0);
    assert.equal(h.redo(), 3);
  });

  test('a gesture that changes nothing records nothing', () => {
    const h = new History(5);
    h.begin();
    h.push(5);
    h.end();
    assert.equal(h.canUndo, false);
  });

  test('history is capped at the limit', () => {
    const h = new History(0, 3);
    for (let i = 1; i <= 10; i++) h.push(i);
    assert.equal(h.past.length, 3);
    assert.deepEqual(h.past, [7, 8, 9]);
  });

  test('identical pushes are ignored', () => {
    const obj = { a: 1 };
    const h = new History(obj);
    h.push(obj);
    assert.equal(h.canUndo, false);
  });
});
