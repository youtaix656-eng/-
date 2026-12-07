// Capacitorでネイティブ（Android）にラップした時だけ使う橋渡し。
//
// 「外部ランタイム依存なし」は変えない——このファイルは @capacitor/core を
// importしない（ビルド時の依存＝devDependenciesに追加しただけで、Webアプリの
// 実行時バンドルからは一切importしていない）。Capacitorのネイティブ実行環境は
// 実行時に `window.Capacitor` というグローバルを自動で用意するので、それが
// 無ければ（＝通常のブラウザ・PWAとして開いている圧倒的多数のユーザー）
// すべての関数が静かに何もしないだけで終わる。
//
// 音声学習×連結学習（src/lib/audioEngine.js）の再生中・画面ロック時・
// バックグラウンド時に、Androidのネイティブ側でフォアグラウンドサービスを
// 起動しておくことで、OSにプロセスを凍結・停止されにくくする（android/の
// BackgroundAudioService.kt／BackgroundAudioPlugin.kt）。曲や問題の内容は
// 一切ここへ渡さない——渡すのは通知に出す見出し（title/body）と再生中かどうか
// （playing）だけ。
//
// 【未検証】このファイルが呼び出すネイティブ側（android/）は、このセッションの
// 実行環境にAndroid SDKが無く、Gradleビルド・実機確認のいずれも行えていない
// （CLAUDE.md参照）。プレーンなWeb版（圧倒的多数のユーザー）の動作には
// 一切影響しない設計だが、Capacitorでビルドしたネイティブ版での実際の挙動は
// ユーザー自身のAndroid Studio環境での確認が必要。

function plugin() {
  try {
    if (typeof window === 'undefined') return null;
    const cap = window.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
    return cap.Plugins?.BackgroundAudio || null;
  } catch (e) {
    return null;
  }
}

export function isNativeApp() {
  return plugin() != null;
}

// フォアグラウンドサービス（端末にアプリを止められにくくする）を使う持ち主。
// 音声学習（'audio'）とポモドーロ（'pomo'）が同じサービスを共用するので、
// 片方が終わっただけでサービスごと止めない（止めると、もう片方が裏で止まる）。
const keepOwners = new Map(); // owner -> { title, body }

function startWith(p, { title, body, playing }) {
  try {
    const opt = { title: title || '鍼灸国試対策', body: body || '' };
    if (playing === false) opt.playing = false; // 音の出口（オーディオフォーカス）を取らない
    p.start(opt);
  } catch (e) {
    /* noop */
  }
}

// 'audio' 以外の持ち主（ポモドーロ）が、裏でも動き続けたい間だけ呼ぶ。
export function nativeKeepAliveSet(owner, { title, body } = {}) {
  const p = plugin();
  if (!p) return;
  const had = keepOwners.has(owner);
  keepOwners.set(owner, { title, body });
  // 音声学習が鳴っている間は、通知の見出しは音声学習のままにする
  if (keepOwners.has('audio') && owner !== 'audio') return;
  if (!had) startWith(p, { title, body, playing: false });
  else {
    try { p.update({ title: title || '鍼灸国試対策', body: body || '', playing: false }); } catch (e) { /* noop */ }
  }
}

export function nativeKeepAliveClear(owner) {
  const p = plugin();
  if (!p) return;
  if (!keepOwners.delete(owner)) return;
  if (keepOwners.size === 0) {
    try { p.stop(); } catch (e) { /* noop */ }
    return;
  }
  // まだ使っている持ち主がいれば、サービスは残してその見出しに戻す
  if (!keepOwners.has('audio')) {
    const rest = keepOwners.values().next().value;
    try { p.update({ title: rest.title || '鍼灸国試対策', body: rest.body || '', playing: false }); } catch (e) { /* noop */ }
  }
}

export function nativeAudioStart({ title, body } = {}) {
  const p = plugin();
  if (!p) return;
  keepOwners.set('audio', { title, body });
  startWith(p, { title: title || '鍼灸国試対策', body: body || '音声学習を再生中' });
}

export function nativeAudioUpdate({ title, body, playing } = {}) {
  const p = plugin();
  if (!p) return;
  if (keepOwners.size > 0 && !keepOwners.has('audio')) return; // 音声学習が使っていない時は書き換えない
  try {
    p.update({ title: title || '鍼灸国試対策', body: body || '', playing: playing !== false });
  } catch (e) {
    /* noop */
  }
}

// 読み上げの画面（JS）が動いている合図（来ないとサービスが「止まっているかも」と通知で知らせる）
export function nativeAudioPing() {
  const p = plugin();
  if (!p || typeof p.ping !== 'function' || !keepOwners.has('audio')) return;
  try { p.ping({}); } catch (e) { /* noop */ }
}

export function nativeAudioStop() {
  const p = plugin();
  if (!p) return;
  if (keepOwners.size === 0 || (keepOwners.size === 1 && keepOwners.has('audio'))) {
    keepOwners.delete('audio');
    try { p.stop(); } catch (e) { /* noop */ }
    return;
  }
  nativeKeepAliveClear('audio');
}

// 画面を消さないようにする（アプリ版）。WebView の navigator.wakeLock は使えない端末があるので、
// 端末の画面の設定（FLAG_KEEP_SCREEN_ON）で代える。戻り値：アプリ版で渡せたら true。
export function nativeKeepAwake(on) {
  const p = plugin();
  if (!p || typeof p.keepAwake !== 'function') return false;
  try {
    Promise.resolve(p.keepAwake({ on: !!on })).catch(() => {});
    return true;
  } catch (e) {
    return false;
  }
}

// 束を聞き終えた等を、ふつうの通知で1回知らせる（アプリ版だけ。WebView には Notification API が無い）。
export function nativeNotifyDone({ title, body } = {}) {
  const p = plugin();
  if (!p || typeof p.notifyDone !== 'function') return false;
  try {
    Promise.resolve(p.notifyDone({ title: title || '音声学習', body: body || '' })).catch(() => {});
    return true;
  } catch (e) {
    return false;
  }
}

// 通知のボタン（前へ/再生・一時停止/次へ）が押された時にネイティブ側（Androidの
// BackgroundAudioPlugin.kt）から送られてくるイベントを受け取る。
// handler は ({action}) => void（actionは 'playPause' | 'next' | 'prev'）。
// 戻り値は購読解除関数（プラグインが無い＝通常のWeb版では何もしない関数を返す）。
export function onNativeAudioControl(handler) {
  const p = plugin();
  if (!p || typeof p.addListener !== 'function') return () => {};
  try {
    const handle = p.addListener('controlAction', (data) => {
      try {
        handler(data);
      } catch (e) {
        /* noop */
      }
    });
    return () => {
      try {
        handle.remove?.();
      } catch (e) {
        /* noop */
      }
    };
  } catch (e) {
    return () => {};
  }
}

// 画面の中身のプロセスが端末に止められて作り直したか（一度だけ true。MainActivity.java が印を付ける）
export async function nativeTakeRecovered() {
  const p = plugin();
  if (!p || typeof p.takeRecovered !== 'function') return false;
  try {
    const r = await p.takeRecovered({});
    return !!r?.recovered;
  } catch (e) {
    return false;
  }
}

// ── ファイルの書き出し（アプリ版だけ） ──────────────────────────────
// Android の WebView は <a download> でファイルを保存しない（押しても何も起きない）ので、
// アプリ版ではネイティブ側（android/ の BackupFilePlugin.kt）に代わりに書かせる。
function filePlugin() {
  try {
    if (typeof window === 'undefined') return null;
    const cap = window.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
    return cap.Plugins?.BackupFile || null;
  } catch (e) {
    return null;
  }
}

export function canNativeSaveFile() {
  return filePlugin() != null;
}

// 「ダウンロード」フォルダへ保存する。成功すれば { location, filename } を返し、失敗は例外。
export async function nativeSaveTextFile(content, filename, mime) {
  const p = filePlugin();
  if (!p) throw new Error('アプリ版ではありません');
  return p.save({ content: String(content), filename, mime: mime || 'application/json' });
}

// 共有シート（Googleドライブ・LINE・メール等）へ渡す。
export async function nativeShareTextFile(content, filename, mime) {
  const p = filePlugin();
  if (!p) throw new Error('アプリ版ではありません');
  return p.share({ content: String(content), filename, mime: mime || 'application/json' });
}

// ファイル選択画面を開き、選んだファイルの中身を文字で受け取る（復元用）。
// 戻り値は { content, name } か、やめた時は { canceled: true }。失敗は例外。
export function canNativePickFile() {
  const p = filePlugin();
  return !!(p && typeof p.pick === 'function');
}

export async function nativePickTextFile() {
  const p = filePlugin();
  if (!p || typeof p.pick !== 'function') throw new Error('アプリ版ではありません');
  return p.pick({});
}

// 電池の最適化の対象外か（アプリ版だけ。分からない・ブラウザ版は null）
export async function nativeBatteryIgnoring() {
  const p = plugin();
  if (!p || typeof p.batteryStatus !== 'function') return null;
  try { const r = await p.batteryStatus({}); return !!r?.ignoring; } catch (e) { return null; }
}

export async function openNativeBatterySettings() {
  const p = plugin();
  if (!p || typeof p.openBatterySettings !== 'function') return false;
  try { await p.openBatterySettings({}); return true; } catch (e) { return false; }
}

// ── お知らせ（毎日のリマインド・勤務明けリマインド）──
// WebView には Notification API が無いので、アプリ版は端末の通知で出す。
// id を分けるのは、リマインドと勤務明けが同じ通知を上書きし合わないようにするため。
export function nativeNotify({ title, body, id } = {}) {
  const p = plugin();
  if (!p || typeof p.notify !== 'function') return false;
  try {
    Promise.resolve(p.notify({ title: title || '鍼灸国試対策', body: body || '', id: id || 4301 })).catch(() => {});
    return true;
  } catch (e) {
    return false;
  }
}

// 通知の許可を求める（アプリ版）。{granted} を返す。プラグインが無ければ null。
export async function nativeRequestNotifyPermission() {
  const p = plugin();
  if (!p || typeof p.requestNotifyPermission !== 'function') return null;
  try {
    const r = await p.requestNotifyPermission();
    return { granted: !!(r && r.granted) };
  } catch (e) {
    return { granted: false };
  }
}

// ── 印刷（PDFとして保存を含む）──
function printPlugin() {
  try {
    if (typeof window === 'undefined') return null;
    const cap = window.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
    return cap.Plugins?.NativePrint || null;
  } catch (e) {
    return null;
  }
}

export function canNativePrint() {
  const p = printPlugin();
  return !!(p && typeof p.print === 'function');
}

export async function nativePrintHtml(html, title) {
  const p = printPlugin();
  if (!p || typeof p.print !== 'function') return { ok: false, error: 'この端末では印刷できません' };
  try {
    await p.print({ html, title: title || '鍼灸国試対策' });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e && e.message) || '印刷の画面を開けませんでした' };
  }
}
