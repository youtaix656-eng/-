// 答えの種類で「考える間」を変える（2026-12-04）。録音学習の資料の目安：
// 単語1つ＝3秒・説明1文＝5〜7秒（6秒）・3つ以上の列挙＝10秒・○×＝2秒。
// 数字は資料の目安で、アプリが確かめた基準ではない。純関数（画面・保存に触れない）。
export const ANSWER_GAP_SEC = { ox: 2, word: 3, sentence: 6, list: 10 };

const stripParen = (s) => s.replace(/（[^（）]*）|\([^()]*\)/g, '');

// 'ox' | 'word' | 'sentence' | 'list' | null（判断できない時は null＝今までの間）
export function answerGapKind(q) {
  if (!q) return null;
  if (q.type === 'ox') return 'ox';
  const raw = Array.isArray(q.choices) ? String(q.choices[q.answer] ?? '').trim() : '';
  if (!raw) return null;
  const a = stripParen(raw).trim();
  // 列挙：「・」「／」で3つ以上、または読点で区切った短い項目（8字以内）が3つ以上
  const bySep = a.split(/[・／/]/).map((s) => s.trim()).filter(Boolean);
  if (bySep.length >= 3) return 'list';
  const byComma = a.split(/[、，,]/).map((s) => s.trim()).filter(Boolean);
  if (byComma.length >= 3 && byComma.every((s) => s.length <= 8)) return 'list';
  if (a.length <= 12 && !/[。．]/.test(a)) return 'word';
  return 'sentence';
}

export function answerGapSec(q) {
  const k = answerGapKind(q);
  return k ? ANSWER_GAP_SEC[k] : null;
}
