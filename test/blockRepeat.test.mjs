import test from 'node:test';
import assert from 'node:assert/strict';
import { blockRepeat } from '../src/lib/recStudy.js';

const q = (i) => ({ kind: 'question', q: { id: `q${i}` } });

test('20問ずつ2回：1〜20▶1〜20▶21〜25▶21〜25', () => {
  const items = Array.from({ length: 25 }, (_, i) => q(i + 1));
  const out = blockRepeat(items, 20);
  assert.equal(out.length, 25 * 2 + 4);
  assert.deepEqual(out[0], { kind: 'blockNote', from: 1, to: 20, round: 1 });
  assert.equal(out[1].q.id, 'q1');
  assert.deepEqual(out[21], { kind: 'blockNote', from: 1, to: 20, round: 2 });
  assert.equal(out[22].q.id, 'q1');
  assert.equal(out[22].block2, true);
  assert.deepEqual(out[42], { kind: 'blockNote', from: 21, to: 25, round: 1 });
  assert.equal(out.at(-1).q.id, 'q25');
});

test('案内の項目は1回目だけ・再登場はかたまりの数に入れない', () => {
  const items = [{ kind: 'intro' }, q(1), { kind: 'progress' }, q(2), { ...q(1), reappear: true }, q(3)];
  const out = blockRepeat(items, 2);
  assert.equal(out[0].kind, 'intro');
  assert.deepEqual(out.filter((x) => x.kind === 'blockNote').map((x) => [x.from, x.to, x.round]), [[1, 2, 1], [1, 2, 2], [3, 3, 1], [3, 3, 2]]);
  assert.equal(out.filter((x) => x.kind === 'progress').length, 1);
});
