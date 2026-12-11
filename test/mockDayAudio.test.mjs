import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mockDays, mockDayWrongIds, localDayKey, mockDayLabel } from '../src/lib/mockDayAudio.js';

const at = (y, m, d, h = 10) => new Date(y, m - 1, d, h).getTime();
const qs = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));

test('模試の日の一覧は新しい順・同じ日はまとめる', () => {
  const days = mockDays([
    { at: at(2026, 12, 9), modeLabel: '午前' },
    { at: at(2026, 12, 10, 9), modeLabel: '午前' },
    { at: at(2026, 12, 10, 14), modeLabel: '午後' },
  ]);
  assert.deepEqual(days.map((d) => d.day), ['2026-12-10', '2026-12-09']);
  assert.equal(days[0].count, 2);
  assert.deepEqual(days[0].modes, ['午前', '午後']);
});

test('模試の誤答・未解答が先、その日の不正解・△・✕が後。○・別の日・まとめた記録・無い問題は入らない', () => {
  const day = '2026-12-10';
  const ids = mockDayWrongIds(day, {
    questions: qs,
    examResults: [{ at: at(2026, 12, 10, 9), wrongIds: ['c', 'zz', 'a'] }],
    history: [
      { questionId: 'a', correct: false, at: at(2026, 12, 10, 9) },
      { questionId: 'b', correct: true, selfKind: 'sankaku', at: at(2026, 12, 10, 20) },
      { questionId: 'd', correct: true, selfKind: 'maru', at: at(2026, 12, 10, 20) },
      { questionId: 'e', correct: false, at: at(2026, 12, 9, 20) },
      { questionId: 'e', correct: false, n: 5, at: at(2026, 12, 10, 1) },
    ],
  });
  assert.deepEqual(ids, ['c', 'a', 'b']);
  assert.equal(localDayKey(at(2026, 12, 10)), day);
  assert.equal(mockDayLabel(day), '12月10日（木）');
});
