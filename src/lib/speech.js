// Web Speech API（speechSynthesis）による音声読み上げのラッパー
//
// アプリを開いた状態での再生を前提とする（画面OFF時の継続再生は非対応）。
// ファイル書き出しは行わず、アプリ内での再生のみ。

import { synthesizeSpeech } from './voiceClone.js';
import { isAudioPlaying } from './runtimeFlags.js';

// アプリ版（Android の WebView）には speechSynthesis が無い。その時は Android 本体の
// 読み上げ（android/ の NativeTtsPlugin.kt）を使う。@capacitor/core は import しない
// （nativeBridge.js と同じく、実行時の window.Capacitor だけを見る）。
export function nativeTts() {
  try {
    if (typeof window === 'undefined') return null;
    const cap = window.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
    return cap.Plugins?.NativeTts || null;
  } catch (e) {
    return null;
  }
}

function hasWebSpeech() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function isSpeechSupported() {
  return !!nativeTts() || hasWebSpeech();
}

// 端末の読み上げ（アプリ版）で日本語が読めない時の理由。読める・ブラウザ版なら null。
export async function nativeTtsProblem() {
  const p = nativeTts();
  if (!p || typeof p.isAvailable !== 'function') return null;
  try {
    const r = await p.isAvailable({});
    return r?.available ? null : r?.error || '端末の読み上げを使えません';
  } catch (e) {
    return e?.message || '端末の読み上げを使えません';
  }
}

// 端末の読み上げの設定を開く（アプリ版だけ）
export async function openNativeTtsSettings() {
  const p = nativeTts();
  if (!p || typeof p.openSettings !== 'function') return false;
  try { await p.openSettings({}); return true; } catch (e) { return false; }
}

// 利用可能な音声一覧を取得（日本語を優先して返す）。アプリ版は端末の読み上げの声を使うので空。
export function getVoices() {
  if (nativeTts() || !hasWebSpeech()) return [];
  return window.speechSynthesis.getVoices();
}

// 音声リストは非同期で読み込まれることがあるため、準備完了を待つ
export function loadVoices() {
  return new Promise((resolve) => {
    if (nativeTts() || !hasWebSpeech()) return resolve([]);
    const existing = window.speechSynthesis.getVoices();
    if (existing.length > 0) return resolve(existing);
    const handler = () => {
      resolve(window.speechSynthesis.getVoices());
      window.speechSynthesis.removeEventListener('voiceschanged', handler);
    };
    window.speechSynthesis.addEventListener('voiceschanged', handler);
    // フォールバック（voiceschanged が発火しない環境向け）
    setTimeout(() => resolve(window.speechSynthesis.getVoices()), 1000);
  });
}

// 読み上げ中の utterance を参照し続ける（参照が切れると Chrome がガベージコレクションで捨て、
// onend が二度と来ないまま再生が途中で止まることがある＝よく知られた不具合）。
const liveUtterances = new Set();

// 長い文を句点・読点で区切る（Chrome は1つの発話が長いと15秒前後で黙って打ち切ることがある）。
export const SPEECH_CHUNK_MAX = 120;
export const NATIVE_CHUNK_MAX = 600;
export function splitForSpeech(text, max = SPEECH_CHUNK_MAX) {
  const t = String(text || '').trim();
  if (!t) return [];
  if (t.length <= max) return [t];
  // 区切り記号のあとで切る（古い Safari が読めない後読みの正規表現は使わない）
  const parts = [];
  let cur = '';
  for (const ch of t) {
    cur += ch;
    if ('。．！？!?\n'.includes(ch)) { parts.push(cur); cur = ''; }
  }
  if (cur) parts.push(cur);
  const out = [];
  let buf = '';
  const push = (x) => { if (x.trim()) out.push(x.trim()); };
  for (const p of parts) {
    if (p.length > max) {
      push(buf); buf = '';
      // 句点の無い長い文は読点で、それでも長ければ文字数で切る
      let rest = p;
      while (rest.length > max) {
        const cut = rest.lastIndexOf('、', max);
        const at = cut > max * 0.4 ? cut + 1 : max;
        push(rest.slice(0, at));
        rest = rest.slice(at);
      }
      buf = rest;
    } else if ((buf + p).length > max) {
      push(buf); buf = p;
    } else buf += p;
  }
  push(buf);
  return out;
}

// アプリ版：Android 本体の読み上げで1つの文を読む。止められたら 'canceled' を返す。
function speakOneNative(p, text, { rate, pitch, volume, signal }) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, arg) => {
      if (done) return;
      done = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      fn(arg);
    };
    const onAbort = () => {
      try { p.stop({}); } catch (e) { /* noop */ }
      finish(reject, new DOMException('aborted', 'AbortError'));
    };
    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort);
    }
    // 見張り：端末の読み上げが終わりの知らせを返さないまま止まった時、黙って止まり続けない。
    // 以前は読み終わるはずの時間の2倍（短い文でも約1分半）待っていて、その間は止まって聞こえた。
    // 時間が過ぎたら読み上げエンジンを作り直してから次へ進む（固まったエンジンのまま次を並べない）。
    const expectMs = (text.length * 300) / Math.max(0.3, rate || 1) + 12000;
    const watch = setTimeout(() => {
      if (done) return;
      try { p.stop({}); } catch (e) { /* noop */ }
      try { if (typeof p.reset === 'function') p.reset({}); } catch (e) { /* noop */ }
      // 止まらずに続けるが、起きたことは「止まった記録」に残す（audioEngine.js が受ける）
      try { window.dispatchEvent(new Event('shinkyu-tts-reset')); } catch (e) { /* noop */ }
      finish(resolve);
    }, expectMs);
    Promise.resolve(p.speak({ text, rate, pitch, volume: Math.max(0, Math.min(1, volume)) }))
      .then((r) => { clearTimeout(watch); finish(resolve, r?.canceled ? 'canceled' : undefined); })
      .catch((e) => {
        clearTimeout(watch);
        const err = new Error(e?.message || '読み上げに失敗しました');
        // 端末の読み上げそのものが使えない（日本語の音声データが無い等）。1問ずつ飛ばし続けないよう、呼び出し側で止める
        if (e?.code === 'unavailable') err.name = 'TtsUnavailable';
        finish(reject, err);
      });
  });
}

// 1つの発話を読み上げる（内部用）。onend が来ないまま止まった時の見張りつき。
// 読み上げの速さの範囲（設定画面・プレーヤー・音声学習で共用する単一の正）。
export const MIN_SPEECH_RATE = 0.5;
export const MAX_SPEECH_RATE = 4;
export function clampSpeechRate(r) {
  const n = Number(r);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(Math.max(MIN_SPEECH_RATE, Math.min(MAX_SPEECH_RATE, n)) * 100) / 100;
}
// ブラウザのネットの声（Chrome の Google の声など）は2倍を超える速さで失敗することがある。
// 一度でも失敗したら、この起動の間は2倍までに抑えて読み直す（黙って全部飛ばさない）。
let browserRateCap = null;
let browserRateCapVoice = null;
export function browserSpeechRateCapped() { return browserRateCap; }
// 実際に読んでいる速さ（2倍に抑えている時は2倍）。所要時間の目安・ペースの記録に使う
export function actualSpeechRate(r) {
  const v = clampSpeechRate(r);
  return nativeTts() || !browserRateCap ? v : Math.min(v, browserRateCap);
}
// この声を2倍に抑えているか（抑えたのが別の声なら null）
export function speechRateCapFor(voice) {
  if (!browserRateCap || nativeTts()) return null;
  const k = voice ? (voice.voiceURI || voice.name || '') : '';
  return browserRateCapVoice === k ? browserRateCap : null;
}
// 声を変えたら抑えを外す（別の声なら2倍を超えて読めることがある）
export function resetBrowserSpeechRateCap() { browserRateCap = null; browserRateCapVoice = null; }

function speakOne(text, opts) {
  const p = nativeTts();
  if (p) return speakOneNative(p, text, { ...opts, rate: clampSpeechRate(opts.rate) });
  const want = clampSpeechRate(opts.rate);
  const voiceKey = opts.voice ? (opts.voice.voiceURI || opts.voice.name || '') : '';
  // 抑えたあとに別の声で読むなら、抑えを外して試す
  if (browserRateCap && browserRateCapVoice !== voiceKey) browserRateCap = null;
  const rate = browserRateCap ? Math.min(want, browserRateCap) : want;
  return speakOneBrowser(text, { ...opts, rate }).catch((e) => {
    // 自動再生の許可が無い（not-allowed）などは速さのせいではないので抑えない
    if (rate > 2 && e && e.name !== 'AbortError' && !/not-allowed|audio-busy/.test(e.message || '')) {
      browserRateCap = 2;
      browserRateCapVoice = voiceKey;
      try { window.dispatchEvent(new Event('shinkyu-speech-rate-capped')); } catch (err) { /* noop */ }
      return speakOneBrowser(text, { ...opts, rate: 2 });
    }
    throw e;
  });
}

function speakOneBrowser(text, { rate, pitch, volume, voice, signal }) {
  return new Promise((resolve, reject) => {
    const synth = window.speechSynthesis;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    u.rate = rate;
    u.pitch = pitch;
    u.volume = Math.max(0, Math.min(1, volume));
    if (voice) u.voice = voice;
    liveUtterances.add(u);

    let done = false;
    let watch = null;
    const finish = (fn, arg) => {
      if (done) return;
      done = true;
      liveUtterances.delete(u);
      if (watch) clearInterval(watch);
      if (signal) signal.removeEventListener('abort', onAbort);
      fn(arg);
    };
    const onAbort = () => {
      synth.cancel();
      finish(reject, new DOMException('aborted', 'AbortError'));
    };

    u.onend = () => finish(resolve);
    u.onerror = (e) => {
      // cancel による中断は正常終了として扱う
      // （長い文の続きの区切りは読まない：resolve に 'canceled' を返して speak() に知らせる）
      if (e.error === 'canceled' || e.error === 'interrupted') return finish(resolve, 'canceled');
      finish(reject, new Error('音声再生エラー: ' + e.error));
    };

    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort);
    }

    // 見張り：読み終わるはずの時間（1文字あたり約0.3秒÷速度＋余裕）を過ぎても終わりの知らせが
    // 来ず、しかも実際にはもう何も話していなければ、終わったものとして次へ進む（黙って止まらない）。
    const expectMs = (text.length * 300) / Math.max(0.3, rate || 1) + 6000;
    // 前の読み上げの後ろに並んでいる間は数えない（話し始めた時から数える）。並んで待つだけで
    // 「長すぎる」と判断して列ごと消してしまわないように。
    let startedAt = Date.now();
    u.onstart = () => { startedAt = Date.now(); };
    watch = setInterval(() => {
      if (Date.now() - startedAt < expectMs) return;
      // 画面を消している・裏に回っている間は判断しない（ブラウザが読み上げを止めているだけのことが
      // 多く、ここで「終わった」とすると聞いていない問題を次々に飛ばしてしまう）
      if (typeof document !== 'undefined' && document.hidden) return;
      if (!synth.speaking && !synth.pending) finish(resolve);
      else if (Date.now() - startedAt > expectMs * 3) { synth.cancel(); finish(resolve); }
    }, 1000);

    if (synth.paused) synth.resume(); // 一時停止のまま固まっている時は戻してから話す
    synth.speak(u);
  });
}

// 1つのテキストを読み上げる Promise を返す。長い文は区切って順に読む。
export async function speak(text, { rate = 1, pitch = 1, volume = 1, voice = null, signal } = {}) {
  if (!isSpeechSupported()) throw new Error('speechSynthesis 未対応');
  if (!text || !text.trim()) return;
  // 端末の読み上げ（アプリ版）は長い文でも途中で打ち切らないので、大きめに区切る（区切りの間の小さな途切れを減らす）
  // 速く読む時は1回に読む量を増やす（区切りの小さな途切れが速さのぶん目立つため）。
  // 120字は等速で約15秒ぶん。ブラウザが長い発話を途中で切る時間はおおむね変わらないので、速さに比例させる。
  const browserMax = Math.round(SPEECH_CHUNK_MAX * Math.max(1, Math.min(3, clampSpeechRate(rate))));
  for (const chunk of splitForSpeech(text, nativeTts() ? NATIVE_CHUNK_MAX : browserMax)) {
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const r = await speakOne(chunk, { rate, pitch, volume, voice, signal });
    // 止められた（cancelSpeech・別の読み上げに割り込まれた）時は、残りの区切りを読まない。
    // 以前は区切りごとに続きを話してしまい、止めたはずの長い解説が鳴り続けていた。
    if (r === 'canceled') return;
  }
}

// ---- アプリ版：1問ぶんをまとめて端末の読み上げに並べる（2026-12-08・バックグラウンドで止まる対策） ----
// これまでは「読む→終わりの知らせ→次を頼む」を1つずつくり返していたので、区切りごとに WebView の JS が
// 起きる必要があった。画面を消している間は JS が遅れて起きる・しばらく起きないことがあり、その間は
// 区切りの所で黙ってしまう（＝途中で止まったように聞こえる）。1問ぶん（問題・間・正解・解説・次までの間）を
// 先にまとめて並べておけば、JS が遅れても端末の読み上げが最後まで読み続ける。
// ops：[{ say, rate, pitch, volume } | { silenceMs }]。onOpDone(i) はその op を読み終えた時（画面の切り替え用）。
// 戻り値：{ failed: 失敗した数, reset: 固まって作り直したか }。
export function canBatchNative() {
  const p = nativeTts();
  return !!(p && typeof p.speak === 'function' && typeof p.silence === 'function');
}
export const BATCH_SPEAK_SLACK_MS = 12000;
export const BATCH_SILENCE_SLACK_MS = 6000;
export function expectedOpMs(op) {
  if (op.silenceMs != null) return op.silenceMs + BATCH_SILENCE_SLACK_MS;
  return (String(op.say || '').length * 300) / Math.max(0.3, op.rate || 1) + BATCH_SPEAK_SLACK_MS;
}
// 長い文を区切った ops にする（純関数）
export function expandBatchOps(ops) {
  const out = [];
  (ops || []).forEach((op, i) => {
    if (!op) return;
    if (op.silenceMs != null) {
      const ms = Math.round(op.silenceMs);
      if (ms > 0) out.push({ silenceMs: Math.min(ms, 120000), src: i });
      return;
    }
    const t = String(op.say || '').trim();
    if (!t) return;
    splitForSpeech(t, NATIVE_CHUNK_MAX).forEach((chunk) => out.push({ ...op, say: chunk, src: i }));
  });
  return out;
}
export async function playNativeBatch(ops, { signal, onOpDone, onSpeakResult } = {}) {
  const p = nativeTts();
  const list = expandBatchOps(ops);
  const result = { failed: 0, reset: false };
  if (!p || list.length === 0) return result;
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  let aborted = false;
  const onAbort = () => { aborted = true; try { p.stop({}); } catch (e) { /* noop */ } };
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  // 先に全部を並べる（Capacitor は呼び出しを順に処理するので、並べた順に読まれる）
  const issue = (op) => {
    try {
      const r = op.silenceMs != null
        ? p.silence({ ms: op.silenceMs })
        : p.speak({ text: op.say, rate: clampSpeechRate(op.rate), pitch: op.pitch ?? 1, volume: Math.max(0, Math.min(1, op.volume ?? 1)) });
      return Promise.resolve(r).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }));
    } catch (e) {
      return Promise.resolve({ ok: false, e });
    }
  };
  let promises = list.map(issue);
  let reissued = false;
  try {
    for (let k = 0; k < list.length; k++) {
      // 見張り：この1つが読み終わるはずの時間を過ぎても返ってこない時は、固まったとみなして
      // エンジンを作り直し、残りを並べ直す（1回だけ）。それでも駄目なら、この問題の残りは飛ばす。
      let watch = null;
      const timeout = new Promise((res) => { watch = setTimeout(() => res({ timeout: true }), expectedOpMs(list[k])); });
      const r = await Promise.race([promises[k], timeout]);
      clearTimeout(watch);
      if (aborted || signal?.aborted) throw new DOMException('aborted', 'AbortError');
      const canceled = r.ok && r.v && r.v.canceled;
      if (r.timeout || canceled) {
        // 端末側で止められた（固まった・ほかの読み上げに割り込まれた）。残りを一度だけ並べ直す
        // 並んでいる残りは一度捨ててから並べ直す（捨てずに並べると、同じ文が2回読まれる）
        try { p.stop({}); } catch (e) { /* noop */ }
        if (r.timeout) {
          result.reset = true;
          try { if (typeof p.reset === 'function') p.reset({}); } catch (e) { /* noop */ }
          try { window.dispatchEvent(new Event('shinkyu-tts-reset')); } catch (e) { /* noop */ }
        }
        if (reissued) break;
        reissued = true;
        // 止めたあとに返ってくる前の分を待たないよう、少し置いてから並べ直す
        await waitTimer(150, signal);
        const rest = list.slice(r.timeout ? k + 1 : k);
        const restPromises = rest.map(issue);
        promises = [...promises.slice(0, list.length - rest.length), ...restPromises];
        if (!r.timeout) { k -= 1; continue; }
        if (k === list.length - 1 || list[k + 1].src !== list[k].src) onOpDone?.(list[k].src);
        continue;
      }
      if (!r.ok) {
        if (r.e?.code === 'unavailable') {
          const err = new Error(r.e?.message || '読み上げを使えません');
          err.name = 'TtsUnavailable';
          try { p.stop({}); } catch (e) { /* noop */ }
          throw err;
        }
        result.failed += 1;
      }
      // 読む op の成否を1つずつ知らせる（続けて何回失敗したかを数えるため。無音は数えない）
      if (list[k].silenceMs == null) onSpeakResult?.(!!r.ok);
      // 長い文を区切った時は、最後の区切りを読み終えた時だけ知らせる
      if (k === list.length - 1 || list[k + 1].src !== list[k].src) onOpDone?.(list[k].src);
    }
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
  }
  return result;
}

// 画面の部品（問題を切り替えた・カードを離れた等）が「自分の読み上げ」を止めたい時に使う。
// 音声学習が再生中（下部バーで聞きながら一問一答などを使っている時）は止めない——以前は問題を
// 移るたびに音声学習の読み上げまで切れていた（アプリ版は端末の読み上げが1本なのでとくに目立つ）。
export function cancelSpeechUnlessAudioPlaying() {
  if (isAudioPlaying()) return;
  cancelSpeech();
}

export function cancelSpeech() {
  const p = nativeTts();
  if (p) {
    try { p.stop({}); } catch (e) { /* noop */ }
    return;
  }
  if (hasWebSpeech()) window.speechSynthesis.cancel();
}
// アプリ版の端末の読み上げには一時停止が無いので、止める（続きは呼び出し側が読み直す）
export function pauseSpeech() {
  if (nativeTts()) return cancelSpeech();
  if (hasWebSpeech()) window.speechSynthesis.pause();
}
export function resumeSpeech() {
  if (nativeTts()) return;
  if (hasWebSpeech()) window.speechSynthesis.resume();
}

// ---- ボイスクローン（BYOK・ElevenLabs）による読み上げ ----
// speak() と同じ Promise 契約（正常終了で resolve、abort で AbortError reject）に揃える。
let cloneAudioEl = null;
function ensureCloneAudioEl() {
  if (cloneAudioEl || typeof document === 'undefined') return cloneAudioEl;
  cloneAudioEl = document.createElement('audio');
  cloneAudioEl.style.display = 'none';
  document.body.appendChild(cloneAudioEl);
  return cloneAudioEl;
}

export async function speakCloned(text, { apiKey, voiceId, modelId, signal, rate = 1 } = {}) {
  if (!text || !text.trim()) return;
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  const blob = await synthesizeSpeech({ apiKey, voiceId, text, modelId });
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  const audio = ensureCloneAudioEl();
  if (!audio) return; // document が無い環境（テスト等）では何もしない
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    let done = false;
    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      URL.revokeObjectURL(url);
    };
    const finish = (fn, arg) => {
      if (done) return;
      done = true;
      cleanup();
      fn(arg);
    };
    const onEnded = () => finish(resolve);
    const onError = () => finish(reject, new Error('クローン音声の再生に失敗しました'));
    const onAbort = () => {
      audio.pause();
      finish(reject, new DOMException('aborted', 'AbortError'));
    };
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort);
    }
    audio.src = url;
    // 速さの設定をクローン音声にも効かせる（以前は速さを変えても等速のままだった）
    try { audio.playbackRate = clampSpeechRate(rate); audio.preservesPitch = true; } catch (e) { /* noop */ }
    audio.play().catch((e) => finish(reject, e));
  });
}

export function cancelClonedSpeech() {
  try {
    cloneAudioEl?.pause();
  } catch (e) {
    /* noop */
  }
}

// 中断可能な待機（音声の「間」に使用）。
// アプリ版は端末の読み上げの列の中で無音を取る（画面を消している間に WebView の setTimeout が
// 間引かれて、間が何十秒にも延びるのを防ぐ）。途中で読み上げが止められた（ポモドーロの
// カウントダウン等）時は、残りの時間だけふつうに待つ。
export function wait(ms, signal) {
  const p = nativeTts();
  if (p && typeof p.silence === 'function' && ms >= 200) return waitNative(p, ms, signal);
  return waitTimer(ms, signal);
}

function waitNative(p, ms, signal, tries = 0) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(new DOMException('aborted', 'AbortError'));
    const start = Date.now();
    let done = false;
    let watch = null;
    const onAbort = () => {
      clearTimeout(watch);
      if (done) return;
      done = true;
      try { p.stop({}); } catch (e) { /* noop */ }
      reject(new DOMException('aborted', 'AbortError'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    // 見張り：端末の読み上げが無音の終わりを知らせないまま止まった時（エンジンが切られた等）、
    // 間のあとも待ち続けて再生ごと止まらないよう、決めた時間＋5秒で先へ進む
    watch = setTimeout(() => fallback(), ms + 5000);
    const fallback = () => {
      clearTimeout(watch);
      if (done) return;
      done = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      const left = ms - (Date.now() - start);
      if (left <= 50) resolve();
      // 残りもできるだけ端末の読み上げの列で数える（WebView のタイマーは画面を消している間に
      // 間引かれ、間が何十秒にも延びて止まったように聞こえるため）。2回まで。
      else if (left >= 200 && tries < 2) waitNative(p, left, signal, tries + 1).then(resolve, reject);
      else waitTimer(left, signal).then(resolve, reject);
    };
    Promise.resolve(p.silence({ ms }))
      .then((r) => {
        if (r?.canceled) return fallback();
        clearTimeout(watch);
        if (done) return;
        done = true;
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      })
      .catch(fallback);
  });
}

function waitTimer(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(new DOMException('aborted', 'AbortError'));
    const t = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(t);
          reject(new DOMException('aborted', 'AbortError'));
        },
        { once: true }
      );
    }
  });
}
