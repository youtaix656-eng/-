import test from 'node:test';
import assert from 'node:assert/strict';
import { seiriBookQuestions, mergeBookEntry, SEIRI_BOOK_TITLE } from '../src/lib/seiriBook.js';
import { upsertHistory, AUDIO_HISTORY_MAX } from '../src/lib/audioPlayHistory.js';
import SEIRI_QUESTIONS from '../src/data/seiriQuestions.js';

test('黄色い丸は seiri-ox- の問題だけを番号順に集める（複製しない）', () => {
  const list = seiriBookQuestions([{ id: 'seiri-ox-010' }, { id: 'x' }, { id: 'seiri-ox-002' }, { id: 'seiri-ox-1100' }]);
  assert.deepEqual(list.map((q) => q.id), ['seiri-ox-002', 'seiri-ox-010', 'seiri-ox-1100']);
  const real = seiriBookQuestions(SEIRI_QUESTIONS);
  assert.ok(real.length >= 1598);
  assert.ok(real.every((q) => q.subject === '生理学' && q.type === 'ox'));
});

test('前回の続きに、あとから足された問題を後ろへ足す', () => {
  const m = mergeBookEntry({ ids: ['a', 'b'], heard: ['a', 'b'], done: true }, ['a', 'b', 'c']);
  assert.deepEqual(m.ids, ['a', 'b', 'c']);
  assert.equal(m.done, false); // 新しい問題だけ流せる
  const m2 = mergeBookEntry({ ids: ['a', 'gone'], heard: ['gone'] }, ['a']);
  assert.deepEqual(m2.ids, ['a']);
  assert.deepEqual(m2.heard, []);
});

test('黄色い丸の束は、ほかの束を何件聞いても再生履歴から押し出されない', () => {
  let list = upsertHistory([], { kind: 'review', title: SEIRI_BOOK_TITLE, ids: ['seiri-ox-001'], heard: ['seiri-ox-001'], index: 0, total: 1, at: 0 });
  for (let i = 0; i < AUDIO_HISTORY_MAX + 5; i++) list = upsertHistory(list, { keyword: `k${i}`, index: 0, total: 5, at: i + 1 });
  assert.ok(list.some((x) => x.title === SEIRI_BOOK_TITLE));
  assert.equal(list.filter((x) => x.title !== SEIRI_BOOK_TITLE).length, AUDIO_HISTORY_MAX);
});
