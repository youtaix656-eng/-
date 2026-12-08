// 音声再生エンジン（モジュールシングルトン）
//
// 画面（ビュー）を切り替えても再生が途切れないよう、再生ループを
// React コンポーネントの外（モジュール）に置く。AudioMode は「読み上げ計画
// （steps＋display）」を作ってこのエンジンに load し、再生・停止・スキップを
// 指示するだけ。ミニプレーヤーはどの画面からでもこのエンジンの状態を購読して表示する。
//
// ※ 端末の画面OFFやブラウザのバックグラウンド化では、OSの仕様で
//    Web Speech API が停止する（アプリ内での画面遷移のみ継続可能）。

import { useSyncExternalStore } from 'react';
import { speak, cancelSpeech, wait, speakCloned, cancelClonedSpeech, nativeTts, canBatchNative, playNativeBatch, expectedOpMs } from './speech.js';
import { nativeAudioStart, nativeAudioUpdate, nativeAudioStop, nativeAudioPing, onNativeAudioControl, isNativeApp, nativeKeepAwake } from './nativeBridge.js';
import { setAudioPlaying } from './runtimeFlags.js';
import { beep } from './sound.js';

const listeners = new Set();
let state = {
  playing: false,
  started: false, // 一度でも再生を始めたか（ミニプレーヤー表示の判定に使用）
  index: 0,
  phase: 'question',
  total: 0,
  hasPlan: false,
  display: null,
  planSig: null,
  finished: false, // 繰り返しオフで最後まで自動的に読み終えた直後だけtrue（再生・スキップ等で即false）
  ttsUnavailable: false, // アプリ版で端末の読み上げが使えず止めた直後だけtrue
  backgroundStopped: false, // タブの非表示化で読み上げを止めた直後だけtrue（AudioMode.jsxがトーストを出したら即false）
};

let plan = []; // [{ steps:[{phase, say?, wait?(ms), waitGap?:true|'cap2'}], display }]
const settings = { rate: 1, pitch: 1, volume: 1, gapSeconds: 2, nextGapSeconds: 1, voice: null, loop: false, cloneVoice: null, wakeLockEnabled: true, gapFollowRate: false, repeatOne: false, repeatRange: null };
// 倍速に合わせて「間」も縮める（既定オフ）。3倍・4倍で読み上げだけ速くても、間が等速のままだと
// 全体はほとんど速くならない。縮めても0.3秒より短くはしない（考える間が無くなるため）。
function scaledMs(ms) {
  const r = Number(settings.rate) || 1;
  if (!settings.gapFollowRate || r <= 1 || !(ms > 0)) return ms;
  return Math.max(Math.min(ms, 300), Math.round(ms / Math.min(r, 4)));
}
// cloneVoice: { apiKey, voiceId } | null。設定されていればブラウザのspeechSynthesisの
// 代わりにボイスクローン（BYOK・ElevenLabs）で読み上げる（AudioMode.jsxのトグルで切替）。

let abort = null;
let running = false;
let sleepTimer = null;
let wakeLock = null;
let visInit = false;
let manualResolve = null; // アウトプットモード：「解答を見る」が押されるまで待つステップの解除関数
let resumeTimer = null; // skip/seekTo の「少し待ってから読み直す」予約（連打で2本走らせないため）
let sleepDeadline = 0; // スリープタイマーの止める時刻（0＝なし）。飛ばす・止めて再開しても残す

// ---- バックグラウンド表示（メディアセッション＋無音キープアライブ） ----
// 再生中に無音トラックを鳴らし、ロック画面/通知に「再生中」を表示する。
// これにより他アプリへ切り替えても通知が残り、タブが破棄されにくくなる。
// （※ 端末を完全にバックグラウンド化した際の読み上げ継続はOS仕様に依存）
let silentAudio = null;
let silentSrc = null;

function makeSilentWav() {
  const sr = 8000;
  const n = sr; // 1秒
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  w(36, 'data'); v.setUint32(40, n, true);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < n; i++) bytes[44 + i] = 128; // 8bit PCM の無音
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return 'data:audio/wav;base64,' + btoa(bin);
}

function ensureSilentAudio() {
  if (silentAudio || typeof document === 'undefined') return;
  if (!silentSrc) silentSrc = makeSilentWav();
  silentAudio = document.createElement('audio');
  silentAudio.src = silentSrc;
  silentAudio.loop = true;
  silentAudio.preload = 'auto';
  silentAudio.volume = 0.0001; // ほぼ無音（メディアセッション維持のため実際に再生）
  silentAudio.setAttribute('playsinline', '');
  silentAudio.style.display = 'none';
  try { document.body.appendChild(silentAudio); } catch (e) { /* noop */ }
}

function mediaLabels(d) {
  if (!d) return { title: '音声学習', artist: '鍼灸国試 対策アプリ' };
  if (d.kind === 'compare') return { title: `比較：${d.comp?.title || ''}`, artist: '音声学習' };
  if (d.kind === 'number') return { title: `数字：${d.num?.topic || ''}`, artist: '音声学習' };
  if (d.kind === 'summary' || d.kind === 'flashcard') return { title: d.keyword || '用語', artist: '音声学習' };
  const q = d.q;
  const title = (q && q.question) || d.keyword || '音声学習';
  return { title: title.length > 60 ? title.slice(0, 60) + '…' : title, artist: (q && q.subject) || '音声学習' };
}

function setupMediaSession() {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.setActionHandler('play', () => play());
    navigator.mediaSession.setActionHandler('pause', () => stop());
    navigator.mediaSession.setActionHandler('stop', () => stop());
    navigator.mediaSession.setActionHandler('nexttrack', () => skip(1));
    navigator.mediaSession.setActionHandler('previoustrack', () => skip(-1));
    // イヤホン・外部機器の「早送り/早戻し」ボタンも次へ/前へに割り当てる（対応端末のみ）。
    navigator.mediaSession.setActionHandler('seekforward', () => skip(1));
    navigator.mediaSession.setActionHandler('seekbackward', () => skip(-1));
    navigator.mediaSession.playbackState = 'playing';
  } catch (e) {
    /* noop */
  }
  updateMediaMetadata();
}

function updateMediaMetadata() {
  const { title, artist } = mediaLabels(state.display);
  // Androidにネイティブでラップされている時は、通知（フォアグラウンドサービス）の
  // 見出しもここで一緒に更新する（プレーンなWeb版ではnativeAudioUpdateは何もしない）。
  nativeAudioUpdate({ title, body: artist, playing: running });
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof window === 'undefined' || !window.MediaMetadata) return;
  try {
    navigator.mediaSession.metadata = new window.MediaMetadata({ title, artist, album: '鍼灸国試 対策アプリ' });
  } catch (e) {
    /* noop */
  }
}

let nativeControlInit = false;
function initNativeControl() {
  if (nativeControlInit) return;
  nativeControlInit = true;
  // 通知のボタン（前へ/再生・一時停止/次へ）操作をアプリの通常の制御に変換する
  // （プレーンなWeb版では何も起きない。android/のBackgroundAudioPlugin.ktが送る）。
  onNativeAudioControl(({ action, reason } = {}) => {
    if (action === 'playPause') toggle();
    // 電話がかかってきた・イヤホンが外れた・イヤホンのボタン（BackgroundAudioService.kt）。
    // なぜ止めたかを画面で知らせる（黙って止まったように見せない。MiniPlayer.jsx が出す）
    else if (action === 'pause') { if (state.playing) { stop(reason || 'button'); if (reason) noteStop(reason); } }
    else if (action === 'play') { if (!state.playing) { play(); if (reason === 'call') noteStop('callEnd'); } }
    else if (action === 'next') skip(1);
    else if (action === 'prev') skip(-1);
  });
}

function startKeepAlive() {
  // アプリ版は端末のフォアグラウンドサービスが再生を保つので、無音の audio は鳴らさない
  // （WebView の audio が音の出口を取り合い、電話の時の一時停止などの判断を乱さないように）
  if (!isNativeApp()) {
    ensureSilentAudio();
    try { silentAudio?.play().catch(() => {}); } catch (e) { /* noop */ }
  }
  setupMediaSession();
  initNativeControl();
  const { title, artist } = mediaLabels(state.display);
  clearNativeHold();
  nativeAudioStart({ title, body: artist });
}
// アプリ版：一時停止しただけで通知（＝フォアグラウンドサービス）を消すと、通知・ロック画面から
// 再開できず、2時間コースの休憩明けにも裏から再開できなかった（Android 12 以上は裏に回っている間に
// 新しく始められない）。一時停止の間は「一時停止中」の通知のまま10分残し、聞き終えた・閉じた時は
// すぐ消す。※アプリ内部の目安で、ブラウザ版では何もしない。
const NATIVE_PAUSE_HOLD_MS = 10 * 60 * 1000;
let nativeHoldTimer = null;
function clearNativeHold() {
  if (nativeHoldTimer) { clearTimeout(nativeHoldTimer); nativeHoldTimer = null; }
}
function endNativeService() {
  clearNativeHold();
  nativeAudioStop();
}
function stopKeepAlive() {
  try { silentAudio?.pause(); } catch (e) { /* noop */ }
  try {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
  } catch (e) { /* noop */ }
  if (!isNativeApp()) { nativeAudioStop(); return; }
  const { title, artist } = mediaLabels(state.display);
  nativeAudioUpdate({ title, body: artist ? `一時停止中・${artist}` : '一時停止中', playing: false });
  clearNativeHold();
  nativeHoldTimer = setTimeout(() => { nativeHoldTimer = null; if (!running) nativeAudioStop(); }, NATIVE_PAUSE_HOLD_MS);
}

function emit(patch) {
  state = { ...state, ...patch };
  // 「実際に読み上げ中か」をmain.jsxへ伝える（Service Worker更新の反映保留判定、
  // Pomodoro.jsxのsetPomoRunningと同じ理由。再生中に強制リロードされて
  // セッションが断りなく消えるのを防ぐ）。
  if ('playing' in patch) setAudioPlaying(state.playing);
  listeners.forEach((l) => l());
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function getSnapshot() {
  return state;
}

// いまエンジンが読んでいる束の表示用データ（画面の束と食い違う時があるため、こちらを正とする）
export function getPlanDisplays() {
  return plan.map((it) => it?.display || null);
}

export function configure(patch) {
  Object.assign(settings, patch);
}
export function getSettings() {
  return { ...settings };
}

export function itemKey(it) {
  const d = it?.display;
  if (!d) return '';
  return `${d.kind || ''}|${d.q?.id || ''}|${d.keyword || ''}|${d.comp?.title || ''}|${d.num?.topic || ''}`;
}

// 読み上げ計画を読み込む。sig が現在と同じなら（＝画面再表示など）何もしない。
export function load(newPlan, { sig = null, startIndex = 0 } = {}) {
  if (sig != null && sig === state.planSig) {
    // 同一計画：再生位置を保つ。ただし並びは同じで読み方だけ変わった時（キーワードを声でも強調・
    // もし〜なら・頭文字法などの切り替え）は、中身だけ差し替える。以前はここで何もしなかったため、
    // 再生中にこれらを切り替えても束を読み直すまで一切効かなかった（次の問題から新しい読み方になる）。
    // 並び（どの問題をどの順で読むか）が1つでも違う時は差し替えない（読んでいる位置がずれるため）。
    if (Array.isArray(newPlan) && newPlan.length === plan.length && newPlan.every((it, i) => itemKey(it) === itemKey(plan[i]))) plan = newPlan;
    return;
  }
  stop(running ? 'reload' : undefined);
  plan = newPlan || [];
  requeued = new Set();
  const i = plan.length ? Math.min(Math.max(0, startIndex), plan.length - 1) : 0;
  emit({
    planSig: sig,
    total: plan.length,
    hasPlan: plan.length > 0,
    index: i,
    display: plan[i]?.display || null,
    phase: 'question',
    pass: 1,
    started: false,
    finished: false,
    backgroundStopped: false,
  });
}

// アプリ版：1問ぶんを先にまとめて端末の読み上げに並べられるか（自分で答える待ち・クローン音声は1つずつ）
function canBatch(steps) {
  if (!canBatchNative()) return false;
  if (settings.cloneVoice?.apiKey && settings.cloneVoice?.voiceId) return false;
  return steps.length > 0 && steps.every((st) => !st.waitManual);
}
// 1問ぶんの手順を ops（読む／無音）に直す（純関数に近い：設定の値だけ読む）
export function stepsToBatchOps(steps) {
  const ops = [];
  const owner = [];
  steps.forEach((step, si) => {
    const push = (op, kind) => { ops.push(op); owner.push({ si, kind }); };
    if (step.say) push({ say: step.say, rate: step.rate ?? settings.rate, pitch: step.pitch ?? settings.pitch, volume: settings.volume }, 'say');
    if (step.tone) push({ silenceMs: typeof step.tone === 'number' ? 350 : 450 }, 'tone');
    if (step.wait) push({ silenceMs: scaledMs(step.wait) }, 'wait');
    if (step.waitGap) {
      const g = typeof step.waitGap === 'number'
        ? step.waitGap
        : (step.waitGap === 'cap2' ? Math.min(settings.gapSeconds, 2) : settings.gapSeconds);
      push({ silenceMs: scaledMs(g * 1000) }, 'gap');
    }
    if (step.waitNextGap) push({ silenceMs: scaledMs(settings.nextGapSeconds * 1000) }, 'next');
  });
  return { ops, owner };
}
async function playOneBatch(steps, signal) {
  const { ops, owner } = stepsToBatchOps(steps);
  let reached = 0; // ここまでの手順の画面の切り替え（phase）を出した
  const reach = (si) => {
    while (reached <= si && reached < steps.length) {
      const st = steps[reached];
      if (st.phase) emit({ phase: st.phase, pass: st.pass || 1 });
      reached += 1;
    }
  };
  const begin = (j) => {
    if (j >= ops.length) { reach(steps.length - 1); return; }
    reach(owner[j].si);
    if (owner[j].kind === 'tone') {
      const tone = steps[owner[j].si].tone;
      beep(1, typeof tone === 'number' ? tone : 740, 60);
    }
    markStep(expectedOpMs(ops[j]) + 5000);
  };
  begin(0);
  // 失敗は「続けて」数える（1つでも読めたら0に戻す。1つずつ読んでいた時と同じ数え方）
  const onSpeakResult = (ok) => {
    if (ok) { speakFailStreak = 0; return; }
    console.warn('読み上げを1つ飛ばしました');
    speakFailStreak += 1;
    if (speakFailStreak >= FAIL_STOP_AFTER) {
      speakFailStreak = 0;
      stop('failing');
      noteStop('failing');
    }
  };
  await playNativeBatch(ops, { signal, onOpDone: (j) => { if (!signal.aborted) begin(j + 1); }, onSpeakResult });
  if (signal.aborted) return;
  reach(steps.length - 1);
}

async function playOne(item, signal) {
  const steps = item?.steps || [];
  if (canBatch(steps)) {
    try {
      return await playOneBatch(steps, signal);
    } catch (e) {
      if (e?.name === 'TtsUnavailable') {
        stop('unavailable');
        endNativeService();
        emit({ ttsUnavailable: true });
        throw new DOMException('aborted', 'AbortError');
      }
      throw e;
    }
  }
  for (const step of steps) {
    if (signal.aborted) return;
    {
      const r = Math.max(0.3, Number(step.rate ?? settings.rate) || 1);
      const sayMs = step.say ? (String(step.say).length * 300) / r + 15000 : 0;
      const g = typeof step.waitGap === 'number' ? step.waitGap : (step.waitGap ? settings.gapSeconds : 0);
      const waitMs = (step.wait || 0) + g * 1000 + (step.waitNextGap ? settings.nextGapSeconds * 1000 : 0) + (step.tone ? 450 : 0);
      markStep(step.waitManual ? 0 : sayMs + waitMs + 5000);
    }
    // pass：2回続けて読む時の何回目か（1回目は省略＝1）。画面と声の聞き取りが、どちらの回かで動きを変える
    if (step.phase) emit({ phase: step.phase, pass: step.pass || 1 });
    let spokeFailed = false;
    if (step.say) {
      // 1つの読み上げが失敗しても（音声エンジンの一時的なエラー・通信の失敗など）、そこで
      // 全体を止めない。以前は1回のエラーで再生のループごと抜け、画面は「再生中」のまま
      // 何も聞こえなくなっていた（途中で止まる原因の1つ）。中断（AbortError）だけは本当に止める。
      try {
        if (settings.cloneVoice?.apiKey && settings.cloneVoice?.voiceId) {
          try {
            await speakCloned(step.say, { apiKey: settings.cloneVoice.apiKey, voiceId: settings.cloneVoice.voiceId, signal, rate: step.rate ?? settings.rate });
          } catch (e) {
            if (e?.name === 'AbortError') throw e;
            // クローン音声が使えない時は、端末の声で読む
            await speak(step.say, { rate: step.rate ?? settings.rate, pitch: step.pitch ?? settings.pitch, volume: settings.volume, voice: step.voice ?? settings.voice, signal });
          }
        } else {
          // step.rate：まだ解いていない新しい問題は等速以下で読む（#27）等、1ステップだけ
          // 速度を上書きしたい時に使う（省略時は設定どおりの速度）。
          // step.voice／step.pitch：答えだけ別の声（声B）で読む時に使う（録音学習の型）
          await speak(step.say, { rate: step.rate ?? settings.rate, pitch: step.pitch ?? settings.pitch, volume: settings.volume, voice: step.voice ?? settings.voice, signal });
        }
      } catch (e) {
        if (e?.name === 'AbortError') throw e;
        // 端末の読み上げそのものが使えない時は、全部の問題を無音で飛ばして「聞き終えた」にしない
        if (e?.name === 'TtsUnavailable') {
          stop('unavailable');
          endNativeService();
          emit({ ttsUnavailable: true });
          throw new DOMException('aborted', 'AbortError');
        }
        console.warn('読み上げを1つ飛ばしました', e);
        speakFailStreak += 1;
        if (speakFailStreak >= FAIL_STOP_AFTER) {
          speakFailStreak = 0;
          stop('failing');
          noteStop('failing');
          throw new DOMException('aborted', 'AbortError');
        }
        await wait(400, signal);
        spokeFailed = true;
      }
      if (!spokeFailed) speakFailStreak = 0;
    }
    // 穴埋めの「ピー」：言葉で「ピー」と読まず、本物の短い音を鳴らす
    if (step.tone) {
      // step.tone が数値ならその高さ（問題の前の合図など）、true なら穴埋めの「ピー」
      beep(1, typeof step.tone === 'number' ? step.tone : 740, 60);
      await wait(typeof step.tone === 'number' ? 350 : 450, signal);
    }
    if (step.wait) await wait(scaledMs(step.wait), signal);
    if (step.waitGap) {
      // A2：数値を渡した時は、個人の解答ペースから計算した秒数をそのまま使う
      // （設定のgapSecondsを上書きする1ステップだけの指定。既存のtrue/'cap2'と共存する）。
      const g = typeof step.waitGap === 'number'
        ? step.waitGap
        : (step.waitGap === 'cap2' ? Math.min(settings.gapSeconds, 2) : settings.gapSeconds);
      await wait(scaledMs(g * 1000), signal);
    }
    // アウトプットモード：自動タイマーでは進めず、「解答を見る」（resumeManual）が
    // 押されるまでここで待つ（止めた・スキップした時は中断扱いで即解除する）。
    if (step.waitManual) {
      if (signal.aborted) return;
      // 待っている間だけ waitingManual を立てる（声で解答の聞き取り・「解答を見る」ボタンは、
      // 実際にここで待ち始めてから動かす。以前は「答えは？思い出してみよう」を読んでいる最中から
      // 聞き取りを始め、ここへ来る前に結果が出ると解除が空振りして止まったままになり得た）
      markStep(0);
      emit({ waitingManual: true });
      await new Promise((resolve) => {
        const done = () => { manualResolve = null; resolve(); };
        manualResolve = done;
        signal.addEventListener('abort', done, { once: true });
      });
      emit({ waitingManual: false });
    }
    // 解答・解説を読み終えてから次の問題へ移るまでの間（規定の時間で自動的に次へ進む）。
    if (step.waitNextGap) await wait(scaledMs(settings.nextGapSeconds * 1000), signal);
  }
}

// ---- 止まった記録（なぜ止まったかを端末に残し、音声学習の画面で見られるようにする） ----
// 「途中で止まる」の原因が人には見えない（画面を消して聞いている）ので、理由・時刻・位置・
// 画面が消えていたかを残す。localStorage の shinkyu: キーなのでバックアップにも入る。
export const STOP_LOG_KEY = 'shinkyu:audioStopLog';
const STOP_LOG_MAX = 30;
export const STOP_REASON_LABELS = {
  user: '自分で止めた',
  button: 'イヤホン・ロック画面・通知のボタン',
  call: '電話',
  noisy: 'イヤホンが外れた',
  failing: '読み上げが続けて失敗した',
  sleep: 'スリープタイマー',
  break60: '60問の区切りの休憩',
  break5: '5分ごとの休憩',
  ear: '30分で耳を休める',
  course: '2時間コースの休憩・終わり',
  reload: '聞いている条件が変わって読み直した',
  switch: '別の読み方へ切り替えた',
  voice: '声の「止めて」',
  stall: '進まなくなったので読み直した',
  pomodoro: 'ポモドーロの休憩',
  unavailable: '端末の読み上げが使えない',
  background: '裏に回って読み上げが止められた',
  end: '最後まで聞き終えた',
  ttsReset: '読み上げが固まったので作り直して続けた（止まってはいない）',
  next: '60問を聞き終えて、次の60問へ続けた（止まってはいない）',
  track: '作った音声ファイルを再生した',
  other: 'そのほか',
};
export function loadStopLog() {
  try {
    const v = JSON.parse(localStorage.getItem(STOP_LOG_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}
export function clearStopLog() {
  try { localStorage.removeItem(STOP_LOG_KEY); } catch (e) { /* noop */ }
  emit({ stopLogSeq: (state.stopLogSeq || 0) + 1 });
}
function recordStop(reason) {
  try {
    const d = state.display;
    const entry = {
      at: Date.now(),
      reason: STOP_REASON_LABELS[reason] ? reason : 'other',
      pos: `${(d && d.qNo) || state.index + 1}`,
      hidden: typeof document !== 'undefined' && !!document.hidden,
    };
    const list = [entry, ...loadStopLog()].slice(0, STOP_LOG_MAX);
    localStorage.setItem(STOP_LOG_KEY, JSON.stringify(list));
  } catch (e) { /* noop */ }
}

// 「まず60問」を聞き終えて次の60問へ続けた時（2026-12-08・900問の確認）。直前の「最後まで聞き終えた」を
// 「続けた」に置き換え、続けて並ぶ分は1行にまとめる（以前は900問で15行の「聞き終えた」が並び、
// 30件の記録から本当に止まった理由を押し出していた）。
export function markStopAsContinued() {
  try {
    const list = loadStopLog();
    if (!list.length || list[0].reason !== 'end') return;
    const head = { ...list[0], reason: 'next', count: 1 };
    const rest = list.slice(1);
    if (rest[0] && rest[0].reason === 'next') {
      head.count = (Number(rest[0].count) || 1) + 1;
      rest.shift();
    }
    localStorage.setItem(STOP_LOG_KEY, JSON.stringify([head, ...rest]));
  } catch (e) { /* noop */ }
}

// 端末の読み上げが固まって作り直した時（speech.js の見張り）。止めずに続けるが、記録には残す
if (typeof window !== 'undefined') {
  try { window.addEventListener('shinkyu-tts-reset', () => { if (running) recordStop('ttsReset'); }); } catch (e) { /* noop */ }
}

let completedSeq = 0;
let requeued = new Set();
// 止めた理由の知らせ（電話・イヤホンが外れた・続けて読めなかった等）。seq が変わった時だけ画面が出す
let stopNoteSeq = 0;
function noteStop(reason) {
  stopNoteSeq += 1;
  emit({ stopNote: { reason, seq: stopNoteSeq } });
}
// 続けて読めなかった回数。1つの失敗は飛ばして進むが、続けて失敗する時は全部を黙って飛ばし
// 「聞き終えた」になる（＝途中で止まったように聞こえる）ので、止めて知らせる。
const FAIL_STOP_AFTER = 3;
let speakFailStreak = 0;

// トラック内で再登場：△✕にした問題を、今の位置から ahead 問あとにもう一度入れる（1問につき1回まで）。
// 画面側の束（AudioMode の plan）は変えず、エンジンが読んでいる束にだけ差し込む。
export function requeue(qid, ahead = 3) {
  if (!qid || requeued.has(qid) || !plan.length) return false;
  let src = -1;
  for (let i = Math.min(state.index, plan.length - 1); i >= 0; i -= 1) {
    if (plan[i]?.display?.q?.id === qid && !plan[i].display.reappear) { src = i; break; }
  }
  if (src < 0) return false;
  requeued.add(qid);
  const it = plan[src];
  const copy = {
    steps: [{ phase: 'keyword', say: 'もう一度出ます。' }, { wait: 300 }, ...it.steps.filter((s) => s.phase !== 'keyword' || !s.say)],
    display: { ...it.display, reappear: true, intro: undefined },
  };
  const at = Math.min(plan.length, state.index + ahead + 1);
  plan = [...plan.slice(0, at), copy, ...plan.slice(at)];
  emit({ total: plan.length });
  return true;
}

// ---- 合図と見張り ----
// 合図：再生中は1分ごとにアプリ版のサービスへ「動いている」と伝える（来ないと通知で知らせる）。
// 見張り：1つの手順が、読み終わるはずの時間を大きく過ぎても進まない時は、その問題から読み直す
// （端末の読み上げ・無音の待ちが知らせを返さないまま固まった時に、止まったままにしない）。
let heartbeat = null;
let stepStartedAt = 0;
let stepExpectMs = 0; // 0＝見張らない（自分で答えるのを待っている間など）
function clearHeartbeat() {
  if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
}
function startHeartbeat() {
  clearHeartbeat();
  nativeAudioPing();
  heartbeat = setInterval(() => {
    if (!running) return clearHeartbeat();
    nativeAudioPing();
    // ブラウザ版で裏に回っている間は、ブラウザが読み上げを止めているだけなので読み直さない
    const browserHidden = !nativeTts() && typeof document !== 'undefined' && document.hidden;
    if (!browserHidden && stepExpectMs > 0 && Date.now() - stepStartedAt > stepExpectMs + 45000) {
      stepExpectMs = 0;
      recordStop('stall');
      restartAfterJump(true, state.index);
    }
  }, 15000);
}
function markStep(expectMs) {
  stepStartedAt = Date.now();
  stepExpectMs = expectMs;
}

async function runFrom(start) {
  const controller = new AbortController();
  abort = controller;
  const signal = controller.signal;
  running = true;
  armSleep();
  startKeepAlive(); // 再開時（スキップ等）も無音キープアライブ＆通知を維持
  startHeartbeat();
  emit({ playing: true });
  try {
    let i = start;
    while (running) {
      if (i >= plan.length) {
        if (settings.loop && plan.length > 0) i = 0;
        else break;
      }
      emit({ index: i, display: plan[i]?.display || null });
      updateMediaMetadata();
      await playOne(plan[i], signal);
      // 止めた・飛ばした（中断）のではなく、最後まで読み終えた1件だけを知らせる
      // （誤答・△✕の「聞いた」印に使う。表面だけ・裏面だけの読み上げでも数えられるように）
      if (signal.aborted) break;
      completedSeq += 1;
      emit({ completedId: plan[i]?.display?.q?.id ?? null, completedSeq });
      // 1問だけリピート（settings.repeatOne）：止めるか切るまで同じ問題を読み直す
      // 範囲をくり返す（settings.repeatRange = {from, to}。束の中の位置）：範囲の中にいる間だけ、
      // 最後まで来たら範囲の最初へ戻る。⏭や問題番号バーで範囲の外へ出たら、ふつうに進む。
      const rr = settings.repeatRange;
      if (settings.repeatOne) { /* 同じ問題をもう一度 */ }
      else if (rr && i >= rr.from && i <= rr.to) i = i >= rr.to ? rr.from : i + 1;
      else i += 1;
    }
    if (!settings.loop && i >= plan.length && running) {
      stop('end');
      endNativeService();
      emit({ index: 0, phase: 'question', display: plan[0]?.display || null, started: false, finished: true, finishedBy: 'end' });
    }
  } catch (e) {
    if (e.name !== 'AbortError') {
      console.warn('audio engine error', e);
      // 想定外のエラーで止まった時は「再生中」の表示のまま黙らない（▶で続きから押し直せる状態に戻す）
      if (abort === controller) stop();
    }
  }
}

export function play() {
  if (!plan.length) return;
  // すでに読み上げ中なら何もしない。以前はロック画面・イヤホンの「再生」を再生中に押すと
  // 読み上げのループが2本同時に走り、2つの問題が重なって読まれていた。
  if (running) return;
  clearResumeTimer();
  speakFailStreak = 0;
  requestWakeLock();
  initVisibility();
  startKeepAlive();
  emit({ started: true, finished: false, backgroundStopped: false, ttsUnavailable: false });
  const start = state.index < plan.length ? state.index : 0;
  runFrom(start);
}

// タブの非表示化で止めた読み上げが知らされないまま（＝トーストを出さないまま）
// 次の開始に至った場合に備え、念のためここでも下ろしておく。
export function clearTtsUnavailable() {
  emit({ ttsUnavailable: false });
}
export function clearBackgroundStopped() {
  emit({ backgroundStopped: false });
}

// reason：なぜ止めたか（STOP_REASON_LABELS）。再生中だった時だけ「止まった記録」に残す
export function stop(reason) {
  if (reason && running) recordStop(reason);
  clearHeartbeat();
  releaseWakeLock();
  clearSleep();
  clearResumeTimer();
  stopKeepAlive();
  running = false;
  if (abort) abort.abort();
  cancelSpeech();
  cancelClonedSpeech();
  emit({ playing: false });
}

// 下部バーの✕：止めて閉じる。以前は resetToStart（最初の問題へ戻す）を使っていたため、
// ✕で閉じると聞いていた位置まで消えていた。位置はそのまま残し、「再生中の束」だけを終える。
export function close() {
  stop();
  endNativeService();
  emit({ started: false, finished: false });
}

export function toggle() {
  if (state.playing) stop('user');
  else play();
}

function clearResumeTimer() {
  if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
}
// 止めてから少し待って index の位置から読み直す。連打した時は、前の予約を取り消して
// 最後に押した位置から1本だけ読む（以前は2回目の押下で「止まっている」と判定されて
// そのまま止まる・1回目の予約が古い位置から読み始める、の両方が起きていた）。
function restartAfterJump(wasPlaying, n) {
  const resume = wasPlaying || !!resumeTimer;
  stop();
  emit({ index: n, phase: 'question', display: plan[n]?.display || null, finished: false });
  if (resume) resumeTimer = setTimeout(() => { resumeTimer = null; runFrom(state.index); }, 120);
}

export function skip(delta) {
  const n = Math.max(0, Math.min(plan.length - 1, state.index + delta));
  restartAfterJump(running, n);
}

// 問題番号のバー（スクラバー）で、任意の位置へ直接ジャンプする（skipの「相対」ではなく「絶対」版、
// 考え方は同じ：再生中なら一度止めてから、目的の位置から読み直す）。
export function seekTo(targetIndex) {
  if (!plan.length) return;
  const n = Math.max(0, Math.min(plan.length - 1, Math.round(targetIndex)));
  restartAfterJump(running, n);
}

export function resetToStart() {
  stop();
  emit({ index: 0, phase: 'question', display: plan[0]?.display || null, started: false, finished: false });
}

// 声コマンド「全部できた」等で、残りを読まずにその場で「最後まで読み終えた」状態にする
// （新規#9）。自然に最後まで読み終えた時と同じ emit にして、終了検知の効果をそのまま使う。
export function finishNow() {
  stop();
  endNativeService();
  emit({ index: 0, phase: 'question', display: plan[0]?.display || null, started: false, finished: true, finishedBy: 'now' });
}

// アウトプットモード：「✅ 解答を見る」ボタンから呼ぶ。待機中でなければ何もしない。
export function resumeManual() {
  if (manualResolve) manualResolve();
}

// スリープタイマー。以前は「再生中の時だけ」タイマーを仕掛けていたため、▶を押す直前に
// 設定する通常の流れ（togglePlay）では一度も仕掛からず、また前へ/次へで止めて読み直すたびに
// 消えていた。止める時刻を覚えておき、読み上げを始める（再開する）たびに残り時間で仕掛け直す。
export function setSleep(min) {
  clearSleep();
  sleepDeadline = min > 0 ? Date.now() + min * 60 * 1000 : 0;
  armSleep();
}

function armSleep() {
  clearSleep();
  if (!sleepDeadline || !running) return;
  const left = sleepDeadline - Date.now();
  if (left <= 0) { sleepDeadline = 0; return; }
  sleepTimer = setTimeout(() => {
    sleepDeadline = 0;
    stop('sleep');
    // 画面を消して聞いている時に、黙って止まったように聞こえないよう一言知らせる
    speak('スリープタイマーで止めました。', { rate: settings.rate, pitch: settings.pitch, volume: settings.volume, voice: settings.voice }).catch(() => {});
  }, left);
}

function clearSleep() {
  if (sleepTimer) {
    clearTimeout(sleepTimer);
    sleepTimer = null;
  }
}

async function requestWakeLock() {
  if (!settings.wakeLockEnabled) return; // バッテリーを気にする人向けにオフにできる（設定）
  if (nativeKeepAwake(true)) return; // アプリ版は端末の画面の設定で保つ
  try {
    if (typeof navigator !== 'undefined' && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener?.('release', () => {
        wakeLock = null;
      });
    }
  } catch (e) {
    /* 継続 */
  }
}
function releaseWakeLock() {
  nativeKeepAwake(false);
  try {
    wakeLock?.release();
  } catch (e) {
    /* noop */
  }
  wakeLock = null;
}
let hiddenAt = 0;
function initVisibility() {
  if (visInit || typeof document === 'undefined') return;
  visInit = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    // ここから visible に戻った直後
    if (running) requestWakeLock();
    // 他のアプリへ切り替えた・画面を見ていなかった間（1.2秒を超える離脱）は、
    // ブラウザ側の都合（Web Speech APIがタブのバックグラウンド化で読み上げを
    // 止めてしまう既知の制約、speech.js のヘッダーコメント参照）で
    // 読み上げが止まったまま戻ってくることがある。
    // 【2026-11-12】以前はここで自動的に runFrom() を呼び直していたが、
    // ユーザー報告で改善が見られなかった——`visibilitychange` ハンドラの呼び出しには
    // 直接のユーザー操作（クリック等のuser activation）が伴わないため、バックグラウンド化で
    // 一度止まった speechSynthesis を非ジェスチャー文脈から再開しようとしても、
    // ブラウザによっては音が出ないまま静かに失敗する可能性がある（確証は無いが、
    // 自動再開が効かないという報告と矛盾しない）。**止まったことを偽って
    // 「再生中のまま」に見せかけない**——`stop()`で状態を正直に「一時停止」へ戻し、
    // 今の位置（`state.index`）はそのまま保つ。実際に音を鳴らすのは、
    // ユーザーが▶を押す（＝正真正銘のユーザー操作）時のことにする。
    // アプリ版は端末の読み上げ（裏でも止まらない）で読んでいるので止めない。止めると、画面を
    // つけるたびに聞いていた音声が一時停止になってしまう。
    if (running && state.playing && hiddenAt && Date.now() - hiddenAt > 1200 && !nativeTts()) {
      recoverFromBackground();
    }
    hiddenAt = 0;
  });
}

function recoverFromBackground() {
  stop();
  emit({ backgroundStopped: true });
}

// React 用フック
export function useAudioEngine() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
