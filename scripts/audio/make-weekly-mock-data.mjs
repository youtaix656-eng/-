import fs from 'node:fs';
const plan = JSON.parse(fs.readFileSync(new URL('./weeklyPlan.json', import.meta.url), 'utf8'));
const weeks = plan.weeks.filter((w) => Number(w.week.slice(1)) >= 2); // W02以降
const WD = ['日', '月', '火', '水', '木', '金', '土'];
// 2026-12-22（ユーザー依頼）："W0X 1221月〜1225金" のような、月日＋曜日のラベルを追加する。
const dateLabel = (s) => {
  const [, m, d] = s.match(/-(\d\d)-(\d\d)$/);
  const dt = new Date(`${s}T00:00:00+09:00`);
  return `${m}${d}${WD[dt.getDay()]}`;
};
const lines = [];
lines.push('// 音声データ（scripts/audio/weeklyPlan.json）と同じ週範囲・同じ問題idで作る「週模試」のデータ。');
lines.push('// 単一の正は scripts/audio/weeklyPlan.json。このファイルはアプリ（ブラウザ）から読めるように、');
lines.push('// その内容（W02以降・週ごとの問題id 200問）をそのまま書き出したもの。');
lines.push('// 更新する時は scripts/audio/make-weekly-mock-data.mjs を実行し直す（手で書き換えない）。');
lines.push('export const WEEKLY_MOCK_PLAN = [');
for (const w of weeks) {
  const range = `${dateLabel(w.from)}〜${dateLabel(w.to)}`;
  const title = `${w.week}模試　${range}（${w.ranges.map((r) => r.subject).join('と')}）`;
  lines.push(`  {`);
  lines.push(`    week: ${JSON.stringify(w.week)},`);
  lines.push(`    title: ${JSON.stringify(title)},`);
  lines.push(`    dateLabel: ${JSON.stringify(range)},`);
  lines.push(`    subjects: ${JSON.stringify(w.ranges.map((r) => r.subject))},`);
  lines.push(`    count: ${w.count},`);
  lines.push(`    ids: ${JSON.stringify(w.ids)},`);
  lines.push(`  },`);
}
lines.push('];');
fs.writeFileSync(new URL('../../src/data/weeklyMockPlan.js', import.meta.url), lines.join('\n') + '\n');
console.log('wrote', weeks.length, 'weeks');
