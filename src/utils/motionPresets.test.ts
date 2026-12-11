import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStaggerDelay,
  formatAnimatedValue,
  getSeverityPulseSpec,
  splitHeadlineWords,
} from './motionPresets';

test('formatAnimatedValue handles decimals, suffixes, and negative zero', () => {
  assert.equal(formatAnimatedValue(64.44, 1), '64.4');
  assert.equal(formatAnimatedValue(820.2, 0), '820');
  assert.equal(formatAnimatedValue(14.8, 1, '', ' m²'), '14.8 m²');
  assert.equal(formatAnimatedValue(-0.0001, 1), '0.0');
  assert.equal(formatAnimatedValue(Number.NaN, 1), '0.0');
});

test('getSeverityPulseSpec orders cadence from critical fastest to moderate slowest', () => {
  const critical = getSeverityPulseSpec('critical');
  const severe = getSeverityPulseSpec('severe');
  const moderate = getSeverityPulseSpec('moderate');
  assert.ok(critical.durationSec < severe.durationSec);
  assert.ok(severe.durationSec < moderate.durationSec);
  assert.ok(critical.maxScale > moderate.maxScale);
});

test('computeStaggerDelay caps long lists cleanly', () => {
  assert.equal(computeStaggerDelay(0, 0.04, 0.32), 0);
  assert.equal(computeStaggerDelay(3, 0.04, 0.32), 0.12);
  assert.equal(computeStaggerDelay(25, 0.04, 0.32), 0.32);
});

test('splitHeadlineWords splits tagline cleanly', () => {
  assert.deepEqual(splitHeadlineWords('See beyond the surface.'), [
    'See',
    'beyond',
    'the',
    'surface.',
  ]);
});
