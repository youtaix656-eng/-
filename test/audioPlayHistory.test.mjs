import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  upsertHistory, removeFromHistory, normalizeEntry, historyTitle, positionText, AUDIO_HISTORY_MAX, resolveJumpIndex,
} from '../src/lib/audioPlayHistory.js';

test('同じ科目は1件にまとめ、どこまで聞いたかを上書きして先頭へ寄せる', () => {
  let list = upsertHistory([], { subject: '解剖学', index: 3, total: 123, at: 1 });
  list = upsertHistory(list, { subject: '病理学概論', index: 39, total: 173, at: 2 });
  list = upsertHistory(list, { subject: '解剖学', index: 52, total: 123, at: 3 });
  assert.equal(list.length, 2);
  assert.equal(list[0].subject, '解剖学');
  assert.equal(list[0].index, 52);
  assert.equal(positionText(list[1]), '40 / 173');
});

test('件数の上限・壊れた記録は入れない・問題数を超える位置は丸める', () => {
  let list = [];
  for (let i = 0; i < AUDIO_HISTORY_MAX + 5; i++) list = upsertHistory(list, { keyword: `k${i}`, index: 0, total: 5, at: i });
  assert.equal(list.length, AUDIO_HISTORY_MAX);
  assert.equal(normalizeEntry({ subject: 'x', index: 0, total: 0 }), null);
  assert.equal(normalizeEntry({ subject: 'x' }), null);
  assert.equal(normalizeEntry({ subject: 'x', index: 99, total: 10 }).index, 9);
  assert.deepEqual(upsertHistory(list, null).length, AUDIO_HISTORY_MAX);
});

test('見出しと削除', () => {
  assert.equal(historyTitle({}), 'すべての問題');
  assert.equal(historyTitle({ subject: '解剖学', round: '第34回' }), '解剖学・34回');
  const list = upsertHistory([], { subject: '解剖学', index: 0, total: 3 });
  assert.equal(removeFromHistory(list, list[0].key).length, 0);
});

test('飛び先：並びが変わっても同じ問題へ。無ければ近い番号へ寄せて知らせる。聞き終えたものは最初から', () => {
  const ids = ['a', null, 'b', 'c', 'd'];
  assert.deepEqual(resolveJumpIndex({ qid: 'c', index: 0, total: 5 }, ids), { index: 3, moved: false });
  assert.deepEqual(resolveJumpIndex({ qid: 'zz', index: 9, total: 20 }, ids), { index: 4, moved: true });
  assert.deepEqual(resolveJumpIndex({ index: 2, total: 5 }, ids), { index: 2, moved: false });
  assert.deepEqual(resolveJumpIndex({ index: 2, total: 9 }, ids), { index: 2, moved: true });
  assert.deepEqual(resolveJumpIndex({ qid: 'c', index: 3, total: 5, done: true }, ids), { index: 0, moved: false });
  assert.deepEqual(resolveJumpIndex({ qid: 'c', index: 3, total: 5 }, []), { index: 0, moved: false });
  assert.equal(positionText({ index: 0, total: 130, done: true }), '全130問・聞き終えた');
  assert.equal(normalizeEntry({ subject: 'x', index: 1, total: 3, qid: 7, done: 1 }).qid, '7');
});

import { reviewReplayIds } from '../src/lib/audioPlayHistory.js';
import { idsSignature, newerProgress } from '../src/lib/audioProgressSync.js';

test('誤答・△✕の履歴：並び（ids）と聞いた印（heard）を持ち、未聴だけ再開する', () => {
  const e = normalizeEntry({ kind: 'review', title: '誤答・△✕ 解剖学', ids: ['a', 'b', 'c', 'd', 'a'], heard: ['a', 'c', 'zz'], qid: 'b', index: 0, total: 1 });
  assert.deepEqual(e.ids, ['a', 'b', 'c', 'd']);
  assert.deepEqual(e.heard, ['a', 'c']);
  assert.equal(e.total, 4);
  assert.equal(e.index, 1); // 最後に聞いていた問題（qid=b、まだ答えを聞いていない）から
  assert.equal(e.key, 'review|誤答・△✕ 解剖学');
  assert.equal(historyTitle(e), '誤答・△✕ 解剖学');
  assert.equal(positionText(e), '2 / 4（聞いた2問）');
  assert.deepEqual(reviewReplayIds(e), ['b', 'd']);
  const done = normalizeEntry({ ...e, heard: ['a', 'b', 'c', 'd'] });
  assert.equal(done.done, true);
  assert.deepEqual(reviewReplayIds(done), ['a', 'b', 'c', 'd']);
  assert.equal(normalizeEntry({ kind: 'review', title: 'x', ids: [], index: 0, total: 1 }), null);
  // 通常の履歴とは別の行になる
  const list = upsertHistory(upsertHistory([], { subject: '解剖学', index: 3, total: 10 }), e);
  assert.equal(list.length, 2);
});

test('idsSignature：件数が同じでも中身・順番が違えば別の署名', () => {
  assert.notEqual(idsSignature(['a', 'b']), idsSignature(['b', 'a']));
  assert.notEqual(idsSignature(['a', 'b']), idsSignature(['a', 'c']));
  assert.equal(idsSignature(['a', 'b']), idsSignature(['a', 'b']));
});

test('newerProgress：新しい方を使う・壊れた方は無視', () => {
  assert.equal(newerProgress({ index: 1, at: 5 }, { index: 2, at: 9 }).index, 2);
  assert.equal(newerProgress({ index: 1, at: 9 }, { index: 2, at: 5 }).index, 1);
  assert.equal(newerProgress(null, { index: 2, at: 5 }).index, 2);
  assert.equal(newerProgress({ index: 'x' }, null), null);
});

import { saveCurrentAsPinned, setCurrentAudioContext, AUDIO_PINNED_MAX } from '../src/lib/audioPlayHistory.js';
import { splitForSpeech } from '../src/lib/speech.js';
import { pickTopResumeCandidate } from '../src/lib/resumeHub.js';

test('保存したもの（pinned）は自動の履歴に押し出されない', () => {
  let list = [];
  list = upsertHistory(list, { subject: '解剖学', index: 3, total: 10, pinned: true, pinId: 'p1', at: 1 });
  for (let i = 0; i < AUDIO_HISTORY_MAX + 5; i++) list = upsertHistory(list, { subject: `科目${i}`, index: 0, total: 5, at: 10 + i });
  assert.ok(list.some((x) => x.key === 'pin|p1'));
  assert.equal(list.filter((x) => !x.pinned).length, AUDIO_HISTORY_MAX);
  // 同じ科目の自動の履歴が来ても、保存したものは上書きされない
  list = upsertHistory(list, { subject: '解剖学', index: 8, total: 10, at: 99 });
  assert.equal(list.find((x) => x.key === 'pin|p1').index, 3);
});

test('saveCurrentAsPinned：画面が渡した今の状態を保存。渡せない時は null', () => {
  setCurrentAudioContext(null);
  assert.equal(saveCurrentAsPinned(), null);
  setCurrentAudioContext(() => ({ subject: '生理学', index: 4, total: 20 }));
  const e = saveCurrentAsPinned(1234);
  assert.equal(e.pinned, true);
  assert.equal(e.key, 'pin|1234');
  setCurrentAudioContext(null);
});

test('splitForSpeech：長い文は句点で区切る・短い文はそのまま', () => {
  assert.deepEqual(splitForSpeech('短い文。'), ['短い文。']);
  const long = 'あ'.repeat(70) + '。' + 'い'.repeat(70) + '。';
  const parts = splitForSpeech(long);
  assert.equal(parts.length, 2);
  assert.ok(parts.every((p) => p.length <= 120));
  assert.equal(parts.join(''), long);
  const noStop = 'う'.repeat(300);
  assert.ok(splitForSpeech(noStop).every((p) => p.length <= 120));
  assert.equal(splitForSpeech(noStop).join(''), noStop);
});

test('前回の続きから：誤答・△✕の束は「まだ聞いていない問題」の数で出る', () => {
  const c = pickTopResumeCandidate({
    audioProgress: { index: 0, total: 8, at: 5, reviewKey: 'review|誤答・△✕ 解剖学', reviewTitle: '誤答・△✕ 解剖学', reviewRemaining: 7 },
    questions: [],
  });
  assert.equal(c.key, 'audio');
  assert.equal(c.subject, '解剖学');
  assert.equal(c.remaining, 7);
  assert.equal(c.reviewKey, 'review|誤答・△✕ 解剖学');
});

import { normalizeEntry as ne2 } from '../src/lib/audioPlayHistory.js';
import { test as t3 } from 'node:test';
import assert3 from 'node:assert/strict';
t3('件数しぼり込みの記録は残り、持っていない古い履歴には付けない', () => {
  const a = ne2({ subject: '解剖学', index: 3, total: 10, target: 10, offset: 20 });
  assert3.equal(a.target, 10); assert3.equal(a.offset, 20);
  const b = ne2({ subject: '解剖学', index: 3, total: 10, target: null });
  assert3.equal(b.target, null); assert3.equal(b.offset, 0);
  const c = ne2({ subject: '解剖学', index: 3, total: 10 });
  assert3.equal('target' in c, false);
});

test('再生履歴は問題番号（◯問目 / 全◯問）で出す', async () => {
  const h = await import('../src/lib/audioPlayHistory.js');
  const e = h.normalizeEntry({ index: 5, total: 21, qNo: 5, qTotal: 20, subject: '解剖学' });
  assert.equal(h.positionText(e), '5問目 / 全20問');
  assert.equal(h.positionText(h.normalizeEntry({ index: 0, total: 21, qTotal: 20, done: true })), '全20問・聞き終えた');
  assert.equal(h.positionText(h.normalizeEntry({ index: 5, total: 21 })), '6 / 21');
});

test('reviewResumePlan：並びはそのままで、聞いた所の続きから始める', async () => {
  const { reviewResumePlan } = await import('../src/lib/audioPlayHistory.js');
  assert.deepEqual(reviewResumePlan({ ids: ['a', 'b', 'c', 'd'], heard: ['a', 'b'] }), { ids: ['a', 'b', 'c', 'd'], start: 2 });
  assert.equal(reviewResumePlan({ ids: ['a', 'b', 'c'], heard: ['a', 'b', 'c'] }).start, 0);
  assert.equal(reviewResumePlan({ ids: ['a', 'b', 'c'], heard: [] }).start, 0);
  // 途中を飛ばしていた時は、最後に聞いた所の次から
  assert.equal(reviewResumePlan({ ids: ['a', 'b', 'c', 'd'], heard: ['a', 'c'] }).start, 3);
});

test('reviewResumePlan：最後に聞いていた問題（qid）を基準にする', async () => {
  const { reviewResumePlan } = await import('../src/lib/audioPlayHistory.js');
  // バーで d へ飛んで、まだ答えを聞かないうちに閉じた → d から
  assert.equal(reviewResumePlan({ ids: ['a', 'b', 'c', 'd', 'e'], heard: ['a'], qid: 'd' }).start, 3);
  // d まで聞き終えていた → 次のまだ聞いていない e から
  assert.equal(reviewResumePlan({ ids: ['a', 'b', 'c', 'd', 'e'], heard: ['a', 'd'], qid: 'd' }).start, 4);
  // 最後まで聞いていたら、飛ばした所へ戻る
  assert.equal(reviewResumePlan({ ids: ['a', 'b', 'c'], heard: ['a', 'c'], qid: 'c' }).start, 1);
});

test('保存したものがいっぱいの時は保存しない（押し出さない）', async () => {
  const mod = await import('../src/lib/audioPlayHistory.js');
  const store = {};
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const pins = Array.from({ length: mod.AUDIO_PINNED_MAX }, (_, i) => ({ subject: `科目${i}`, index: 0, total: 5, pinned: true, pinId: `p${i}`, at: i }));
  store[mod.AUDIO_HISTORY_KEY] = JSON.stringify(pins);
  mod.setCurrentAudioContext(() => ({ subject: '解剖学', index: 2, total: 10 }));
  assert.deepEqual(mod.saveCurrentAsPinned(1000), { error: 'full' });
  assert.equal(mod.loadAudioHistory().filter((x) => x.pinned).length, mod.AUDIO_PINNED_MAX);
  mod.setCurrentAudioContext(null);
  delete globalThis.localStorage;
});

test('保存の「◯回目」は、途中を消しても残っている番号と重ならない', async () => {
  const { nextPinNumber } = await import('../src/lib/audioPlayHistory.js');
  const list = [
    { pinned: true, pinName: '2026-12-06_解剖学_1回目' },
    { pinned: true, pinName: '2026-12-06_解剖学_3回目' },
    { pinned: true, pinName: '2026-12-06_生理学_5回目' },
    { pinned: false, pinName: '2026-12-06_解剖学_9回目' },
  ];
  assert.equal(nextPinNumber(list, '解剖学'), 4);
  assert.equal(nextPinNumber(list, '病理学概論'), 1);
});
