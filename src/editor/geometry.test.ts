import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { angleFromUp, corners, distance, KNOB_GAP, layoutHandles, normalizeAngle, pointInBox, rotateAround, snapAngle } from './geometry.ts';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

describe('geometry', () => {
  it('rotates points clockwise on a y-down canvas', () => {
    const p = rotateAround({ x: 10, y: 0 }, { x: 0, y: 0 }, 90);
    near(p.x, 0);
    near(p.y, 10);
  });

  it('hit-tests rotated boxes in their own space', () => {
    const box = { cx: 100, cy: 100, w: 100, h: 20, rotation: 90 };
    assert.equal(pointInBox(box, 100, 140), true, 'the long side now points down');
    assert.equal(pointInBox(box, 140, 100), false);
    assert.equal(pointInBox(box, 100, 100), true);
    assert.equal(pointInBox(box, 100, 155), false);
    assert.equal(pointInBox(box, 100, 155, 6), true, 'padding enlarges the target');
  });

  it('computes corners', () => {
    const [tl, tr, br, bl] = corners({ cx: 50, cy: 50, w: 20, h: 10, rotation: 0 });
    assert.deepEqual([tl!.x, tl!.y, br!.x, br!.y], [40, 45, 60, 55]);
    assert.deepEqual([tr!.x, tr!.y, bl!.x, bl!.y], [60, 45, 40, 55]);
  });

  it('measures the rotation handle angle from straight up', () => {
    const c = { x: 0, y: 0 };
    near(angleFromUp(c, { x: 0, y: -10 }), 0);
    near(angleFromUp(c, { x: 10, y: 0 }), 90);
    near(angleFromUp(c, { x: 0, y: 10 }), 180);
    near(angleFromUp(c, { x: -10, y: 0 }), -90);
  });

  it('normalises and snaps angles', () => {
    near(normalizeAngle(190), -170);
    near(normalizeAngle(-190), 170);
    near(normalizeAngle(720), 0);
    assert.equal(snapAngle(88), 90);
    assert.equal(snapAngle(80), 80);
    assert.equal(snapAngle(-2), 0);
  });

  it('measures distance', () => {
    near(distance({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
  });

  describe('handle layout', () => {
    const room = { left: -10, top: -10, right: 690, bottom: 390 }; // a 680 x 380 picture with 10px of room round it

    it('leaves the handles on the box when there is room', () => {
      const box = { cx: 340, cy: 190, w: 200, h: 100, rotation: 0 };
      const h = layoutHandles(box, room);
      assert.deepEqual(h.corners, corners(box));
      near(h.knob.x, 340);
      near(h.knob.y, 190 - 50 - KNOB_GAP);
      assert.ok(h.stem, 'the stem joins the box to the knob');
      near(h.stem.from.y, 140);
      near(h.stem.angle, 0);
      near(h.stem.length, KNOB_GAP - 8);
    });

    it('keeps the rotate knob reachable when the layer fills the picture', () => {
      const h = layoutHandles({ cx: 340, cy: 190, w: 680, h: 380, rotation: 0 }, room);
      assert.ok(h.knob.y >= room.top + 12 - 1e-9, 'inside the visible area');
      assert.equal(h.knob.x, 340);
      assert.equal(h.stem, null, 'no stem when the knob has no room outside the box');
    });

    it('shortens the stem when there is only a little room above the box', () => {
      const h = layoutHandles({ cx: 340, cy: 190, w: 680, h: 380, rotation: 0 }, { ...room, top: -40 });
      near(h.knob.y, -28);
      assert.ok(h.stem);
      near(h.stem.length, 28 - 8);
      near(h.stem.angle, 0);
    });

    it('pulls every handle back inside when the layer is bigger than the picture', () => {
      const h = layoutHandles({ cx: 340, cy: 190, w: 1000, h: 700, rotation: 0 }, room);
      for (const p of [...h.corners, h.knob]) {
        assert.ok(p.x >= room.left && p.x <= room.right && p.y >= room.top && p.y <= room.bottom, `${p.x},${p.y} is out of reach`);
      }
      assert.deepEqual([h.corners[0]!.x, h.corners[0]!.y], [0, 0], 'top-left lands on the picture corner');
      assert.deepEqual([h.corners[2]!.x, h.corners[2]!.y], [680, 380]);
    });

    it('follows the rotation, and pins a knob that would leave on the side', () => {
      const free = layoutHandles({ cx: 340, cy: 190, w: 100, h: 100, rotation: 90 }, room);
      near(free.knob.x, 340 + 50 + KNOB_GAP);
      near(free.knob.y, 190);
      const edge = layoutHandles({ cx: 640, cy: 190, w: 100, h: 100, rotation: 90 }, room);
      assert.ok(edge.knob.x <= room.right - 12 + 1e-9);
    });
  });
});
