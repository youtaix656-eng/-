// 音声学習の「この言葉が分からない」で残した言葉（2026-12-01）。端末内だけ（localStorage）。
// shinkyu: で始まるキーなので、バックアップのファイルには自動で入る（storage.js の extras）。
// 次から音声学習でこの言葉が出てきた時、意味（本人が書いた・アプリの一覧から見つけたもの）を添えて読む。
const KEY = 'shinkyu:audioUnknownWords';
const MAX = 300;

export function loadUnknownWords() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((w) => w && typeof w.term === 'string' && w.term.trim()) : [];
  } catch { return []; }
}
export function saveUnknownWords(list) {
  const clean = (list || []).slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(clean)); } catch { /* 保存できない端末でも画面は止めない */ }
  return clean;
}
// 同じ言葉は2つ残さない（新しく残した方を先頭へ。書いてある意味は消さない）
export function addUnknownWord(list, term, meaning = '') {
  const t = String(term || '').trim();
  if (!t) return list || [];
  const old = (list || []).find((w) => w.term === t);
  const entry = { term: t, meaning: (old && old.meaning) || String(meaning || '').trim(), at: Date.now() };
  return saveUnknownWords([entry, ...(list || []).filter((w) => w.term !== t)]);
}
export function updateUnknownWord(list, term, patch) {
  return saveUnknownWords((list || []).map((w) => (w.term === term ? { ...w, ...patch } : w)));
}
export function removeUnknownWord(list, term) {
  return saveUnknownWords((list || []).filter((w) => w.term !== term));
}
// コピーする文（「言葉：意味」）
export const unknownWordText = (w) => (w.meaning ? `${w.term}：${w.meaning}` : w.term);
