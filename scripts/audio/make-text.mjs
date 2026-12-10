// 前もって作るダウンロード用の音声（scripts/audio/synth.py）の読み上げ文を作る（2026-12-10）。
// 同じ読みの言葉の区別（src/lib/homophoneNotes.js）を必ず通す。アプリの「音声ファイルにする」と同じ決まり。
//
// 使い方：node scripts/audio/make-text.mjs <出力.json> [--prefix seiri-ox-] [--subject 生理学] [--from 1] [--count 300]
// 1問の流れ：「◯問目。」→ 問題（四択は選択肢も）→ 3秒の間 → 正解と解説。
import fs from 'node:fs';
import { homophoneNotesFor, appendHomophoneNotes } from '../../src/lib/homophoneNotes.js';
import { HOMOPHONE_WORDS } from '../../src/data/homophoneNotes.js';
import { buildReadingDict, toSpeechText, termsWithReading } from '../../src/lib/speechText.js';
import { SPEECH_READINGS, HOMOPHONE_KANJI_HINTS } from '../../src/data/speechReadings.js';
import { TERM_READINGS } from '../../src/lib/yomi.js';
import { KEIKETSU_CARDS } from '../../src/data/keiketsuCards.js';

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
list = list.slice(from - 1, from - 1 + Number(opt('count', String(list.length))));

const speak = (t) => toSpeechText(String(t || ''), dict);
// 読みの辞書で かなに直した言葉（voicevox.py が1語として辞書に入れ、途中で区切って読まないようにする）
const words = new Map();
const noteWords = (t) => { for (const { reading } of termsWithReading(String(t || ''), dict, 1e9)) if (reading) words.set(reading, true); };
const items = list.map((q, i) => {
  const n = from + i;
  const notes = homophoneNotesFor(q, dict, HOMOPHONE_KANJI_HINTS);
  const ox = q.type === 'ox';
  let front = `${n}問目。${ox ? 'まるばつ問題' : '問題'}。${q.question}`;
  if (!/[。？?]$/.test(front)) front += '。';
  if (!ox && Array.isArray(q.choices)) q.choices.forEach((c, k) => { front += `${k + 1}番、${c}。`; });
  const correct = !ox && Array.isArray(q.choices) ? q.choices[q.answer] : '';
  let back = ox ? (q.answer === 0 ? '正解は、まる。正しい文です。' : '正解は、ばつ。誤りの文です。') : `正解は、${q.answer + 1}番、${correct}。`;
  if (q.explanation) back += `解説。${q.explanation}`;
  noteWords(front); noteWords(back);
  return {
    n, id: q.id, raw: q.question, ans: ox ? (q.answer === 0 ? '○' : '×') : `${q.answer + 1}`,
    // 区別の言い方は、読みを直す前の文（漢字のまま）に入れる（読みを直すと同じ読みのかなになり、見分けられない）
    q: speak(appendHomophoneNotes(front, notes, new Set(), dict)),
    a: speak(appendHomophoneNotes(back, notes, new Set(), dict)),
    homophones: [...notes.keys()],
  };
});
// アクセントを確かめた言葉だけ、synth.py がユーザー辞書に入れる（推定しない）
const accents = Object.entries(HOMOPHONE_WORDS).filter(([, v]) => Number.isInteger(v.accent)).map(([w, v]) => ({ word: w, reading: v.reading, accent: v.accent }));
fs.writeFileSync(out, JSON.stringify({ items, accents, words: [...words.keys()] }));
console.log(`${items.length}問（同じ読みの区別あり：${items.filter((x) => x.homophones.length).length}問）`);
