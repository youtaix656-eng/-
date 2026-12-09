// 音声学習の束（10・20・60・300・900問）を、端末の読み上げで1つの音声ファイル（.m4a）にして、
// 何度でも聞けるようにする（2026-12-08）。アプリ版（Android）だけ——ブラウザの読み上げ（speechSynthesis）は
// 音を取り出せないので、ブラウザ版では作れない（画面にもそう書く）。
// 作る・再生するのは android/.../AudioTrackPlugin.kt。ファイルは端末の中（アプリ専用の場所）にだけあり、
// バックアップ・クラウド同期には入らない（一覧 shinkyu:audioTracks も storage.js の EXTRA_EXCLUDE で除外）。
import { nativeKeepAliveSet, nativeKeepAliveClear } from './nativeBridge.js';
import * as engine from './audioEngine.js';

const LIST_KEY = 'shinkyu:audioTracks';
// 作っている途中の束（画面＝WebView が途中で読み込み直されても、続きを出す・できあがりを一覧へ拾うため）
const PENDING_KEY = 'shinkyu:audioTrackPending';
// 速さ・くり返し（次に開いた時も同じにする）
const PREFS_KEY = 'shinkyu:audioTrackPrefs';
export function loadTrackPrefs() {
  try {
    const v = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {};
    return { rate: [1, 1.25, 1.5, 2].includes(v.rate) ? v.rate : 1, loop: !!v.loop };
  } catch (e) { return { rate: 1, loop: false }; }
}
export function saveTrackPrefs(prefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loadTrackPrefs(), ...prefs })); } catch (e) { /* noop */ }
}
function loadPending() {
  try { const v = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); return v && typeof v.id === 'string' ? v : null; } catch (e) { return null; }
}
function savePending(v) {
  try { if (v) localStorage.setItem(PENDING_KEY, JSON.stringify(v)); else localStorage.removeItem(PENDING_KEY); } catch (e) { /* noop */ }
}
export const TRACK_MAX_QUESTIONS = 900;
export const TRACK_MAX_COUNT = 30;
const CHUNK = 250; // 1回に端末へ送る文の数（大きな束を1回で送らない）

export function trackPlugin() {
  try {
    return (typeof window !== 'undefined' && window.Capacitor?.Plugins?.AudioTrack) || null;
  } catch (e) { return null; }
}
export function canMakeTracks() {
  try {
    const cap = typeof window !== 'undefined' ? window.Capacitor : null;
    if (!cap || !trackPlugin()) return false;
    return typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : true;
  } catch (e) { return false; }
}

// 32kbps の AAC。1秒あたり約4KB（入れ物のぶん少し足す）。目安
export function estimateTrackBytes(sec) {
  return Math.round(Math.max(0, Number(sec) || 0) * 4000 * 1.05);
}
export function formatMB(bytes) {
  const mb = (Number(bytes) || 0) / 1024 / 1024;
  return mb < 1 ? `${Math.max(0.1, Math.round(mb * 10) / 10)}MB` : `${Math.round(mb)}MB`;
}
// 作るのにかかった時間を一文で（例「作るのに3:20（読み上げ2:50・変換0:20・使い回し5/40回）」）
export function buildSummary(b) {
  if (!b) return '';
  const reuse = b.units > 0 ? `・使い回し${b.cacheHits}/${b.units}回` : '';
  // 読み上げを並行して作った時は、合計の時間（全体の時間より長くなることがある）
  const synth = b.workers > 1 ? `読み上げ${formatDuration(b.synthMs)}（${b.workers}本の合計）` : `読み上げ${formatDuration(b.synthMs)}`;
  return `作るのに${formatDuration(b.elapsedMs)}（${synth}・変換${formatDuration(b.encodeMs)}${reuse}）`;
}
export function formatDuration(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function loadTracks() {
  try {
    const v = JSON.parse(localStorage.getItem(LIST_KEY) || '[]');
    return Array.isArray(v) ? v.filter((t) => t && typeof t.id === 'string') : [];
  } catch (e) { return []; }
}
function saveTracks(list) {
  try { localStorage.setItem(LIST_KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
}
export function updateTrack(id, patch) {
  const list = loadTracks().map((t) => (t.id === id ? { ...t, ...patch } : t));
  saveTracks(list);
  return list;
}

// 手順（AudioMode の builtPlan の steps を ops に直したもの）を、端末へ送る形へ。
// 文：{t, r, p}／無音：{s}（ミリ秒）／問題の始まりの印：{m}
export function opsToSegments(ops, qNo) {
  const out = [];
  if (qNo != null) out.push({ m: qNo });
  (ops || []).forEach((op) => {
    if (!op) return;
    if (op.silenceMs != null) {
      const ms = Math.round(op.silenceMs);
      if (ms > 0) out.push({ s: Math.min(ms, 120000) });
      return;
    }
    const t = String(op.say || '').trim();
    if (t) out.push({ t, r: Number(op.rate) || 1, p: Number(op.pitch) || 1 });
  });
  return out;
}
// 文と無音から、できあがりの長さを大まかに見積もる（1文字あたり等速で約0.15秒）
export function estimateSegmentsSec(segments) {
  let ms = 0;
  (segments || []).forEach((s) => {
    if (s.s) ms += s.s;
    else if (s.t) ms += (s.t.length * 150) / Math.max(0.3, s.r || 1);
  });
  return ms / 1000;
}

function newId() {
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

let building = null; // {id, cancel}
export function isBuilding() { return !!building; }
// 作っている途中の進み具合（画面を離れて戻っても出せるように、画面ではなくここで持つ）
let buildState = null; // {title, done, total}
const buildSubs = new Set();
export function getBuildState() { return buildState; }
export function subscribeBuild(fn) { buildSubs.add(fn); return () => buildSubs.delete(fn); }
function setBuildState(v) { buildState = v; buildSubs.forEach((f) => { try { f(v); } catch (e) { /* noop */ } }); }
let lastResult = null; // 画面が無い間に終わった結果（次に開いた時に1回だけ知らせる）
export function takeLastBuildResult() { const r = lastResult; lastResult = null; return r; }

// 作る。onProgress({done, total})。終われば {ok:true, track} か {ok:false, error, canceled}
async function buildTrackInner({ title, segments, total, onProgress }) {
  const p = trackPlugin();
  if (!p) return { ok: false, error: 'アプリ版でだけ作れます' };
  if (building) return { ok: false, error: 'ほかの音声ファイルを作っています' };
  if (!segments || !segments.some((s) => s.t)) return { ok: false, error: '読み上げる問題がありません' };
  if (loadTracks().length >= TRACK_MAX_COUNT) {
    return { ok: false, error: `音声ファイルは${TRACK_MAX_COUNT}個までです。いらないものを消してから作ってください` };
  }
  const id = newId();
  const estSec = estimateSegmentsSec(segments);
  let progressH = null;
  let builtH = null;
  let canceled = false;
  building = { id, cancel: () => { canceled = true; } };
  savePending({ id, title, total: total || 0 });
  setBuildState({ title, done: 0, total: total || 0 });
  nativeKeepAliveSet('trackbuild', { title: '音声ファイルを作っています', body: title });
  try {
    const done = new Promise((resolve) => {
      Promise.resolve(p.addListener('trackBuilt', (d) => { if (d?.id === id) resolve(d); })).then((h) => { builtH = h; });
    });
    progressH = await p.addListener('trackProgress', (d) => {
      if (d?.id !== id) return;
      const pr = { done: d.done || 0, total: d.total || total || 0 };
      setBuildState({ title, ...pr });
      if (onProgress) onProgress(pr);
    });
    try {
      await p.begin({ id, total: total || 0, needBytes: estimateTrackBytes(estSec) });
    } catch (e) {
      savePending(null);
      return { ok: false, error: e?.message || '作り始められませんでした' };
    }
    for (let i = 0; i < segments.length; i += CHUNK) {
      if (canceled) break;
      // eslint-disable-next-line no-await-in-loop
      await p.add({ id, segments: segments.slice(i, i + CHUNK) });
    }
    if (canceled) await p.cancel({});
    else await p.end({});
    const r = await done;
    return acceptResult({ id, title, total }, r);
  } catch (e) {
    try { await p.cancel({}); } catch (x) { /* noop */ }
    savePending(null);
    return { ok: false, error: e?.message || '作れませんでした' };
  } finally {
    building = null;
    setBuildState(null);
    try { progressH?.remove(); } catch (e) { /* noop */ }
    try { builtH?.remove(); } catch (e) { /* noop */ }
    nativeKeepAliveClear('trackbuild');
  }
}
// 端末から届いたできあがりの知らせを一覧へ入れる（同じ id を二重に入れない）
function acceptResult({ id, title, total }, r) {
  savePending(null);
  if (!r || !r.ok) return { ok: false, canceled: !!r?.canceled, error: r?.error || '作れませんでした' };
  const existing = loadTracks().find((t) => t.id === id);
  if (existing) return { ok: true, track: existing };
  const track = {
    id,
    title,
    count: total || 0,
    createdAt: Date.now(),
    durationMs: r.durationMs || 0,
    bytes: r.bytes || 0,
    markers: Array.isArray(r.markers) ? r.markers : [],
    skipped: r.skipped || 0,
    positionMs: 0,
    // 作るのにかかった時間の内訳（遅い時にどこで時間がかかっているかを見るため）
    build: r.elapsedMs != null ? {
      elapsedMs: r.elapsedMs || 0,
      synthMs: r.synthMs || 0,
      encodeMs: r.encodeMs || 0,
      workers: r.workers || 1,
      units: r.units || 0,
      cacheHits: r.cacheHits || 0,
    } : null,
  };
  saveTracks([track, ...loadTracks()]);
  return { ok: true, track };
}

// 画面が読み込み直された時：作っている途中なら進み具合を出し直して終わりを待つ。終わっていれば一覧へ拾う。
// 文を送っている途中で読み込み直された時は、端末側が文の届かないまま止まる（約3分）ので、失敗として知らせる。
let recovering = false;
export async function recoverPendingBuild() {
  const pend = loadPending();
  const p = trackPlugin();
  if (!pend || !p || building || recovering || typeof p.meta !== 'function') return null;
  recovering = true;
  try {
    const m = await p.meta({ id: pend.id });
    if (m?.state === 'done') {
      const r = acceptResult(pend, m.result);
      if (buildSubs.size === 0) lastResult = r;
      return r;
    }
    if (m?.state !== 'building') { savePending(null); return null; }
    let progressH = null;
    let builtH = null;
    building = { id: pend.id, cancel: () => {} };
    setBuildState({ title: pend.title, done: m.done || 0, total: m.total || pend.total || 0 });
    nativeKeepAliveSet('trackbuild', { title: '音声ファイルを作っています', body: pend.title });
    try {
      const r = await new Promise((resolve) => {
        Promise.resolve(p.addListener('trackBuilt', (d) => { if (d?.id === pend.id) resolve(d); })).then((h) => { builtH = h; });
        Promise.resolve(p.addListener('trackProgress', (d) => {
          if (d?.id === pend.id) setBuildState({ title: pend.title, done: d.done || 0, total: d.total || pend.total || 0 });
        })).then((h) => { progressH = h; });
        // 待っている間に終わっていた時（知らせを取りこぼした）も拾う
        const poll = setInterval(async () => {
          try {
            const mm = await p.meta({ id: pend.id });
            if (mm?.state === 'done') { clearInterval(poll); resolve(mm.result); }
            else if (mm?.state !== 'building') { clearInterval(poll); resolve({ ok: false, error: '作っている途中で止まりました' }); }
          } catch (e) { /* noop */ }
        }, 5000);
      });
      const out = acceptResult(pend, r);
      if (buildSubs.size === 0) lastResult = out;
      return out;
    } finally {
      building = null;
      setBuildState(null);
      try { progressH?.remove(); } catch (e) { /* noop */ }
      try { builtH?.remove(); } catch (e) { /* noop */ }
      nativeKeepAliveClear('trackbuild');
    }
  } catch (e) {
    return null;
  } finally {
    recovering = false;
  }
}

export async function buildTrack(opts) {
  const r = await buildTrackInner(opts);
  // 見ている画面が無ければ（途中で画面を離れた）、次に開いた時に知らせるため残す
  if (buildSubs.size === 0) lastResult = r;
  return r;
}
export async function cancelBuild() {
  const b = building;
  if (!b) return;
  b.cancel();
  try { await trackPlugin()?.cancel({}); } catch (e) { /* noop */ }
}

// ── 再生 ──
let current = null; // 再生中のトラックの id
let currentTitle = '';
export function currentTrackId() { return current; }

// どこまで聞いたかを一覧に残す（止める・別のファイルへ移る・読み上げが始まる前、と聞いている間は10秒ごと）。
// 画面を開いていなくても残るよう、画面ではなくここで持つ（アプリが落ちても、最後に残した所から続けられる）。
function rememberPosition(st) {
  if (!st || !st.id || st.positionMs == null) return;
  if (!loadTracks().some((t) => t.id === st.id)) return;
  updateTrack(st.id, { positionMs: st.ended ? 0 : Math.max(0, Math.round(st.positionMs)) });
}
async function saveCurrentPosition() {
  const p = trackPlugin();
  if (!p || !current) return;
  try {
    const st = await p.status({});
    if (st?.id && st.id === current) rememberPosition(st);
  } catch (e) { /* noop */ }
}
let posTimer = null;
function startPosTimer() {
  if (posTimer) return;
  posTimer = setInterval(() => { if (current) saveCurrentPosition(); else { clearInterval(posTimer); posTimer = null; } }, 10000);
}

// 読み上げ（音声学習のふつうの再生）が始まったら、音声ファイルは閉じる。一時停止だけだと、
// イヤホン・通知のボタンが音声ファイルのほうへ届いて、読み上げに重ねて鳴らしてしまう。
let engineWatch = false;
function watchEngine() {
  if (engineWatch) return;
  engineWatch = true;
  let was = engine.getSnapshot().playing;
  engine.subscribe(() => {
    const now = engine.getSnapshot().playing;
    if (now && !was && current) stopTrack();
    was = now;
  });
}

// 端末からの再生の知らせ（画面が無くても、止めた・最後まで聞いた位置を残す）
let stateWatch = false;
function watchState() {
  if (stateWatch) return;
  const p = trackPlugin();
  if (!p) return;
  stateWatch = true;
  Promise.resolve(p.addListener('trackState', (d) => {
    if (!d) return;
    if (d.id && (d.ended || d.playing === false) && !d.stopped) rememberPosition(d);
  })).catch(() => { stateWatch = false; });
}

// ポモドーロ・2時間コースの休憩に入ったら音声ファイルも止め、休憩が終わったら止めた所から続ける
// （読み上げと同じ扱い。休憩の側は window に 'shinkyu-study-break' を出すだけで、この一覧を知らない）
let pausedByBreak = false;
if (typeof window !== 'undefined') {
  window.addEventListener('shinkyu-study-break', async (e) => {
    const on = !!e?.detail?.on;
    if (on) {
      if (!current) return;
      const st = await trackStatus();
      if (st?.id === current && st.playing) { pausedByBreak = true; await pauseTrack(); }
    } else if (pausedByBreak) {
      pausedByBreak = false;
      if (current && !engine.getSnapshot().playing) resumeTrack();
    }
  });
}
export function announceStudyBreak(on) {
  try { window.dispatchEvent(new CustomEvent('shinkyu-study-break', { detail: { on: !!on } })); } catch (e) { /* noop */ }
}

export async function playTrack(track, { positionMs, rate, loop } = {}) {
  const p = trackPlugin();
  if (!p) throw new Error('アプリ版でだけ再生できます');
  watchEngine();
  watchState();
  // 別のファイルを聞いていたら、その位置を残してから移る
  if (current && current !== track.id) await saveCurrentPosition();
  // 読み上げが鳴っていれば止める（止めた理由は記録に残す）
  if (engine.getSnapshot().playing) engine.stop('track');
  const saved = loadTracks().find((t) => t.id === track.id);
  const st = await p.play({
    id: track.id,
    positionMs: Math.round(positionMs ?? saved?.positionMs ?? track.positionMs ?? 0),
    rate: rate || 1,
    loop: !!loop,
    markers: track.markers || [],
  });
  current = track.id;
  currentTitle = track.title;
  nativeKeepAliveSet('track', { title: '音声ファイル', body: track.title });
  startPosTimer();
  return st;
}
const call = (name, arg) => async () => {
  const p = trackPlugin();
  if (!p) return null;
  try { return await p[name](arg ? arg() : {}); } catch (e) { return null; }
};
export async function pauseTrack() {
  const st = await call('pause')();
  rememberPosition(st);
  return st;
}
export async function resumeTrack() {
  // 最後まで聞いて裏のサービスを外したあとでも、続けて聞く間は画面を消しても止まらないようにする
  if (current) nativeKeepAliveSet('track', { title: '音声ファイル', body: currentTitle });
  if (engine.getSnapshot().playing) engine.stop('track');
  startPosTimer();
  return call('resume')();
}
export const seekTrack = (ms) => call('seek', () => ({ positionMs: Math.round(ms) }))();
export const stepTrack = (dir) => call('step', () => ({ dir }))();
export const setTrackRate = (rate) => call('setRate', () => ({ rate }))();
export const setTrackLoop = (loop) => call('setLoop', () => ({ loop: !!loop }))();
export async function stopTrack() {
  pausedByBreak = false;
  await saveCurrentPosition();
  current = null;
  nativeKeepAliveClear('track');
  return call('stop')();
}
export async function trackStatus() { return call('status')(); }

export async function removeTrack(id) {
  if (current === id) await stopTrack();
  try { await trackPlugin()?.remove({ id }); } catch (e) { /* noop */ }
  const list = loadTracks().filter((t) => t.id !== id);
  saveTracks(list);
  return list;
}
// ファイルが端末に残っているか（-1＝無い）
export async function trackFilesInfo(ids) {
  try {
    const r = await trackPlugin()?.info({ ids });
    return r?.files || {};
  } catch (e) { return {}; }
}
export async function exportTrack(track) {
  const p = trackPlugin();
  if (!p) return { ok: false, error: 'アプリ版でだけ書き出せます' };
  try {
    const r = await p.exportToMusic({ id: track.id, name: track.title });
    return { ok: true, location: r?.location, filename: r?.filename };
  } catch (e) {
    return { ok: false, error: e?.message || '書き出せませんでした' };
  }
}
export function onTrackState(fn) {
  const p = trackPlugin();
  if (!p) return () => {};
  let h = null;
  let gone = false;
  Promise.resolve(p.addListener('trackState', (d) => {
    if (d && (d.stopped || !d.id)) { if (!d.id || d.id === current) current = null; }
    // 最後まで聞き終えたら、裏で動かし続けるためのサービスは外す（次に聞く時にまた付ける）
    if (d && d.ended) nativeKeepAliveClear('track');
    fn(d);
  })).then((x) => { h = x; if (gone) try { h.remove(); } catch (e) { /* noop */ } });
  return () => { gone = true; try { h?.remove(); } catch (e) { /* noop */ } };
}
