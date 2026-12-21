// 週模試（模擬試験画面・音声学習と同じW02〜W23・同じ200問で出題するモード）のデータを機械チェックする。
// src/data/weeklyMockPlan.js は scripts/audio/weeklyPlan.json から生成する派生データ
// （scripts/audio/make-weekly-mock-data.mjs）。手で書き換えていないか・2つがズレていないかを確認する。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { WEEKLY_MOCK_PLAN } from '../src/data/weeklyMockPlan.js';

const plan = JSON.parse(fs.readFileSync(new URL('../scripts/audio/weeklyPlan.json', import.meta.url), 'utf8'));
const dir = new URL('../src/data/', import.meta.url);
const all = new Map();
for (const f of fs.readdirSync(dir).filter((x) => /Questions\.js$/.test(x)).sort()) {
  const m = await import(new URL(f, dir));
  for (const q of m.default || []) if (q && q.question && !all.has(q.id)) all.set(q.id, q);
}

test('週模試はW02〜W23（W01を含まない）で、週ごとの問題idがweeklyPlan.jsonと完全に一致する', () => {
  const expected = plan.weeks.filter((w) => Number(w.week.slice(1)) >= 2);
  assert.equal(WEEKLY_MOCK_PLAN.length, expected.length);
  assert.ok(!WEEKLY_MOCK_PLAN.some((w) => w.week === 'W01'));
  expected.forEach((w, i) => {
    const got = WEEKLY_MOCK_PLAN[i];
    assert.equal(got.week, w.week);
    assert.equal(got.count, w.count);
    assert.deepEqual(got.ids, w.ids);
    assert.deepEqual(got.subjects, w.ranges.map((r) => r.subject));
    assert.ok(got.title.startsWith(`${w.week}模試`), got.title);
  });
});

test('dateLabel（例：1228月〜0103日）がfrom/toの実際の曜日と一致し、titleに含まれる', () => {
  const WD = ['日', '月', '火', '水', '木', '金', '土'];
  const expected = plan.weeks.filter((w) => Number(w.week.slice(1)) >= 2);
  expected.forEach((w, i) => {
    const got = WEEKLY_MOCK_PLAN[i];
    const from = new Date(`${w.from}T00:00:00+09:00`);
    const to = new Date(`${w.to}T00:00:00+09:00`);
    const label = `${w.from.slice(5).replace('-', '')}${WD[from.getDay()]}〜${w.to.slice(5).replace('-', '')}${WD[to.getDay()]}`;
    assert.equal(got.dateLabel, label, w.week);
    assert.ok(got.title.includes(got.dateLabel), got.title);
  });
});

test('週模試の問題idはすべて実在し、重複が無い', () => {
  for (const w of WEEKLY_MOCK_PLAN) {
    const seen = new Set();
    for (const id of w.ids) {
      assert.ok(all.has(id), `${w.week} の問題 ${id} が見つかりません`);
      assert.ok(!seen.has(id), `${w.week} の ${id} が2回入っています`);
      seen.add(id);
    }
  }
});
