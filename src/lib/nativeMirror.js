// アプリ版（Android の WebView）で、音声学習の「続きから」と再生履歴を閉じても失わないための控え
// （2026-11-27・ユーザー指定「再生してる途中経過が記録に残りアプリを開いたら再開できるように」）。
//
// WebView の localStorage は書いてから少し経ってからファイルへ書き出すので、OS がアプリを
// 急に終わらせる（裏に回したまま回収される・スワイプで閉じる）と、直前の位置が残らないことがある。
// 端末の SharedPreferences（android/ の NativePrefsPlugin.kt、commit＝その場でファイルへ書く）にも
// 同じ値を残し、起動時に新しい方を localStorage へ戻す。ブラウザ版では何もしない。
// @capacitor/core は import しない（nativeBridge.js と同じく window.Capacitor だけを見る）。

export const MIRRORED_KEYS = ['shinkyu:audioProgressSync', 'shinkyu:audioPlayHistory'];

function prefs() {
  try {
    if (typeof window === 'undefined') return null;
    const cap = window.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
    return cap.Plugins?.NativePrefs || null;
  } catch {
    return null;
  }
}

// 値の新しさ（純関数）：オブジェクトは at、配列は中の at のいちばん新しいもの。読めなければ0。
export function stampOf(raw) {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(v)) return v.reduce((m, e) => Math.max(m, Number(e?.at) || 0), 0);
    if (v && typeof v === 'object') return Number(v.at) || 0;
  } catch { /* noop */ }
  return 0;
}

// 2つのうち新しい方の文字列（純関数）。片方しか無ければそれ。
export function pickNewerRaw(local, native) {
  if (!native) return local || null;
  if (!local) return native;
  return stampOf(native) > stampOf(local) ? native : local;
}

// 端末への書き込みはまとめる（2026-12-08）。
// Capacitor はすべてのプラグインの呼び出しを1本の作業スレッドで順に処理するので、1問ごとに
// 大きな再生履歴（数万字）を commit していると、その後ろに並んだ読み上げ（NativeTts）の呼び出しが
// 待たされ、長く聞くほど問題の切れ目で止まったように聞こえることがあった。
// 同じキーは最後の値だけを MIRROR_DELAY_MS ごとにまとめて書き、同じ値は書き直さない。
// 裏に回る時・閉じる時はすぐ書く（急に閉じても残すという目的は変えない）。消す時は今までどおりすぐ。
export const MIRROR_DELAY_MS = 4000;
// 大きな値（再生履歴が長い束をいくつも抱えた時など、数十万字になる）はさらに間を空ける（2026-12-08・900問の確認）。
// 端末の SharedPreferences は commit のたびにファイル全体を書き直すので、大きな値を4秒ごとに書くと、
// その間ずっと読み上げの呼び出しが後ろで待たされる。位置は小さい「続きから」の控えが4秒ごとに残るので、
// 大きい方は30秒ごとでも、裏に回る時・閉じる時にはすぐ書かれる。
export const MIRROR_LARGE_CHARS = 60000;
export const MIRROR_LARGE_DELAY_MS = 30000;
export function mirrorDelayFor(raw) {
  return String(raw ?? '').length > MIRROR_LARGE_CHARS ? MIRROR_LARGE_DELAY_MS : MIRROR_DELAY_MS;
}
const pending = new Map();
const lastWritten = new Map();
const timers = new Map();
let listening = false;

function writeNow(p, key, raw) {
  try {
    const r = raw == null ? p.remove({ key }) : p.set({ key, value: String(raw) });
    Promise.resolve(r).catch(() => {});
    lastWritten.set(key, raw == null ? null : String(raw));
  } catch { /* 書けなくても再生は続ける */ }
}

function flushKey(key) {
  const t = timers.get(key);
  if (t) { clearTimeout(t); timers.delete(key); }
  if (!pending.has(key)) return;
  const raw = pending.get(key);
  pending.delete(key);
  const p = prefs();
  if (p) writeNow(p, key, raw);
}

export function flushNativeMirror() {
  for (const key of [...pending.keys(), ...timers.keys()]) flushKey(key);
}

function listen() {
  if (listening || typeof document === 'undefined') return;
  listening = true;
  try {
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushNativeMirror(); });
    window.addEventListener('pagehide', flushNativeMirror);
  } catch { /* noop */ }
}

export function mirrorToNative(key, raw) {
  const p = prefs();
  if (!p) return;
  if (raw == null) {
    pending.delete(key);
    const t = timers.get(key); if (t) { clearTimeout(t); timers.delete(key); }
    writeNow(p, key, null); return;
  }
  const v = String(raw);
  if (lastWritten.get(key) === v && !pending.has(key)) return;
  pending.set(key, v);
  listen();
  if (!timers.has(key)) timers.set(key, setTimeout(() => flushKey(key), mirrorDelayFor(v)));
}

// 起動時に一度だけ：端末の控えの方が新しければ localStorage へ戻す。最大 ms だけ待つ（起動を止めない）。
export async function restoreFromNative(ms = 1200) {
  const p = prefs();
  if (!p || typeof localStorage === 'undefined') return 0;
  const work = (async () => {
    let restored = 0;
    for (const key of MIRRORED_KEYS) {
      try {
        const r = await p.get({ key });
        const native = r && typeof r.value === 'string' ? r.value : null;
        const local = localStorage.getItem(key);
        const pick = pickNewerRaw(local, native);
        if (pick && pick !== local) { localStorage.setItem(key, pick); restored++; }
      } catch { /* noop */ }
    }
    return restored;
  })();
  return Promise.race([work, new Promise((res) => setTimeout(() => res(0), ms))]);
}
