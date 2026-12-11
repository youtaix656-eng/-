// 模試の日に解いた問題のうち、間違えた・△・✕の問題を集める（2026-12-11・ユーザー指定）。
// 音声学習で聞く束と、アプリ版の「この束を音声ファイルにする」の元になる。単一の正。
//
// - 「模試の日」＝模試の結果（examResults）が1件でもある日（端末の日付）。
// - 集めるもの：
//   ①その日の模試で間違えた問題・答えなかった問題（examResults の wrongIds。模試の並び順）
//   ②その日に解いた問題（模試・学習・復習・音声学習などすべて）のうち、
//     不正解だった・△・✕を付けたもの（解答の記録＝history から）
// - wrongIds を持たない古い模試の結果でも、模試の解答は history に残っているので②で拾える
//   （答えなかった問題だけは拾えない）。
// - 時計を読まない純関数。日付は呼ぶ側の dateKey と同じ形（YYYY-MM-DD・端末の日付）。

export function localDayKey(ms) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// 模試の日の一覧（新しい順）。{ day, count（その日の模試の回数）, modes }
export function mockDays(examResults = []) {
  const map = new Map();
  for (const r of examResults || []) {
    if (!r || !r.at) continue;
    const day = localDayKey(r.at);
    const cur = map.get(day) || { day, count: 0, modes: [] };
    cur.count += 1;
    if (r.modeLabel && !cur.modes.includes(r.modeLabel)) cur.modes.push(r.modeLabel);
    map.set(day, cur);
  }
  return [...map.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
}

const isWrongEntry = (h) => h.correct === false || h.selfKind === 'sankaku' || h.selfKind === 'batsu';

// その日の間違えた・△・✕の問題id（重複なし・模試の並び→その日の解いた順）。
// 収録されていない問題（消した問題など）は除く。
export function mockDayWrongIds(day, { examResults = [], history = [], questions = [] } = {}) {
  const exists = new Set((questions || []).map((q) => String(q.id)));
  const out = [];
  const seen = new Set();
  const push = (id) => {
    const k = String(id);
    if (!exists.has(k) || seen.has(k)) return;
    seen.add(k);
    out.push(k);
  };
  const results = (examResults || []).filter((r) => r && r.at && localDayKey(r.at) === day)
    .sort((a, b) => a.at - b.at);
  for (const r of results) for (const id of r.wrongIds || []) push(id);
  const entries = (history || []).filter((h) => h && h.at && h.n == null && localDayKey(h.at) === day)
    .sort((a, b) => a.at - b.at);
  for (const h of entries) if (isWrongEntry(h)) push(h.questionId);
  return out;
}

// 画面に出す日付（12月10日（水））
export function mockDayLabel(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  if (!y || !m || !d) return String(day);
  const w = '日月火水木金土'[new Date(y, m - 1, d).getDay()];
  return `${m}月${d}日（${w}）`;
}
