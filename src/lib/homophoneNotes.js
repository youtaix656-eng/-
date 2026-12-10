// 1問の中に同じ読みの言葉が2つ以上ある時だけ、読んだあとに区別の言い方を添える（2026-12-10・ユーザー指定）。
// 音声ファイルを作る時（AudioMode.jsx の makeTrackRequest）と、前もって作る音声（scripts/audio/）の両方がここを使う。
// 言い回しは data/homophoneNotes.js の HOMOPHONE_WORDS だけに持つ。React に依存しない純関数。
import { HOMOPHONE_WORDS } from '../data/homophoneNotes.js';

const toHira = (s) => String(s || '').replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[^ぁ-ゖー]/g, '');
const HAS_KANJI = /[一-龥々]/;
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// dict：[言葉, 読み] の配列（speechText.js の buildReadingDict の結果など、確かめた読みだけ）。
// HOMOPHONE_WORDS の読みを優先する。漢字を含む2文字以上の言葉だけを使う（1文字は文章のどこにでも当たるため）。
const cache = new WeakMap();
function finder(dict) {
  const key = dict || HOMOPHONE_WORDS;
  if (cache.has(key)) return cache.get(key);
  const map = new Map();
  for (const [t, r] of dict || []) {
    if (typeof t !== 'string' || t.length < 2 || !HAS_KANJI.test(t)) continue;
    const h = toHira(r);
    if (h) map.set(t, h);
  }
  for (const [t, v] of Object.entries(HOMOPHONE_WORDS)) map.set(t, toHira(v.reading));
  const words = [...map.keys()].sort((a, b) => b.length - a.length);
  const f = { map, re: words.length ? new RegExp(words.map(escRe).join('|'), 'g') : null };
  cache.set(key, f);
  return f;
}

// その問題で区別が要る言葉 → 区別の言い方。無ければ空の Map。
// 問題文と選択肢（○×は問題文だけ）を見る。長い言葉から先に当てる（「薄白苔」の中の「白苔」に当てない）。
export function homophoneNotesFor(q, dict = null, hints = {}) {
  const out = new Map();
  if (!q) return out;
  const { map, re } = finder(dict);
  if (!re) return out;
  const texts = [q.question || '', ...(q.type !== 'ox' && Array.isArray(q.choices) ? q.choices : [])];
  const byReading = new Map();
  for (const t of texts) {
    for (const m of String(t).matchAll(re)) {
      const r = map.get(m[0]);
      if (!byReading.has(r)) byReading.set(r, new Set());
      byReading.get(r).add(m[0]);
    }
  }
  for (const set of byReading.values()) {
    if (set.size < 2) continue;
    for (const w of set) {
      const note = HOMOPHONE_WORDS[w]?.note || hints[w] || '';
      if (note) out.set(w, note);
    }
  }
  return out;
}

// その言葉を読んだすぐあとに区別の言い方を足す（長い文の終わりにまとめると、どの言葉の説明か分からなくなる）。
// said は同じ段（問題・正解）の中ですでに言った言葉（同じ言葉は1回だけ）。
// dict は homophoneNotesFor と同じもの（長い言葉の一部に当てないため、同じ当て方で探す）。
export function appendHomophoneNotes(text, notes, said = new Set(), dict = null) {
  if (!text || !notes || notes.size === 0) return text || '';
  const { re } = finder(dict);
  if (!re) return String(text);
  const str = String(text);
  re.lastIndex = 0;
  return str.replace(re, (w, offset) => {
    if (!notes.has(w) || said.has(w)) return w;
    said.add(w);
    // 後ろが句読点・かっこなら読点を重ねない
    const next = str[offset + w.length] || '';
    const tail = /[、。，．,.！？!?）)」』]/.test(next) || next === '' ? '' : '、';
    return `${w}、${notes.get(w)}${tail}`;
  });
}
