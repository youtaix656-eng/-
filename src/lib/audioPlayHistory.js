import { mirrorToNative } from './nativeMirror.js';
import { SEIRI_BOOK_TITLE } from './seiriBook.js';
// 音声学習の「再生履歴」（2026-11-15・ユーザー指定）。下部のミニプレーヤーが使う。
// 科目・ジャンル・キーワード・回の組み合わせごとに1件だけ持ち、「どこまで聞いたか」を上書きしていく
// （同じ科目を聞くたびに行が増えないように）。新しい順、最大30件。端末内（localStorage）だけ。
// ※ 残すのは「科目などを選んで読む」「すべて読む」の通常の読み上げだけ。連結学習モード(1〜10)・
//   間違えた問題・キーワード単位の読み上げは、同じ並びを再現できないので履歴に残さない
//   （押しても飛べない履歴を作らない）。
export const AUDIO_HISTORY_KEY = 'shinkyu:audioPlayHistory';
// 2026-12-06：12件だと、日付入りのトラック名などで数日のうちに古い履歴が押し出されて「消えた」ように見えたので30件に。
export const AUDIO_HISTORY_MAX = 30;
// 下部バーの「💾 ここを保存」で本人が意図的に残したもの。自動の履歴に押し出されず、消すまで残る。
export const AUDIO_PINNED_MAX = 20;

// 誤答・△✕などの読み上げ（kind:'review'）は、絞り込みではなく「聞いていた問題の並びそのもの」
// （ids）で持つ（2026-11-15・ユーザー指定）。並びが毎回変わる復習プールでも、閉じる前と同じ問題・
// 同じ順番から再開できるように。heard＝その中で解答まで聞き終えた問題（未聴だけ再開するのに使う）。
export const REVIEW_IDS_MAX = 4000;
// 押し出さない束：黄色い丸「◯✕生理学問題集 第5版」（全1600問ほどを何日もかけて聞くので、
// ほかの束を30件聞いただけで聞いた印が消えないように。lib/seiriBook.js）。
export const PROTECTED_HISTORY_KEYS = new Set([`review|${SEIRI_BOOK_TITLE}`]);

export function historyKeyOf(e) {
  if (e?.kind === 'review') return `review|${e?.title || ''}`;
  return [e?.subject || '', e?.genre || '', e?.keyword || '', e?.round || ''].join('|');
}

export function normalizeEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const index = Number(e.index);
  const total = Number(e.total);
  if (!Number.isFinite(index) || index < 0 || !Number.isFinite(total) || total <= 0) return null;
  const str = (v) => (typeof v === 'string' ? v : '');
  const entry = {
    subject: str(e.subject), genre: str(e.genre), keyword: str(e.keyword), round: e.round ? String(e.round) : '',
    index: Math.min(Math.floor(index), Math.floor(total) - 1),
    total: Math.floor(total),
    label: str(e.label).slice(0, 40),
    text: str(e.text).slice(0, 60),
    at: Number.isFinite(Number(e.at)) ? Number(e.at) : 0,
    // 聞いていた問題そのもののid。並びが変わっても（シャッフル・問題の追加・絞り込みの違い）、
    // 番号ではなくこの問題を探して飛べるようにする。
    qid: e.qid != null && e.qid !== '' ? String(e.qid) : '',
    // 最後まで聞き終えた印。次は最初から始める（最後の1問だけ再生して終わらないように）。
    done: !!e.done,
  };
  // 問題番号（画面・声の「◯問目」と同じ数字）。テーマの案内などを挟む束では位置と1つずれるため別に持つ
  const qn = Number(e.qNo); const qt = Number(e.qTotal);
  if (Number.isFinite(qt) && qt > 0) {
    entry.qTotal = Math.floor(qt);
    if (Number.isFinite(qn) && qn > 0 && qn <= qt) entry.qNo = Math.floor(qn);
  }
  // 件数しぼり込み（10・60・300・900）と「もう一度」の位置。以前は持っていなかったため、
  // 今の件数が記録と違うと（例：記録は全123問・今は10問）聞いていた問題が束に入らず、別の位置へ着いていた。
  // 古い履歴（持っていないもの）は「分からない」として今の設定を変えない。
  if (e.kind !== 'review' && e.target !== undefined) {
    const t = Number(e.target);
    entry.target = Number.isFinite(t) && t > 0 ? Math.floor(t) : null;
    const o = Number(e.offset);
    entry.offset = Number.isFinite(o) && o > 0 ? Math.floor(o) : 0;
  }
  if (e.kind === 'review') {
    const ids = (Array.isArray(e.ids) ? e.ids : []).map(String).filter(Boolean);
    const uniq = [...new Set(ids)].slice(0, REVIEW_IDS_MAX);
    if (uniq.length === 0) return null;
    const idSet = new Set(uniq);
    const heard = [...new Set((Array.isArray(e.heard) ? e.heard : []).map(String))].filter((id) => idSet.has(id));
    entry.kind = 'review';
    entry.title = str(e.title).slice(0, 40) || '誤答・△✕';
    entry.sessionKind = str(e.sessionKind);
    entry.ids = uniq;
    entry.heard = heard;
    entry.total = uniq.length;
    entry.done = heard.length >= uniq.length;
    // 表示の位置＝押した時に再生が始まる位置（続きの問題）。表示と実際の再生位置を食い違わせない。
    entry.index = entry.done ? 0 : reviewResumePlan({ ids: uniq, heard, qid: entry.qid }).start;
  }
  entry.key = historyKeyOf(entry);
  if (e.pinned) {
    entry.pinned = true;
    // 保存したものの名前「日付_テーマ_回数」（録音学習の型のファイル名の決まり）
    if (e.pinName) entry.pinName = str(e.pinName).slice(0, 60);
    entry.pinId = String(e.pinId || entry.at || Date.now());
    entry.key = `pin|${entry.pinId}`;
  }
  return entry;
}

// 誤答・△✕の履歴から、次に流す問題idを決める（純関数）。
// 聞き終えていれば最初から全部、そうでなければ「まだ聞いていない問題だけ」を元の順番のまま。
export function reviewReplayIds(entry) {
  const ids = Array.isArray(entry?.ids) ? entry.ids : [];
  if (ids.length === 0) return [];
  const heard = new Set(Array.isArray(entry?.heard) ? entry.heard : []);
  const rest = ids.filter((id) => !heard.has(id));
  return rest.length === 0 ? [...ids] : rest;
}

// 誤答・△✕などの束を開き直す時の並びと、始める位置（純関数・2026-12-06）。
// 以前は「まだ聞いていない問題だけ」に組み直していたため、履歴が「200 / 1598」なのに
// 開くと「1問目 / 全1493問」と番号も総数も変わり、続きから再生されていないように見えた。
// 並びは元のまま全部にして、続きの位置（最後に聞いた問題の次の、まだ聞いていない問題）から始める。
// 聞き終えていれば最初から。
export function reviewResumePlan(entry) {
  const ids = Array.isArray(entry?.ids) ? entry.ids.map(String) : [];
  if (ids.length === 0) return { ids: [], start: 0 };
  const heard = new Set(Array.isArray(entry?.heard) ? entry.heard.map(String) : []);
  if (entry?.done || ids.every((id) => heard.has(id))) return { ids, start: 0 };
  // 最後に聞いていた問題（qid）が分かれば、そこを基準にする（2026-12-06）。以前は「聞いた印」だけで
  // 決めていたため、バーで200問目へ飛んでまだ答えを聞かないうちに閉じる・💾で保存すると、
  // 続きが前に聞いた所（例：31問目）へ戻っていた。まだ聞いていなければその問題から、
  // 聞き終えていればその次のまだ聞いていない問題から。
  const cur = entry?.qid ? ids.indexOf(String(entry.qid)) : -1;
  if (cur >= 0) {
    if (!heard.has(ids[cur])) return { ids, start: cur };
    let s = ids.findIndex((id, i) => i > cur && !heard.has(id));
    if (s < 0) s = ids.findIndex((id) => !heard.has(id));
    return { ids, start: Math.max(0, s) };
  }
  let last = -1;
  ids.forEach((id, i) => { if (heard.has(id)) last = i; });
  let start = ids.findIndex((id, i) => i > last && !heard.has(id));
  if (start < 0) start = ids.findIndex((id) => !heard.has(id));
  return { ids, start: Math.max(0, start) };
}

export function heardCount(e) {
  return e?.kind === 'review' && Array.isArray(e.heard) ? e.heard.length : 0;
}

// 1件を記録する（同じ組み合わせは置き換えて先頭へ）。純関数。
export function upsertHistory(list, entry) {
  const e = normalizeEntry(entry);
  const base = (Array.isArray(list) ? list : []).map(normalizeEntry).filter(Boolean);
  if (!e) return base;
  const rest = base.filter((x) => x.key !== e.key);
  // 自動の履歴（最大30件）と、本人が保存したもの（最大20件）は別々に数える
  const autos = [e, ...rest].filter((x) => !x.pinned && !PROTECTED_HISTORY_KEYS.has(x.key)).slice(0, AUDIO_HISTORY_MAX);
  const kept = [e, ...rest].filter((x) => !x.pinned && PROTECTED_HISTORY_KEYS.has(x.key));
  const pins = [e, ...rest].filter((x) => x.pinned).slice(0, AUDIO_PINNED_MAX);
  const keep = new Set([...autos, ...kept, ...pins].map((x) => x.key));
  return [e, ...rest].filter((x) => keep.has(x.key));
}

export function removeFromHistory(list, key) {
  return (Array.isArray(list) ? list : []).filter((x) => x && x.key !== key);
}

// 履歴の1行の見出し（「病理学概論」「すべての問題」など）
export function historyTitle(e) {
  if (e?.pinName) return e.pinName;
  if (e?.kind === 'review') return e.title || '誤答・△✕';
  const parts = [e?.subject, e?.genre, e?.keyword, e?.round ? `${String(e.round).replace(/^第|回$/g, '')}回` : ''].filter(Boolean);
  return parts.length ? parts.join('・') : 'すべての問題';
}

export function positionText(e) {
  if (!e || !(e.total > 0)) return '';
  if (e.done) return `全${e.qTotal || e.total}問・聞き終えた`;
  if (e.kind === 'review') return `${e.index + 1} / ${e.total}（聞いた${heardCount(e)}問）`;
  if (e.qNo && e.qTotal) return `${e.qNo}問目 / 全${e.qTotal}問`;
  return `${e.index + 1} / ${e.total}`;
}

// 飛び先を決める（純関数）。planIdsは今の並びの問題id（問題でない項目はnull）。
// ①聞き終えた履歴は最初から ②同じ問題が今の並びにあればそこ ③無ければ番号を範囲内へ寄せる。
// 戻り値 { index, moved }：movedは「記録と同じ問題へは行けず、近い番号へ寄せた」時だけtrue。
export function resolveJumpIndex(entry, planIds) {
  const ids = Array.isArray(planIds) ? planIds : [];
  if (ids.length === 0) return { index: 0, moved: false };
  if (entry?.done) return { index: 0, moved: false };
  if (entry?.qid) {
    const at = ids.findIndex((id) => id != null && String(id) === String(entry.qid));
    if (at >= 0) return { index: at, moved: false };
  }
  const raw = Number(entry?.index) || 0;
  const index = Math.max(0, Math.min(ids.length - 1, raw));
  const moved = !!entry?.qid || index !== raw || (entry?.total > 0 && entry.total !== ids.length);
  return { index, moved };
}

const pad2 = (n) => String(n).padStart(2, '0');
export function historyTimeText(at) {
  if (!at) return '';
  const d = new Date(at);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// ---- 端末への読み書き（失敗しても落とさない） ----
const listeners = new Set();
export const AUDIO_HISTORY_SAVE_FAILED = 'shinkyu-audio-history-save-failed';
// 音声学習の画面から下部バーの再生履歴を開く合図（✕で閉じたあとも、ここから履歴へ戻れるように）
export const OPEN_AUDIO_HISTORY = 'shinkyu-open-audio-history';
export function openAudioHistoryPanel() {
  try { window.dispatchEvent(new CustomEvent(OPEN_AUDIO_HISTORY)); } catch { /* noop */ }
}
// 読み直しの結果を、保存されている文字が同じあいだは使い回す（2026-12-06）。問題集の束は1件で数万字あり、
// 1問ごと・黄色い丸の数の表示のたびに全部を読み直していた。呼んだ側が書き換えても困らないよう写しを返す。
let cacheRaw = null;
let cacheList = [];
export function loadAudioHistory() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(AUDIO_HISTORY_KEY) : null;
    if (raw !== cacheRaw) {
      const arr = raw ? JSON.parse(raw) : [];
      cacheList = (Array.isArray(arr) ? arr : []).map(normalizeEntry).filter(Boolean);
      cacheRaw = raw;
    }
    return cacheList.map((e) => ({ ...e }));
  } catch { return []; }
}
function saveAudioHistory(list) {
  const raw = JSON.stringify(list);
  try {
    localStorage.setItem(AUDIO_HISTORY_KEY, raw);
    cacheRaw = raw; cacheList = list.map((e) => ({ ...e }));
  } catch {
    // 保存できなくても再生は続ける。ただし黙らない（以前は画面には残って見えるのに、開き直すと消えていた。
    // 端末の保存の空きが足りない時など）。下部バーが知らせる。
    try { window.dispatchEvent(new CustomEvent(AUDIO_HISTORY_SAVE_FAILED)); } catch { /* noop */ }
  }
  mirrorToNative(AUDIO_HISTORY_KEY, raw); // アプリ版：急に閉じても残るよう端末にも書く
  listeners.forEach((fn) => { try { fn(list); } catch { /* noop */ } });
}
export function recordAudioHistory(entry) {
  const next = upsertHistory(loadAudioHistory(), entry);
  saveAudioHistory(next);
  return next;
}
export function deleteAudioHistory(key) {
  const next = removeFromHistory(loadAudioHistory(), key);
  saveAudioHistory(next);
  return next;
}
export function clearAudioHistory() { saveAudioHistory([]); return []; }
// 自動で残った履歴だけを消す（💾で保存した所は残す）
// 黄色い丸の問題集（PROTECTED_HISTORY_KEYS）の聞いた印も残す——何日もかけて聞く本の記録が、
// 「自動の履歴をすべて消す」で一緒に消えていた（消したい時はその行の🗑から）。
export function clearAutoHistory() {
  const next = loadAudioHistory().filter((x) => x.pinned || PROTECTED_HISTORY_KEYS.has(x.key));
  saveAudioHistory(next);
  return next;
}
// いま聞いているところを「保存」するための口。音声学習の画面（AudioMode）が、
// 今の状態を履歴1件の形にして返す関数を登録する（下部バーは画面の絞り込みを知らないため）。
let currentContextProvider = null;
export function setCurrentAudioContext(fn) { currentContextProvider = typeof fn === 'function' ? fn : null; }
// 下部バーの題名用：誤答・△✕などの束を聞いている時だけ、その題（「誤答・△✕ 解剖学」など）を返す。
// 以前は再生中の下部バーに科目名しか出ず、ふつうの読み上げと見分けがつかなかった。
export function currentReviewTitle() {
  let ctx = null;
  try { ctx = currentContextProvider ? currentContextProvider() : null; } catch { ctx = null; }
  return ctx && ctx.kind === 'review' ? historyTitle(ctx) : '';
}
// いま聞いている束の履歴の鍵（再生していなければ ''）。消す時の確認文に使う。
export function currentHistoryKey() {
  let ctx = null;
  try { ctx = currentContextProvider ? currentContextProvider() : null; } catch { ctx = null; }
  return ctx ? historyKeyOf(ctx) : '';
}
// 戻り値：保存した1件（保存できない読み上げ方なら null、保存したものがいっぱいなら { error:'full' }）
export function saveCurrentAsPinned(now = Date.now()) {
  let ctx = null;
  try { ctx = currentContextProvider ? currentContextProvider() : null; } catch { ctx = null; }
  if (!ctx) return null;
  const list = loadAudioHistory();
  // 保存したものは押し出さない約束なので、いっぱいの時は保存しない（以前は黙って一番古いものを消していた）
  if (list.filter((x) => x.pinned).length >= AUDIO_PINNED_MAX) return { error: 'full' };
  const theme = historyTitle(normalizeEntry({ ...ctx, pinName: '' }) || ctx).replace(/\s+/g, '・').replace(/_/g, '・');
  const d = new Date(now);
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const entry = normalizeEntry({ ...ctx, pinned: true, pinId: uniquePinId(list, now), at: now, pinName: `${ymd}_${theme}_${nextPinNumber(list, theme)}回目` });
  if (!entry) return null;
  saveAudioHistory(upsertHistory(list, entry));
  return entry;
}
// 「◯回目」は、同じテーマで残っている保存の一番大きい番号＋1。以前は件数＋1で、途中の1件を消すと
// 次の保存が残っている保存と同じ名前（例：2回目が2つ）になっていた。
export function nextPinNumber(list, theme) {
  let max = 0;
  (Array.isArray(list) ? list : []).forEach((x) => {
    if (!x || !x.pinned || typeof x.pinName !== 'string') return;
    const parts = x.pinName.split('_');
    if (parts[1] !== theme) return;
    const m = /^(\d+)回目$/.exec(parts[parts.length - 1] || '');
    if (m) max = Math.max(max, Number(m[1]));
  });
  return max + 1;
}
// 同じミリ秒に2回押しても別の行になるように（同じ id だと前の保存を上書きしていた）
function uniquePinId(list, now) {
  const used = new Set((list || []).filter((x) => x && x.pinned).map((x) => x.pinId));
  let t = Number(now) || Date.now();
  while (used.has(String(t))) t += 1;
  return String(t);
}
// 🕘の「最近聞いたもの」の1行を、そのまま💾として残す（再生していない時でも保存できるように）
export function pinHistoryEntry(key, now = Date.now()) {
  const list = loadAudioHistory();
  const src = list.find((x) => x.key === key && !x.pinned);
  if (!src) return null;
  if (list.filter((x) => x.pinned).length >= AUDIO_PINNED_MAX) return { error: 'full' };
  const theme = historyTitle({ ...src, pinName: '' }).replace(/\s+/g, '・').replace(/_/g, '・');
  const d = new Date(now);
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const { key: _k, pinned: _p, pinName: _n, pinId: _i, ...rest } = src;
  const entry = normalizeEntry({ ...rest, pinned: true, pinId: uniquePinId(list, now), at: now, pinName: `${ymd}_${theme}_${nextPinNumber(list, theme)}回目` });
  if (!entry) return null;
  saveAudioHistory(upsertHistory(list, entry));
  return entry;
}
export function subscribeAudioHistory(fn) { listeners.add(fn); return () => listeners.delete(fn); }
