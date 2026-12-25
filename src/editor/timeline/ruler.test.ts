import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rulerLabel, rulerStep, rulerTicks } from './ruler.ts';

describe('timeline ruler', () => {
  it('picks a step that keeps labels readable at every zoom', () => {
    assert.equal(rulerStep(64), 2);
    assert.equal(rulerStep(480), 0.2);
    assert.equal(rulerStep(6), 15);
    for (const pps of [6, 10, 24, 64, 120, 300, 480]) assert.ok(rulerStep(pps) * pps >= 84 || rulerStep(pps) === 3600);
  });

  it('labels whole seconds as m:ss and sub-second steps with a tenth', () => {
    assert.equal(rulerLabel(65, 5), '1:05');
    assert.equal(rulerLabel(0, 2), '0:00');
    assert.equal(rulerLabel(1.5, 0.5), '0:01.5');
    assert.equal(rulerLabel(600, 60), '10:00');
  });

  it('generates only the ticks in the requested window, with majors on round times', () => {
    const ticks = rulerTicks(10, 20, 64); // step 2s
    assert.ok(ticks.length > 5 && ticks.length < 80);
    const majors = ticks.filter((t) => t.major);
    assert.ok(majors.every((t) => Math.abs(t.time / 2 - Math.round(t.time / 2)) < 1e-9), 'majors fall on multiples of the step');
    assert.ok(majors.every((t) => t.label));
    assert.ok(ticks.filter((t) => !t.major).every((t) => t.label === undefined));
    assert.ok(ticks[0]!.time <= 10 && ticks[ticks.length - 1]!.time >= 20);
  });

  it('never starts before zero and stays small for very long projects', () => {
    assert.equal(rulerTicks(-5, 4, 64)[0]!.time, 0);
    assert.ok(rulerTicks(3000, 3060, 6).length < 120);
  });
});
