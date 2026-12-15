// 音声200問×1週間の全範囲計画（scripts/audio/weeklyPlan.json）に誤りが無いかを機械チェックする。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const plan = JSON.parse(fs.readFileSync(new URL('../scripts/audio/weeklyPlan.json', import.meta.url), 'utf8'));
const dir = new URL('../src/data/', import.meta.url);
const all = new Map();
for (const f of fs.readdirSync(dir).filter((x) => /Questions\.js$/.test(x)).sort()) {
  const m = await import(new URL(f, dir));
  for (const q of m.default || []) if (q && q.question && !all.has(q.id)) all.set(q.id, q);
}

test('週の問題はすべて実在し、重複が無く、1週200問以内・件数と範囲が一致する', () => {
  const seen = new Set();
  plan.weeks.forEach((w, i) => {
    assert.equal(w.week, `W${String(i + 1).padStart(2, '0')}`);
    assert.equal(w.ids.length, w.count, w.week);
    assert.ok(w.count > 0 && w.count <= plan.perWeek, w.week);
    assert.ok(w.name.startsWith(`${w.week}_`) && w.name.endsWith(String(w.count)), w.name);
    assert.equal(w.ranges.reduce((n, r) => n + r.to - r.from + 1, 0), w.count, w.week);
    for (const id of w.ids) {
      assert.ok(all.has(id), `${w.week} の問題 ${id} が見つかりません`);
      assert.ok(!seen.has(id), `${id} が2回入っています`);
      seen.add(id);
      assert.ok(!plan.done.includes(all.get(id).subject) && !plan.excluded.includes(all.get(id).subject), id);
    }
  });
  assert.equal(seen.size, plan.total);
});

test('fileStem（音声ファイル名の頭）はGitHubのリリース添付ファイル名の制約（英数字と @ - _ + のみ）に収まる', () => {
  // GitHubはこれ以外の文字（漢字など）を「.」に変換してしまうため、2026-12-16にfileStemを分けた（CLAUDE.md参照）。
  for (const w of plan.weeks) {
    assert.ok(/^[\w@+-]+$/.test(w.fileStem), `${w.week}: ${w.fileStem}`);
    assert.ok(w.fileStem.startsWith(`${w.week}_`), w.fileStem);
  }
});

test('作成済み・除外以外の全問題が、どこかの週に入っている（足したら --append で週を足す）', () => {
  const inPlan = new Set(plan.weeks.flatMap((w) => w.ids));
  const missing = [...all.values()].filter((q) => !plan.done.includes(q.subject) && !plan.excluded.includes(q.subject) && !inPlan.has(q.id));
  assert.equal(missing.length, 0, `計画に無い問題 ${missing.length}問（node scripts/audio/make-weekly-plan.mjs --append）：${missing.slice(0, 5).map((q) => q.id).join(', ')}`);
});
