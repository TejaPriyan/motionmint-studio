import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commandForKey, type KeyInfo } from './shortcuts.ts';

const k = (key: string, mods: Partial<KeyInfo> = {}): KeyInfo => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });

describe('commandForKey', () => {
  it('maps the required shortcuts', () => {
    assert.deepEqual(commandForKey(k(' ')), { type: 'togglePlay' });
    assert.deepEqual(commandForKey(k('Delete')), { type: 'delete' });
    assert.deepEqual(commandForKey(k('Backspace')), { type: 'delete' });
    assert.deepEqual(commandForKey(k('s')), { type: 'split' });
    assert.deepEqual(commandForKey(k('S')), { type: 'split' });
    assert.deepEqual(commandForKey(k('z', { ctrlKey: true })), { type: 'undo' });
    assert.deepEqual(commandForKey(k('z', { metaKey: true })), { type: 'undo' });
    assert.deepEqual(commandForKey(k('Z', { ctrlKey: true, shiftKey: true })), { type: 'redo' });
    assert.deepEqual(commandForKey(k('z', { metaKey: true, shiftKey: true })), { type: 'redo' });
    assert.deepEqual(commandForKey(k('y', { ctrlKey: true })), { type: 'redo' });
    assert.deepEqual(commandForKey(k('ArrowLeft')), { type: 'step', frames: -1 });
    assert.deepEqual(commandForKey(k('ArrowRight')), { type: 'step', frames: 1 });
    assert.deepEqual(commandForKey(k('ArrowRight', { shiftKey: true })), { type: 'stepSeconds', seconds: 1 });
    assert.deepEqual(commandForKey(k('ArrowLeft', { altKey: true })), { type: 'nudge', direction: -1, fine: false });
  });

  it('keeps Ctrl+S, Ctrl+D separate from the plain keys', () => {
    assert.deepEqual(commandForKey(k('s', { ctrlKey: true })), { type: 'save' });
    assert.deepEqual(commandForKey(k('d', { metaKey: true })), { type: 'duplicate' });
    assert.equal(commandForKey(k('d')), null);
    assert.equal(commandForKey(k('x', { ctrlKey: true })), null, 'unknown combinations are left to the browser');
  });

  it('never steals keys from text fields', () => {
    for (const key of [' ', 'Delete', 'Backspace', 's', 'ArrowLeft']) assert.equal(commandForKey(k(key), 'text'), null);
    assert.equal(commandForKey(k('z', { ctrlKey: true }), 'text'), null, 'the field has its own undo');
  });

  it('leaves Space to buttons and arrows to sliders', () => {
    assert.equal(commandForKey(k(' '), 'control'), null);
    assert.deepEqual(commandForKey(k('Delete'), 'control'), { type: 'delete' });
    assert.equal(commandForKey(k('ArrowLeft'), 'slider'), null);
    assert.deepEqual(commandForKey(k(' '), 'slider'), { type: 'togglePlay' });
  });

  it('covers navigation and zoom', () => {
    assert.deepEqual(commandForKey(k('Home')), { type: 'toStart' });
    assert.deepEqual(commandForKey(k('End')), { type: 'toEnd' });
    assert.deepEqual(commandForKey(k('+')), { type: 'zoom', direction: 1 });
    assert.deepEqual(commandForKey(k('=')), { type: 'zoom', direction: 1 });
    assert.deepEqual(commandForKey(k('-')), { type: 'zoom', direction: -1 });
    assert.deepEqual(commandForKey(k('0')), { type: 'fit' });
    assert.deepEqual(commandForKey(k('Escape')), { type: 'deselect' });
    assert.equal(commandForKey(k('q')), null);
  });
});
