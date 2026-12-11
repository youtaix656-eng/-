// 録音学習の型（2026-11-27、ユーザー提供の「録音学習 総まとめ」より）。
// React に依存しない純関数と、端末内の小さな記録（localStorage）だけを持つ。
// 画面は AudioMode.jsx（読み上げの組み立て）と RecStudyCard.jsx（今日の再生リスト）が使う。
//
// ・箱方式の復習日程（当日→翌日→3日後→1週間後→2週間後→1か月後の6回）
//   ○＝次の段へ／△＝同じ間隔でもう一度／✕＝翌日に戻す。段ごとに速さと無音の長さを変える。
//   既存の SRS（srs.js）とは別の、音声だけの日程（SRSの間隔は変えない）。
// ・苦手トラック：△✕で入り、3回続けて○で外す（要注意＝5回連続とは別の基準）。
// ・今日の再生リスト：新しい／復習／苦手の3枠（各10問＝1トラック）。新しい問題は1日3回聞いたかを数える。
// 数字（速さ・秒数・日数・3回・2割）はすべて元の資料の目安で、アプリが確かめた基準ではない。

export const DAY_MS = 24 * 60 * 60 * 1000;

// 段（0〜5）。rate＝読む速さ、gap＝問題のあとの無音（秒）。6＝6回聞き終えた（卒業）。
export const BOX_STAGES = [
  { label: '当日', rate: 1.0, gap: 5 },
  { label: '翌日', rate: 1.0, gap: 4 },
  { label: '3日後', rate: 1.25, gap: 3 },
  { label: '1週間後', rate: 1.25, gap: 3 },
  { label: '2週間後', rate: 1.5, gap: 2 },
  { label: '1か月後', rate: 1.5, gap: 2 },
];
export const BOX_DONE = BOX_STAGES.length;
// 段 s から s+1 へ進む時の日数（当日→翌日1日、翌日→3日後2日、→1週間後4日、→2週間後7日、→1か月後16日）
const DAYS_TO_NEXT = [1, 2, 4, 7, 16];

export const WEAK_EXIT = 3; // 苦手トラックは3回続けて○で外す
export const TRACK_SIZE = 10; // 1トラック＝10問前後
export const NEW_LISTENS_PER_DAY = 3; // 新しい内容は1日3回

const KEY_BOX = 'shinkyu:audioBox';
const KEY_WEAK = 'shinkyu:audioWeak';
const KEY_DAY = 'shinkyu:audioDay';

function readLs(key, fallback) {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : fallback;
  } catch (e) {
    return fallback;
  }
}
function writeLs(key, value) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 書けない端末では記録しないだけ */ }
}

export const loadBox = () => readLs(KEY_BOX, {});
export const saveBox = (box) => writeLs(KEY_BOX, box);
export const loadWeak = () => readLs(KEY_WEAK, {});
export const saveWeak = (weak) => writeLs(KEY_WEAK, weak);
export const loadDay = () => readLs(KEY_DAY, null);
export const saveDay = (day) => writeLs(KEY_DAY, day);

// 自己採点（maru/sankaku/batsu）で箱の段を動かす
export function gradeBox(box, qid, kind, now) {
  const cur = box[qid];
  const stage = cur ? cur.stage : 0;
  let next;
  if (kind === 'maru') {
    // まだ期限の来ていない問題を○にしても段は進めない（同じ日に3回聞く新しい問題が、
    // 1日で3段進んで「何度も聞いた」まで行ってしまっていた）
    if (cur && cur.due != null && cur.due > now) return box;
    if (cur && cur.stage >= BOX_DONE) return box;
    const s = stage + 1;
    next = s >= BOX_DONE ? { stage: BOX_DONE, due: null, at: now } : { stage: s, due: now + DAYS_TO_NEXT[s - 1] * DAY_MS, at: now };
  } else if (kind === 'sankaku') {
    // 同じ段のまま、その段に来た時と同じ間隔でもう一度（当日の段は翌日）
    const days = stage > 0 ? DAYS_TO_NEXT[Math.min(stage, DAYS_TO_NEXT.length) - 1] : 1;
    next = { stage: Math.min(stage, BOX_DONE - 1), due: now + days * DAY_MS, at: now };
  } else {
    next = { stage: 1, due: now + DAY_MS, at: now }; // 翌日に戻す
  }
  return { ...box, [qid]: next };
}

export function boxStageOf(box, qid) {
  const e = box[qid];
  if (!e) return 0;
  return Math.min(e.stage, BOX_DONE - 1);
}

// 今日聞く分（期限が来ている・卒業していない）。期限の古い順
export function boxDueIds(box, now) {
  return Object.entries(box)
    .filter(([, e]) => e && e.stage < BOX_DONE && e.due != null && e.due <= now)
    .sort((a, b) => a[1].due - b[1].due)
    .map(([id]) => id);
}

// 「3回続けて○」は日をまたいで数える（同じ日の○は1回まで。1回の再生の中で3回○にしただけで
// 苦手から外れていた）。dayKey を渡さない古い呼び方は今までどおり毎回数える。
export function gradeWeak(weak, qid, kind, dayKey) {
  const next = { ...weak };
  if (kind !== 'maru') next[qid] = { streak: 0 };
  else if (next[qid]) {
    if (dayKey && next[qid].lastMaru === dayKey) return weak;
    const streak = (next[qid].streak || 0) + 1;
    if (streak >= WEAK_EXIT) delete next[qid];
    else next[qid] = dayKey ? { streak, lastMaru: dayKey } : { streak };
  }
  return next;
}
export const weakIds = (weak) => Object.keys(weak);

// 今日の記録（日付が変わったら作り直す）
export function ensureDay(day, todayKey) {
  if (day && day.date === todayKey) return day;
  return { date: todayKey, newIds: [], newTheme: '', newListens: 0, reviewOnly: false, listenSec: 0 };
}

// 時間帯ごとのおすすめ（元の資料の表を、時刻だけで当てはめた目安。勤務に合わせて選べばよい）
export function slotForHour(h) {
  if (h >= 4 && h < 8) return { slot: 'weak', label: '起きてすぐは苦手から' };
  if (h >= 8 && h < 11) return { slot: 'review', label: '移動中は復習の分（翌日〜3日後）' };
  if (h >= 11 && h < 17) return { slot: 'new', label: '昼〜午後は新しい問題（1回目・2回目）' };
  if (h >= 17 && h < 19) return { slot: 'review', label: '帰りは復習の分（1週間〜1か月後）' };
  if (h >= 19 && h < 22) return { slot: 'known', label: '入浴・家事の間は何度も聞いた問題' };
  return { slot: 'new', label: '寝る前は新しい問題の3回目' };
}

// 起きた時刻から何時間たったかで決める（夜勤・交代勤務向け。時計の時刻ではなく自分の1日の流れで見る）
export function slotForElapsed(hours) {
  const h = Number(hours);
  if (!Number.isFinite(h) || h < 0) return null;
  if (h < 1.5) return { slot: 'weak', label: '起きた直後は苦手から' };
  if (h < 3) return { slot: 'review', label: '移動中は復習の分（翌日〜3日後）' };
  if (h < 9) return { slot: 'new', label: '起きて数時間〜は新しい問題（1回目・2回目）' };
  if (h < 11) return { slot: 'review', label: '帰りは復習の分（1週間〜1か月後）' };
  if (h < 14) return { slot: 'known', label: '入浴・家事の間は何度も聞いた問題' };
  return { slot: 'new', label: '寝る前は新しい問題の3回目' };
}

// 起きた時刻（"HH:MM"）から今までの時間。起きた時刻より前なら前日に起きたとみなす
export function hoursSinceWake(wakeHHMM, now) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(wakeHHMM || ''));
  if (!m) return null;
  const d = new Date(now);
  const wake = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Number(m[1]), Number(m[2])).getTime();
  const diff = now - wake;
  return (diff >= 0 ? diff : diff + DAY_MS) / 3600000;
}

// 何度も聞いた問題（箱の3段目以上＝3日後より先まで進んだもの）。入浴・家事の間に流す枠
export function knownIds(box) {
  return Object.entries(box)
    .filter(([, e]) => e && e.stage >= 3)
    .sort((a, b) => (b[1].stage - a[1].stage) || ((a[1].at || 0) - (b[1].at || 0)))
    .map(([id]) => id);
}

// 新しい問題の1トラック：1つのテーマ（出題基準のジャンル）から10問。科目が決まっていればその科目、
// 無ければ preferSubjects の順で、まだ解いていない問題があるものを選ぶ
export function pickNewTrack(questions, answeredIds, preferSubjects = [], n = TRACK_SIZE) {
  const fresh = questions.filter((q) => !answeredIds.has(q.id));
  const subjects = [...preferSubjects.filter(Boolean), ...new Set(fresh.map((q) => q.subject))];
  for (const subject of subjects) {
    const pool = fresh.filter((q) => q.subject === subject);
    if (!pool.length) continue;
    const genres = new Map();
    pool.forEach((q) => { const g = q.genre || ''; if (!genres.has(g)) genres.set(g, []); genres.get(g).push(q); });
    // 収録順で最初のジャンル（教科書の順に近い）。ジャンルの無い問題（サンプル等）は後回しにする
    // （以前はジャンルの無い3問だけが「新しい問題」になり、1トラックが10問に満たなかった）。
    const groups = [...genres.entries()].sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1));
    // 1つのジャンルで10問に満たなければ、次のジャンルまでで埋める（テーマは2つまで）
    const used = [];
    const ids = [];
    for (const [genre, list] of groups) {
      if (ids.length >= n || used.length >= 2) break;
      used.push(genre);
      list.slice(0, n - ids.length).forEach((q) => ids.push(q.id));
    }
    const names = used.filter(Boolean).map((g) => g.split('｜').pop());
    const theme = names.length ? `${subject}・${names.join('・')}` : subject;
    return { ids, theme };
  }
  return { ids: [], theme: '' };
}

// まだ一度も解いていない問題から1トラック分を選ぶ（科目があればその科目から、収録順）
export function pickNewIds(questions, answeredIds, subject, n = TRACK_SIZE) {
  const pool = questions.filter((q) => !answeredIds.has(q.id) && (!subject || q.subject === subject));
  return pool.slice(0, n).map((q) => q.id);
}

// 「日付_テーマ_回数」の名前（元の資料のファイル名の決まり）
export const trackName = (dateKey, theme, n) => `${dateKey}_${theme}_${n}回目`;

const isQ = (it) => it && (it.kind === 'question' || it.kind === 'choices' || it.kind === 'cloze') && it.q;

// 耳用の四択：選択肢を2回読む問題を、四択のうち5問に1問（全体の2割まで）に絞る
export function flagEarChoices(items, isFourChoice) {
  let k = 0;
  return items.map((it) => {
    if (!(it && it.kind === 'question' && it.q && isFourChoice(it.q))) return it;
    const flag = k % 5 === 0;
    k += 1;
    return flag ? { ...it, earChoices: true } : it;
  });
}

// 同じ論点を別の形式でもう一度：問題のあと3問おいて同じ問題を穴埋めで、さらに3問おいて
// 同じ過去問から作った別の形式（一問一答・○×）を1つ出す＝1つの論点を2〜3形式で聞く
// （穴埋めにできる問題＝正解の語が解説に出てくる問題だけ。○×は穴埋めにならないので出さない）
export function mixFormats(items, canCloze, siblingOf = () => null) {
  const out = [];
  const pending = [];
  const inPlan = new Set(items.filter((it) => it && it.q).map((it) => it.q.id));
  const push = (at, item) => { pending.push({ at, item }); pending.sort((a, b) => a.at - b.at); };
  items.forEach((it) => {
    out.push(it);
    if (it && it.kind === 'question' && it.q) {
      if (canCloze(it.q)) push(out.length + 3, { kind: 'cloze', q: it.q, mixed: true });
      const sib = siblingOf(it.q);
      if (sib && !inPlan.has(sib.id)) { inPlan.add(sib.id); push(out.length + 6, { kind: 'question', q: sib, mixed: true }); }
    }
    while (pending.length && pending[0].at <= out.length) out.push(pending.shift().item);
  });
  pending.forEach((p) => out.push(p.item));
  return out;
}

// 同じ過去問から作った問題の組（id の末尾の英字を除いたものが同じ。例：tk-x-1 と tk-x-1b）
export const baseIdOf = (id) => String(id || '').replace(/^(.*\d)[a-z]+$/, '$1');

// 全部の問題を、3〜4問あけてもう一度出す（同じ問題は1回まで）
export function reappearAll(items, gap = 3) {
  const out = [];
  const pending = [];
  items.forEach((it) => {
    out.push(it);
    if (it && it.kind === 'question' && it.q && !it.mixed) pending.push({ at: out.length + gap, item: { ...it, reappear: true, intro: undefined } });
    while (pending.length && pending[0].at <= out.length) out.push(pending.shift().item);
  });
  pending.forEach((p) => out.push(p.item));
  return out;
}

// 数字の読み方（「21日」→「にじゅういち」）。数字が無ければ空
export function firstNumberReading(text, toKana) {
  const m = /[0-9０-９]+/.exec(String(text || ''));
  if (!m) return '';
  const n = Number(m[0].replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)));
  return Number.isFinite(n) ? toKana(n) : '';
}

// 数字が2つ以上ある答え（「第1から2腰椎」「120日、脾臓」）は、最初の数字だけ読むと「いち。」のように
// 何の数か分からなかった。数字をすべて読みに直した答えの文を返す（小数は「てん」）。数字が無ければ空。
export function numbersReading(text, toKana) {
  const str = String(text || '').replace(/[０-９．]/g, (c) => (c === '．' ? '.' : String.fromCharCode(c.charCodeAt(0) - 0xfee0)));
  const runs = str.match(/[0-9]+(\.[0-9]+)?/g) || [];
  if (!runs.length) return '';
  if (runs.length === 1) return firstNumberReading(str, toKana);
  return str.replace(/([0-9]+)(\.([0-9]+))?/g, (m0, a, b, c) => {
    const head = toKana(Number(a));
    return c ? `${head}てん${c.split('').map((d) => toKana(Number(d))).join('')}` : head;
  });
}

// 1回の中で2周：1周目のあとに「2周目です」を挟み、問題だけをもう一度（2周目は速く・間を短く）
export function twoPass(items) {
  const second = items.filter((it) => it && it.kind !== 'progress' && it.kind !== 'intro').map((it) => ({ ...it, pass: 2, intro: undefined }));
  if (!second.length) return items;
  return [...items, { kind: 'passNote' }, ...second];
}

// 音声学習計画α：かたまりで2回くり返す（1〜20▶1〜20▶21〜40▶21〜40）。
// 各かたまりの頭に案内（blockNote：「1問目から20問目、1回目。」）を置き、2回目は同じ問題を block2 の印つきでもう一度。
// 数えるのは元の問題だけ（再登場・別の形式の出し直しはかたまりの数に入れない。並びの中にはそのまま残す）。
// 案内の項目（残り◯問など）は1回目にだけ残す。
export function blockRepeat(items, size = 20) {
  if (!size || size < 1 || !items.length) return items;
  const out = [];
  let cur = [];
  let qs = 0;
  let from = 0;
  let n = 0;
  const flush = () => {
    if (!qs) { out.push(...cur); cur = []; return; }
    const to = from + qs - 1;
    out.push({ kind: 'blockNote', from, to, round: 1 }, ...cur,
      { kind: 'blockNote', from, to, round: 2 },
      ...cur.filter((x) => x && x.q).map((x) => ({ ...x, block2: true, intro: undefined })));
    cur = [];
    qs = 0;
  };
  items.forEach((it) => {
    const counts = it && it.q && !it.reappear && !it.mixed;
    if (counts) {
      if (!qs) from = n + 1;
      n += 1;
      qs += 1;
      cur.push(it);
      if (qs === size) flush();
    } else if (qs || cur.length) cur.push(it);
    else out.push(it);
  });
  flush();
  return out;
}

export const questionCount = (items) => items.filter(isQ).length;
// 何問の束か（再登場・2周目・別の形式の出し直しは数えない）。「12問、終わりました」と、
// 実際は3問なのに出し直しまで数えていたのを直すため。
export const uniqueQuestionCount = (items) => new Set((items || []).filter((it) => it && it.q).map((it) => it.q.id)).size;

// 自信の度合い。たぶん・勘は「間違い扱い」（たぶん＝△、勘＝✕として記録する）
export const CONFIDENCE = [
  { id: 'sure', label: '確実', kind: 'maru' },
  { id: 'maybe', label: 'たぶん', kind: 'sankaku' },
  { id: 'guess', label: '勘', kind: 'batsu' },
];
// 選んで答えた時の記録の種類：合っていても、たぶん・勘なら○にしない
export function kindForPick(correct, conf) {
  if (!correct) return 'batsu';
  if (conf === 'maybe') return 'sankaku';
  if (conf === 'guess') return 'batsu';
  return 'maru';
}
