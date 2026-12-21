import fs from 'node:fs';
const plan = JSON.parse(fs.readFileSync(new URL('./weeklyPlan.json', import.meta.url), 'utf8'));
const weeks = plan.weeks.filter((w) => Number(w.week.slice(1)) >= 2); // W02以降
const fmtDate = (s) => { const [, m, d] = s.match(/-(\d\d)-(\d\d)$/); return `${Number(m)}/${Number(d)}`; };
const lines = [];
lines.push('// 音声データ（scripts/audio/weeklyPlan.json）と同じ週範囲・同じ問題idで作る「週模試」のデータ。');
lines.push('// 単一の正は scripts/audio/weeklyPlan.json。このファイルはアプリ（ブラウザ）から読めるように、');
lines.push('// その内容（W02以降・週ごとの問題id 200問）をそのまま書き出したもの。');
lines.push('// 更新する時は scripts/audio/make-weekly-mock-data.mjs を実行し直す（手で書き換えない）。');
lines.push('export const WEEKLY_MOCK_PLAN = [');
for (const w of weeks) {
  const title = `${w.week}模試（${fmtDate(w.from)}〜${fmtDate(w.to)}・${w.ranges.map((r) => r.subject).join('と')}）`;
  lines.push(`  {`);
  lines.push(`    week: ${JSON.stringify(w.week)},`);
  lines.push(`    title: ${JSON.stringify(title)},`);
  lines.push(`    subjects: ${JSON.stringify(w.ranges.map((r) => r.subject))},`);
  lines.push(`    count: ${w.count},`);
  lines.push(`    ids: ${JSON.stringify(w.ids)},`);
  lines.push(`  },`);
}
lines.push('];');
fs.writeFileSync(new URL('../../src/data/weeklyMockPlan.js', import.meta.url), lines.join('\n') + '\n');
console.log('wrote', weeks.length, 'weeks');
