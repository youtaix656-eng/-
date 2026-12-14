// 前もって作るダウンロード用の音声（scripts/audio/synth.py）の読み上げ文を作る（2026-12-10）。
// 同じ読みの言葉の区別（src/lib/homophoneNotes.js）を必ず通す。アプリの「音声ファイルにする」と同じ決まり。
//
// 使い方：node scripts/audio/make-text.mjs <出力.json> [--prefix seiri-ox-] [--subject 生理学] [--from 1] [--count 300]
// 1問の流れ：「◯問目。」→（問題の種類＊）→ 問題（四択は選択肢も）→ 3秒の間 → 正解と解説。
// ＊アプリ内の「🏷️ 問題の種類を先に言う」と同じ questionKindText()（2026-12-15・常に付ける。設定なし）。
import fs from 'node:fs';
import { homophoneNotesFor, appendHomophoneNotes } from '../../src/lib/homophoneNotes.js';
import { HOMOPHONE_WORDS } from '../../src/data/homophoneNotes.js';
import { buildReadingDict, toSpeechText, termsWithReading, questionKindText } from '../../src/lib/speechText.js';
import { SPEECH_READINGS, HOMOPHONE_KANJI_HINTS } from '../../src/data/speechReadings.js';
import { TERM_READINGS } from '../../src/lib/yomi.js';
import { KEIKETSU_CARDS } from '../../src/data/keiketsuCards.js';
import { figureDescription } from '../../src/lib/speechText.js';
import { prepareForVoice } from './voiceText.mjs';
import { fixKunReadings } from './kunFix.mjs';

const args = process.argv.slice(2);
const out = args[0];
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
if (!out) { console.error('出力先の .json を指定してください'); process.exit(1); }

const dict = buildReadingDict({ cards: KEIKETSU_CARDS, termReadings: TERM_READINGS, common: SPEECH_READINGS });
const dir = new URL('../../src/data/', import.meta.url);
const all = new Map();
for (const f of fs.readdirSync(dir).filter((x) => /Questions\.js$/.test(x))) {
  const m = await import(new URL(f, dir));
  for (const q of m.default || []) if (q && q.question && !all.has(q.id)) all.set(q.id, q);
}
const prefix = opt('prefix', '');
const subject = opt('subject', '');
const num = (id) => Number(String(id).replace(/^\D*-?/, '').replace(/\D.*$/, '')) || 0;
let list = [...all.values()].filter((q) => (!prefix || q.id.startsWith(prefix)) && (!subject || q.subject === subject));
if (prefix) list.sort((a, b) => num(a.id.slice(prefix.length)) - num(b.id.slice(prefix.length)));
const from = Number(opt('from', '1'));
// --random 60：対象の中から重ならないように60問をランダムに選ぶ（--seed で同じ選び方を再現できる）。
// 選んだ問題は1問目から番号を振り直し、_index.txt に元の問題idを残す。
// --ids "a,b,c"：問題idを直接並べる（アプリの「模試の日の誤答・△✕」でコピーしたもの）。
// 入れた時は prefix・科目・何問目から・ランダムは使わず、並べた順に1問目から番号を振る。見つからないidは飛ばして知らせる。
// --week W03：音声200問×1週間の全範囲計画（scripts/audio/weeklyPlan.json）のその週の問題idを使う（--ids と同じ扱い）。
const weekArg = String(opt('week', '') || '').trim().toUpperCase().replace(/^W?(\d+)$/, (_, n) => `W${String(n).padStart(2, '0')}`);
let weekIds = [];
if (weekArg) {
  const plan = JSON.parse(fs.readFileSync(new URL('./weeklyPlan.json', import.meta.url), 'utf8'));
  const wk = plan.weeks.find((w) => w.week === weekArg);
  if (!wk) { console.error(`週 ${weekArg} は計画にありません（W01〜W${String(plan.weeks.length).padStart(2, '0')}）`); process.exit(1); }
  weekIds = wk.ids;
  console.log(`${wk.name}：${wk.ranges.map((r) => `${r.subject} ${r.from}〜${r.to}問目`).join('＋')}（${wk.count}問）`);
}
const idList = weekIds.length ? weekIds : String(opt('ids', '') || '').split(/[\s,、]+/).filter(Boolean);
const randomN = idList.length ? 0 : Number(opt('random', '0'));
const seed = Number(opt('seed', String(Date.now() % 1e9)));
if (idList.length) {
  const seen = new Set();
  const missing = [];
  list = [];
  for (const id of idList) {
    if (seen.has(id)) continue;
    seen.add(id);
    const q = all.get(id);
    if (q) list.push(q); else missing.push(id);
  }
  if (missing.length) console.log(`見つからない問題id（飛ばしました）：${missing.join(', ')}`);
  if (missing.length && weekArg) { console.error('週の計画の問題が見つかりません。問題を作り直さずに止めます'); process.exit(1); }
  if (!list.length) { console.error('ids に入っている問題が1つも見つかりませんでした'); process.exit(1); }
} else if (randomN > 0) {
  let x = seed >>> 0 || 1;
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  list = a.slice(0, randomN);
} else {
  list = list.slice(from - 1, from - 1 + Number(opt('count', String(list.length))));
}
const startNo = randomN > 0 || idList.length ? 1 : from;

// 英字・＞＜を耳で分かる形にしてから読みの辞書を通す（voiceText.mjs）
const speak = (t) => fixKunReadings(toSpeechText(prepareForVoice(String(t || '')), dict), (r) => words.set(r, true)).replace(/。{2,}/g, '。').replace(/、。/g, '。');
// 読みの辞書で かなに直した言葉（voicevox.py が1語として辞書に入れ、途中で区切って読まないようにする）
const words = new Map();
const noteWords = (t) => { for (const { reading } of termsWithReading(String(t || ''), dict, 1e9)) if (reading) words.set(reading, true); };
const items = list.map((q, i) => {
  const n = startNo + i;
  const notes = homophoneNotesFor(q, dict, HOMOPHONE_KANJI_HINTS);
  const ox = q.type === 'ox';
  // 問題の種類を先に言う（アプリ内の「🏷️ 問題の種類を先に言う」と同じ判定。ここには設定が無いので常に付ける）。
  // ox問題は questionKindText が必ず「正しいか誤りかを答える問題です。」を返すので、その時は「まるばつ問題」を重ねない。
  const kindText = questionKindText(q);
  let body = `${kindText}${ox && !kindText ? 'まるばつ問題' : '問題'}。${q.question}`;
  if (!/[。？?]$/.test(body)) body += '。';
  // 図のある問題は、図に書いてあることを言葉で添える（図に無いことは足さない＝アプリの図の説明と同じ）
  const fig = figureDescription(q);
  if (fig) { const f = fig.replace(/^図の説明。/, ''); body += `図の説明。${f}${/。$/.test(f) ? '' : '。'}`; }
  if (!ox && Array.isArray(q.choices)) q.choices.forEach((c, k) => { body += `${k + 1}番、${c}。`; });
  const front = `${n}問目。${body}`;
  const correct = !ox && Array.isArray(q.choices) ? q.choices[q.answer] : '';
  let back = ox ? (q.answer === 0 ? '正解は、まる。正しい文です。' : '正解は、ばつ。誤りの文です。') : `正解は、${q.answer + 1}番、${correct}。`;
  if (q.explanation) back += `解説。${q.explanation}`;
  noteWords(front); noteWords(back);
  return {
    n, id: q.id, raw: q.question, ans: ox ? (q.answer === 0 ? '○' : '×') : `${q.answer + 1}`,
    // 区別の言い方は、読みを直す前の文（漢字のまま）に入れる（読みを直すと同じ読みのかなになり、見分けられない）
    q: speak(appendHomophoneNotes(front, notes, new Set(), dict)),
    a: speak(appendHomophoneNotes(back, notes, new Set(), dict)),
    // 2回続けて読む時の2回目は、問題番号を言わない（アプリの「2回続けて次へ」と同じ）
    q2: speak(appendHomophoneNotes(body, notes, new Set(), dict)),
    homophones: [...notes.keys()],
  };
});
// アクセントを確かめた言葉だけ、synth.py がユーザー辞書に入れる（推定しない）
const accents = Object.entries(HOMOPHONE_WORDS).filter(([, v]) => Number.isInteger(v.accent)).map(([w, v]) => ({ word: w, reading: v.reading, accent: v.accent }));
fs.writeFileSync(out, JSON.stringify({ items, accents, words: [...words.keys()], seed: randomN > 0 ? seed : null }));
if (randomN > 0) console.log(`ランダムに${items.length}問を選びました（seed ${seed}）`);
console.log(`${items.length}問（同じ読みの区別あり：${items.filter((x) => x.homophones.length).length}問）`);
