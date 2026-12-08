import test from 'node:test';
import assert from 'node:assert/strict';
import { stampOf, pickNewerRaw } from '../src/lib/nativeMirror.js';

test('stampOf：オブジェクトは at、配列は中の at の最大、読めなければ0', () => {
  assert.equal(stampOf(JSON.stringify({ at: 5 })), 5);
  assert.equal(stampOf(JSON.stringify([{ at: 3 }, { at: 9 }])), 9);
  assert.equal(stampOf('こわれた'), 0);
});

test('pickNewerRaw：端末の控えの方が新しい時だけ戻す・片方しか無ければそれ', () => {
  const a = JSON.stringify({ index: 1, at: 10 });
  const b = JSON.stringify({ index: 7, at: 20 });
  assert.equal(pickNewerRaw(a, b), b);
  assert.equal(pickNewerRaw(b, a), b);
  assert.equal(pickNewerRaw(null, b), b);
  assert.equal(pickNewerRaw(a, null), a);
  assert.equal(pickNewerRaw(null, null), null);
});

test('mirrorDelayFor：大きな値は30秒ごと・小さな値は4秒ごと', async () => {
  const { mirrorDelayFor, MIRROR_DELAY_MS, MIRROR_LARGE_DELAY_MS, MIRROR_LARGE_CHARS } = await import('../src/lib/nativeMirror.js');
  assert.equal(mirrorDelayFor('{"at":1}'), MIRROR_DELAY_MS);
  assert.equal(mirrorDelayFor('x'.repeat(MIRROR_LARGE_CHARS + 1)), MIRROR_LARGE_DELAY_MS);
});
