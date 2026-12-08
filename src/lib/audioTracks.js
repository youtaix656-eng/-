// 音声学習の束（10・20・60・300・900問）を、端末の読み上げで1つの音声ファイル（.m4a）にして、
// 何度でも聞けるようにする（2026-12-08）。アプリ版（Android）だけ——ブラウザの読み上げ（speechSynthesis）は
// 音を取り出せないので、ブラウザ版では作れない（画面にもそう書く）。
// 作る・再生するのは android/.../AudioTrackPlugin.kt。ファイルは端末の中（アプリ専用の場所）にだけあり、
// バックアップ・クラウド同期には入らない（一覧 shinkyu:audioTracks も storage.js の EXTRA_EXCLUDE で除外）。
import { nativeKeepAliveSet, nativeKeepAliveClear } from './nativeBridge.js';
import * as engine from './audioEngine.js';

const LIST_KEY = 'shinkyu:audioTracks';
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
    if (!r.ok) return { ok: false, canceled: !!r.canceled, error: r.error || '作れませんでした' };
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
    };
    saveTracks([track, ...loadTracks()]);
    return { ok: true, track };
  } catch (e) {
    try { await p.cancel({}); } catch (x) { /* noop */ }
    return { ok: false, error: e?.message || '作れませんでした' };
  } finally {
    building = null;
    setBuildState(null);
    try { progressH?.remove(); } catch (e) { /* noop */ }
    try { builtH?.remove(); } catch (e) { /* noop */ }
    nativeKeepAliveClear('trackbuild');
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
// 読み上げ（音声学習のふつうの再生）が始まったら、音声ファイルは止める（2つが重なって鳴らないように）
let engineWatch = false;
function watchEngine() {
  if (engineWatch) return;
  engineWatch = true;
  let was = engine.getSnapshot().playing;
  engine.subscribe(() => {
    const now = engine.getSnapshot().playing;
    if (now && !was && current) pauseTrack();
    was = now;
  });
}

export async function playTrack(track, { positionMs, rate, loop } = {}) {
  const p = trackPlugin();
  if (!p) throw new Error('アプリ版でだけ再生できます');
  watchEngine();
  // 読み上げが鳴っていれば止める（止めた理由は記録に残す）
  if (engine.getSnapshot().playing) engine.stop('track');
  const st = await p.play({
    id: track.id,
    positionMs: Math.round(positionMs ?? track.positionMs ?? 0),
    rate: rate || 1,
    loop: !!loop,
    markers: track.markers || [],
  });
  current = track.id;
  currentTitle = track.title;
  nativeKeepAliveSet('track', { title: '音声ファイル', body: track.title });
  return st;
}
const call = (name, arg) => async () => {
  const p = trackPlugin();
  if (!p) return null;
  try { return await p[name](arg ? arg() : {}); } catch (e) { return null; }
};
export const pauseTrack = () => call('pause')();
export async function resumeTrack() {
  // 最後まで聞いて裏のサービスを外したあとでも、続けて聞く間は画面を消しても止まらないようにする
  if (current) nativeKeepAliveSet('track', { title: '音声ファイル', body: currentTitle });
  if (engine.getSnapshot().playing) engine.stop('track');
  return call('resume')();
}
export const seekTrack = (ms) => call('seek', () => ({ positionMs: Math.round(ms) }))();
export const stepTrack = (dir) => call('step', () => ({ dir }))();
export const setTrackRate = (rate) => call('setRate', () => ({ rate }))();
export const setTrackLoop = (loop) => call('setLoop', () => ({ loop: !!loop }))();
export async function stopTrack() {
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
