import test from 'node:test';
import assert from 'node:assert/strict';
import { expandBatchOps, playNativeBatch, NATIVE_CHUNK_MAX } from '../src/lib/speech.js';

// 端末の読み上げを模したもの：並べた順に1つずつ読み、stop で並んでいる分を「止められた」で返す
function fakeTts({ hangAt = -1 } = {}) {
  let gen = 0;
  let tail = Promise.resolve();
  const said = [];
  let n = 0;
  const enqueue = (work) => {
    const g = gen;
    const r = tail.then(() => (g !== gen ? { canceled: true } : work(g)));
    tail = r.catch(() => {});
    return r;
  };
  return {
    said,
    speak: ({ text }) => enqueue(async (g) => {
      n += 1;
      if (n === hangAt) return new Promise(() => {});
      said.push(text);
      await new Promise((r) => setTimeout(r, 2));
      return { canceled: g !== gen };
    }),
    silence: () => enqueue(async (g) => { await new Promise((r) => setTimeout(r, 2)); return { canceled: g !== gen }; }),
    stop: () => { gen += 1; tail = Promise.resolve(); },
    reset: () => {},
  };
}
function withTts(tts, fn) {
  globalThis.window = { Capacitor: { isNativePlatform: () => true, Plugins: { NativeTts: tts } }, dispatchEvent: () => {} };
  return Promise.resolve(fn()).finally(() => { delete globalThis.window; });
}

test('expandBatchOps：長い文は区切り、空の文・0秒の無音は落とす', () => {
  const long = 'あ'.repeat(NATIVE_CHUNK_MAX + 10);
  const out = expandBatchOps([{ say: '1問目。' }, { silenceMs: 0 }, { say: '  ' }, { say: long }, { silenceMs: 1200 }]);
  assert.deepEqual(out.map((o) => o.src), [0, 3, 3, 4]);
  assert.equal(out[3].silenceMs, 1200);
});

test('playNativeBatch：並べた順に読み、各opを読み終えた時に1回ずつ知らせる', async () => {
  const tts = fakeTts();
  const done = [];
  await withTts(tts, () => playNativeBatch([{ say: 'A' }, { silenceMs: 500 }, { say: 'B' }], { onOpDone: (j) => done.push(j) }));
  assert.deepEqual(tts.said, ['A', 'B']);
  assert.deepEqual(done, [0, 1, 2]);
});

test('playNativeBatch：止めたら（中断）その後ろに並べた分は読まない', async () => {
  const tts = fakeTts();
  const c = new AbortController();
  await withTts(tts, async () => {
    const pr = playNativeBatch([{ say: 'A' }, { say: 'B' }, { say: 'C' }], { signal: c.signal, onOpDone: (j) => { if (j === 0) c.abort(); } });
    await assert.rejects(pr, (e) => e.name === 'AbortError');
  });
  // 端末は A のあとすぐ B を読み始めるので B は途中で止められる。C は読まれない
  assert.ok(!tts.said.includes('C'));
});

test('playNativeBatch：固まった時は作り直して、残りを1回だけ並べ直して最後まで読む', async () => {
  const tts = fakeTts({ hangAt: 2 });
  const r = await withTts(tts, () => playNativeBatch([{ say: 'A' }, { silenceMs: 0.1 }, { say: 'B' }, { say: 'C' }], {}));
  // 2つ目の読み上げ（B）が固まる → 作り直し → C を並べ直して読む
  assert.equal(r.reset, true);
  assert.deepEqual(tts.said, ['A', 'C']);
});
