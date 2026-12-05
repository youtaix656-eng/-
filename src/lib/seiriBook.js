// 音声学習×連結学習の一番上の黄色い丸「◯✕生理学問題集 第5版」（2026-12-05・ユーザー指定）。
// 『○×問題でマスター 生理学 第5版』の範囲から作った生理学の○×（id が seiri-ox- で始まるもの）を、
// 一問一答・音声学習×連結学習とは別の入口としてまとめて聞けるようにする。
// 問題データは複製しない（同じ問題を2つ持つと、解答の記録・SRSが二重になり食い違う）。
// id から毎回導くので、読み取れなかったページの問題をあとで足せば、ここにも自動で入る。
// 進捗はいつもどおり音声学習×連結学習の記録（解答の記録・再生履歴）として残る。

export const SEIRI_BOOK_ID_PREFIX = 'seiri-ox-';
export const SEIRI_BOOK_TITLE = '◯✕生理学問題集 第5版';
export const SEIRI_BOOK_ADDED = '2026年12月6日に追加。';
export const SEIRI_BOOK_SESSION_KIND = 'seiriBook';

const numOf = (id) => Number(String(id).slice(SEIRI_BOOK_ID_PREFIX.length)) || 0;

export function isSeiriBookId(id) {
  return typeof id === 'string' && id.startsWith(SEIRI_BOOK_ID_PREFIX);
}

// 収録の番号順（seiri-ox-001 → 002 …）。番号の付け方が変わっても落ちないよう文字列でも比べる。
export function seiriBookQuestions(questions) {
  return (questions || [])
    .filter((q) => q && isSeiriBookId(q.id))
    .sort((a, b) => numOf(a.id) - numOf(b.id) || String(a.id).localeCompare(String(b.id)));
}

// 前回の続き（再生履歴の束）に、あとから足された問題を後ろへ足す。
// 消えた問題（収録から外れたもの）は並びから落とす。純関数。
export function mergeBookEntry(entry, currentIds) {
  const cur = new Set(currentIds);
  const kept = (entry?.ids || []).filter((id) => cur.has(id));
  const keptSet = new Set(kept);
  const added = currentIds.filter((id) => !keptSet.has(id));
  const ids = [...kept, ...added];
  const heard = (entry?.heard || []).filter((id) => cur.has(id));
  // 聞き終えていた束に新しい問題が足されたら、新しい問題だけ流せるよう「聞き終えた」を外す
  const done = !!entry?.done && added.length === 0;
  return { ...entry, ids, heard, done, total: ids.length };
}
