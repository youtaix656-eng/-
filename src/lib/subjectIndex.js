// 科目別 索引・辞書（ホームの「科目別 索引・辞書の棚」から開く）の単一の正。
//
// 索引専用の手書きデータは持たない。毎回、次の元データから導く（SUBJECT_INDEX_SOURCES）：
//   ① その科目の問題のキーワード（q.tags＋自分で付けたタグ）
//   ② 用語集（glossaryTerms.js。カテゴリが科目に対応するもの＋その科目のキーワードと同じ言葉）
//   ③ 経絡経穴概論の教科書索引（keizetsuIndex.js）・経穴カード（keiketsuCards.js）
// → 新しい科目データ（問題）を追加すれば、そのキーワードは自動でその科目の索引に入る。
//   問題以外の新しい資料（用語の一覧など）を足した時は、SUBJECT_INDEX_SOURCES に1件足す。
//
// 並びは あ〜ん → A〜Z → 読み未登録（buildKanaIndex の strict）。
// 漢字の読みは推定しない：読みは各データが持つ読み・読みの辞書からだけ取り、
// 無ければ「読み未登録」の行に落として入れ忘れが見えるようにする。
// かなだけの言葉は、ひらがなに直すだけ（推定ではない）。

import { SUBJECT_TAG_NAMES, subjectTagFor } from '../data/examScope.js';
import { TERM_READINGS, buildKanaIndex } from './yomi.js';

// 用語集のカテゴリ → 科目（ここに無いカテゴリは、その科目のキーワードと同じ言葉の時だけ入る）
export const GLOSSARY_CATEGORY_SUBJECT = {
  keiraku: '経絡経穴概論',
  zangfu: '東洋医学概論',
  toyo: '東洋医学概論',
};

// 元データの一覧（表示用・テスト用）。新しい資料を足したらここと buildSubjectIndex に足す。
export const SUBJECT_INDEX_SOURCES = [
  { id: 'questions', label: '問題のキーワード', subjects: 'all' },
  { id: 'glossary', label: '用語集', subjects: 'category' },
  { id: 'keizetsu', label: '教科書の索引（経絡経穴概論）', subjects: ['経絡経穴概論'] },
  { id: 'cards', label: '経穴カード', subjects: ['経絡経穴概論'] },
  { id: 'indexReadings', label: '索引の読み（data/indexReadings.js、読みだけ）', subjects: 'all' },
];

const KANA_ONLY = /^[ぁ-ゖァ-ヺー・\s]+$/;
function toHira(s) {
  return String(s).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[・\s]/g, '');
}

function questionInSubject(q, subject) {
  return subjectTagFor(q.subject) === subject;
}

// subject: SUBJECT_TAG_NAMES の1つ。
// src: { questions, links, glossary, keizetsu, cards, readings }（無いものは省略してよい）
// 戻り値: { entries: [{ term, reading, questionIds, glossary, pages, card }], readings }
export function buildSubjectIndex(subject, src = {}) {
  const { questions = [], links = {}, glossary = [], keizetsu = [], cards = [], readings: extraReadings = {} } = src;
  const map = new Map();
  const readings = {};
  const get = (term) => {
    const t = String(term || '').trim();
    if (!t || SUBJECT_TAG_NAMES.includes(t) || t.startsWith('※')) return null;
    if (!map.has(t)) map.set(t, { term: t, reading: '', questionIds: [], glossary: null, pages: null, card: null });
    return map.get(t);
  };
  const setReading = (term, r) => {
    if (r && !readings[term] && /^[ぁ-ゖー]+$/.test(r)) readings[term] = r;
  };

  // ① 問題のキーワード
  for (const q of questions) {
    if (!questionInSubject(q, subject)) continue;
    const own = q.tags || [];
    const kw = (links && links[q.id] && links[q.id].keywords) || [];
    for (const t of new Set([...own, ...kw])) {
      const e = get(t);
      if (e) e.questionIds.push(q.id);
    }
  }

  // ② 用語集（科目に対応するカテゴリ、またはこの科目のキーワードと同じ言葉）
  for (const g of glossary) {
    const inCat = GLOSSARY_CATEGORY_SUBJECT[g.category] === subject;
    if (!inCat && !map.has(g.title)) continue;
    const e = get(g.title);
    if (!e) continue;
    e.glossary = g;
    setReading(g.title, g.reading);
  }

  // ③ 経絡経穴概論だけ：教科書の索引・経穴カード
  if (subject === '経絡経穴概論') {
    for (const k of keizetsu) {
      const e = get(k.term);
      if (!e) continue;
      e.pages = [...new Set([...(e.pages || []), ...(k.pages || [])])].sort((a, b) => a - b);
      setReading(k.term, k.reading);
    }
    for (const c of cards) {
      const e = get(c.name);
      if (!e) continue;
      e.card = c;
      setReading(c.name, c.yomi);
    }
  }

  // 読み：データの読み → 読みの辞書 → かなだけの言葉はひらがなに直す（推定はしない）
  for (const e of map.values()) {
    if (!readings[e.term]) setReading(e.term, extraReadings[e.term] || TERM_READINGS[e.term]);
    if (!readings[e.term] && KANA_ONLY.test(e.term)) setReading(e.term, toHira(e.term));
    e.reading = readings[e.term] || '';
  }
  // 並べるためだけの鍵：かなで始まる言葉（アルマ・アタ宣言など）は、先頭のかなで行を決め、
  // かなの部分をひらがなに直して並べる。漢字の部分の読みは推し量らない（画面に読みとして出さない）。
  const sortKeys = { ...readings };
  for (const e of map.values()) {
    if (!sortKeys[e.term] && /^[ぁ-ゖァ-ヶ]/.test(e.term)) sortKeys[e.term] = toHira(e.term);
  }
  return { entries: [...map.values()], readings: sortKeys };
}

// 索引の並び（あ〜ん → A〜Z → 読み未登録）。entries は buildSubjectIndex の戻り値。
export function subjectIndexSections(entries, readings) {
  return buildKanaIndex(entries.map((e) => e.term), readings, { strict: true }).map((s) =>
    s.label === '漢字・その他' ? { ...s, label: '読み未登録' } : s
  );
}

// 検索（言葉・読みの部分一致。読みはひらがなに直して比べる）
export function filterSubjectIndex(entries, query) {
  const q = String(query || '').trim();
  if (!q) return entries;
  const qh = toHira(q);
  return entries.filter((e) => e.term.includes(q) || (e.reading && e.reading.includes(qh)));
}
