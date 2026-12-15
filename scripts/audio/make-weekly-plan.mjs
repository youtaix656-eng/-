// 音声200問×1週間の全範囲計画（2026-12-14・ユーザーと決めたもの）を、問題idの一覧として固定する。
// 一度だけ動かして scripts/audio/weeklyPlan.json を作る（あとから問題を足しても週の中身がずれないように、idで固定する）。
// 使い方：node scripts/audio/make-weekly-plan.mjs   （既にあるファイルは上書きしない。作り直す時だけ --force）
//        node scripts/audio/make-weekly-plan.mjs --append   （あとから足した問題だけを、最後の週のあとに新しい週として足す。今ある週は変えない）
import fs from 'node:fs';

const OUT = new URL('./weeklyPlan.json', import.meta.url);
const APPEND = process.argv.includes('--append');
const existing = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null;
if (existing && !APPEND && !process.argv.includes('--force')) {
  console.error('weeklyPlan.json は既にあります（足した問題を加える時は --append、作り直す時だけ --force）');
  process.exit(1);
}
if (APPEND && !existing) { console.error('--append には weeklyPlan.json が要ります'); process.exit(1); }
const dir = new URL('../../src/data/', import.meta.url);
const all = new Map();
for (const f of fs.readdirSync(dir).filter((x) => /Questions\.js$/.test(x)).sort()) {
  const m = await import(new URL(f, dir));
  for (const q of m.default || []) if (q && q.question && !all.has(q.id)) all.set(q.id, q);
}
const bySubject = (s) => [...all.values()].filter((q) => q.subject === s).map((q) => q.id);

// 作成済み（2026-12-14の「1214-1220_医療概論と関係法規200」）と、除外（はり師だけ受けるため）
const DONE = ['医療概論', '関係法規'];
const EXCLUDED = ['きゅう理論'];
// 並び：試験（2月末）までに聞きたい科目を前に。生理学は◯✕問題集の音声が別にあるので最後。
const ORDER = ['衛生学・公衆衛生学', '臨床医学総論', '東洋医学臨床論', '経絡経穴概論', 'はり理論',
  '臨床医学各論', '東洋医学概論', '解剖学', '病理学概論', 'リハビリテーション医学', '生理学'];
const SHORT = { '衛生学・公衆衛生学': '衛生学', '臨床医学総論': '臨床医学総論', '東洋医学臨床論': '東洋医学臨床論',
  '経絡経穴概論': '経絡経穴概論', 'はり理論': 'はり理論', '臨床医学各論': '臨床医学各論', '東洋医学概論': '東洋医学概論',
  '解剖学': '解剖学', '病理学概論': '病理学概論', 'リハビリテーション医学': 'リハビリ', '生理学': '生理学' };
// GitHubのリリース添付ファイル名（ダウンロードされる実際のmp3名）は英数字と「@ - _ +」しか使えず、
// 漢字・ひらがなは強制的に「.」に変換されてしまう（2026-12-16・ユーザーと確認済み）。
// そのため実ファイル名の科目部分だけローマ字にする（Releaseのタイトル・タグ・notes.mdは従来どおり漢字のまま）。
const ROMAJI = { '医療概論': 'iryo-gairon', '衛生学・公衆衛生学': 'eisei-koshu', '関係法規': 'kankei-hoki',
  '解剖学': 'kaibogaku', '生理学': 'seirigaku', '病理学概論': 'byori-gairon', '臨床医学総論': 'rinsho-soron',
  '臨床医学各論': 'rinsho-kakuron', 'リハビリテーション医学': 'rehabili', '東洋医学概論': 'toyo-gairon',
  '経絡経穴概論': 'keiraku-keiketsu', '東洋医学臨床論': 'toyo-rinsho', 'はり理論': 'hari-riron', 'きゅう理論': 'kyu-riron' };
const PER_WEEK = 200;

// 全科目そろっているかを先に確かめる（漏れ・知らない科目があれば止める）
const subjects = new Set([...all.values()].map((q) => q.subject));
for (const s of subjects) if (!ORDER.includes(s) && !DONE.includes(s) && !EXCLUDED.includes(s)) throw new Error(`計画に無い科目：${s}`);

const planned = new Set(APPEND ? existing.weeks.flatMap((w) => w.ids) : []);
const stream = [];
for (const s of ORDER) bySubject(s).forEach((id, i) => { if (!planned.has(id)) stream.push({ id, subject: s, no: i + 1 }); });
if (APPEND && !stream.length) { console.log('計画に無い問題はありません（足す週なし）'); process.exit(0); }
const offset = APPEND ? existing.weeks.length : 0;

const pad = (n) => String(n).padStart(2, '0');
const md = (d) => `${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const weeks = APPEND ? existing.weeks.slice() : [];
for (let k = 0; k * PER_WEEK < stream.length; k++) {
  const w = offset + k;
  const part = stream.slice(k * PER_WEEK, (k + 1) * PER_WEEK);
  const start = new Date(2026, 11, 21 + w * 7); // 12/21（月）から
  const end = new Date(2026, 11, 27 + w * 7);
  const ranges = [];
  for (const it of part) {
    const last = ranges[ranges.length - 1];
    if (last && last.subject === it.subject) last.to = it.no;
    else ranges.push({ subject: it.subject, from: it.no, to: it.no, total: bySubject(it.subject).length });
  }
  const label = ranges.map((r) => SHORT[r.subject]).join('と');
  const romajiLabel = ranges.map((r) => ROMAJI[r.subject] || r.subject).join('+');
  const week = `W${pad(w + 1)}`;
  weeks.push({
    week,
    from: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    to: `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`,
    name: `${week}_${md(start)}-${md(end)}_${label}${part.length}`,
    fileStem: `${week}_${md(start)}-${md(end)}_${romajiLabel}`,
    count: part.length,
    ranges,
    ids: part.map((x) => x.id),
  });
}
const plan = {
  note: '音声200問×1週間の全範囲計画（2026-12-14決定）。週の中身は問題idで固定。科目の中の何問目はアプリの収録順。',
  done: DONE, excluded: EXCLUDED, order: ORDER, perWeek: PER_WEEK,
  total: weeks.reduce((n, w) => n + w.count, 0), weeks,
};
fs.writeFileSync(OUT, JSON.stringify(plan, null, 1) + '\n');
console.log(`${weeks.length}週・${plan.total}問${APPEND ? `（${stream.length}問を新しい週として足した）` : ''}`);
for (const w of weeks.slice(offset)) console.log(w.name, w.count, w.ranges.map((r) => `${r.subject}${r.from}-${r.to}/${r.total}`).join(' + '));
