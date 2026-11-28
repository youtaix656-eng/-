// Google Drive（アプリ専用のappDataFolダー）へのクラウドバックアップ。
//
// ⚠️ このファイルだけは、他の機能と違いGoogleのサーバー（OAuth・Drive API）と通信する。
// アプリの基本方針（サーバー不要・外部に送信しない）の明示的な例外であり、使うかどうかは
// ユーザーが任意で選択する（Settings画面に注記あり）。
// Google Identity Services のスクリプトは、この機能を実際に使う時だけ動的に読み込む
// （使わないユーザーの端末には一切ロードされない）。
// OAuthクライアントIDはこちらで発行できないため、ユーザー自身がGoogle Cloud Consoleで
// 発行したものを設定画面に入力してもらう。アクセストークンはメモリ上のみに保持し、
// IndexedDB／localStorageなど端末の永続領域には保存しない。

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const DRIVE_UPLOAD_ENDPOINT = 'https://www.googleapis.com/upload/drive/v3/files';
const DRIVE_FILES_ENDPOINT = 'https://www.googleapis.com/drive/v3/files';
export const BACKUP_FILENAME = 'shinkyu_backup.json';
// 自動同期（進捗のみ・軽量）用。手動の「バックアップを保存」（問題データ込みの全体）とは
// 別ファイルにして、形式の違うデータが同じファイルを奪い合わないようにする。
export const SYNC_FILENAME = 'shinkyu_progress_sync.json';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
// 通信が固まって画面が「通信中…」のまま戻らなくなるのを防ぐための上限（ミリ秒）
const FETCH_TIMEOUT_MS = 20_000;
const TOKEN_TIMEOUT_MS = 20_000;

let gisLoadPromise = null;
function loadGis() {
  if (typeof window === 'undefined') return Promise.reject(new Error('この環境では利用できません'));
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;
  gisLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => {
      // 失敗した<script>タグをDOMに残さない（電波状況が悪い環境で保存/復元/自動同期を
      // 何度も試みると、読み込み失敗のたびにタグが積み上がっていた）。次回の再試行で
      // 新しいタグを作るため、ここで確実に取り除く。
      s.remove();
      gisLoadPromise = null;
      reject(new Error('Google Identity Servicesの読み込みに失敗しました（通信環境をご確認ください）'));
    };
    document.head.appendChild(s);
  });
  return gisLoadPromise;
}

// アクセストークンはメモリ上のみに保持（永続化しない）
let cachedToken = null; // { access_token, expiresAt }

export function hasSession() {
  return !!(cachedToken && cachedToken.expiresAt > Date.now());
}

// サイレント（再ログイン待ち）失敗であることを呼び出し側が判別できるようにする印。
// 自動同期がこれを見て「エラー」ではなく「手動で一度ログインし直してください」という
// 分かりやすい案内に言い換える。
export function isSilentAuthError(e) {
  return !!(e && e.silentAuthFailed);
}

// silent: true の場合、同意画面などのUIを一切出さず、既にログイン・同意済みの場合だけ
// 静かにトークンを取得する（自動同期用）。ダメなら例外を投げて終わる＝呼び出し側は
// ユーザーに気づかせず諦めるのが正しい使い方（毎回ログイン画面を出すと迷惑になるため）。
// スマホのブラウザは、ユーザーの直接操作（タップ）を伴わないログイン画面（ポップアップ）を
// 自動で閉じてしまうことがあり、その場合はキャッシュ済みトークンが無い限りsilentモードの
// 再ログインは失敗する（＝手動で一度「保存」または「復元」を押し直す必要がある）。
function isNativeAppRuntime() {
  try {
    return !!(typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  } catch (e) {
    return false;
  }
}

export function requestAccessToken(clientId, { silent = false } = {}) {
  return new Promise((resolve, reject) => {
    if (!clientId || !clientId.trim()) {
      reject(new Error('OAuthクライアントIDが未設定です。設定手順に沿って発行・入力してください'));
      return;
    }
    if (cachedToken && cachedToken.expiresAt > Date.now() + 30_000) {
      resolve(cachedToken.access_token);
      return;
    }
    // アプリ版（Android の WebView）：Googleのログイン画面は別の窓で開くが、WebView では
    // その窓がアプリの外のブラウザへ飛んでしまい、結果がアプリに戻ってこない（2分待って失敗していた）。
    // Googleもアプリに組み込まれた画面からのログインを認めていないので、すぐに理由を返す。
    if (isNativeAppRuntime()) {
      reject(new Error('アプリ版ではGoogleドライブ連携は使えません。ファイルのバックアップかQRで移してください（ブラウザ版では使えます）'));
      return;
    }
    let settled = false;
    const fail = (msg) => {
      if (settled) return;
      settled = true;
      const err = new Error(msg);
      if (silent) err.silentAuthFailed = true;
      reject(err);
    };
    const succeed = (token) => {
      if (settled) return;
      settled = true;
      resolve(token);
    };
    // GISのコールバックが何らかの理由で一度も呼ばれない場合に備え、
    // 画面が「通信中…」のまま固まらないよう上限時間で打ち切る。
    const timeoutId = setTimeout(() => fail('Googleへのログインがタイムアウトしました'), TOKEN_TIMEOUT_MS);
    loadGis()
      .then(() => {
        const client = window.google.accounts.oauth2.initTokenClient({
          client_id: clientId.trim(),
          scope: DRIVE_SCOPE,
          callback: (resp) => {
            clearTimeout(timeoutId);
            if (!resp || resp.error) {
              fail(`Googleへのログインに失敗しました（${resp?.error || '不明なエラー'}）`);
              return;
            }
            cachedToken = { access_token: resp.access_token, expiresAt: Date.now() + (resp.expires_in || 3600) * 1000 };
            succeed(resp.access_token);
          },
          error_callback: (err) => {
            clearTimeout(timeoutId);
            fail(`Googleへのログインに失敗しました（${err?.type || '不明なエラー'}）`);
          },
        });
        client.requestAccessToken(silent ? { prompt: '' } : undefined);
      })
      .catch((e) => { clearTimeout(timeoutId); fail(e.message); });
  });
}

export function signOut() {
  if (cachedToken && window.google?.accounts?.oauth2?.revoke) {
    try { window.google.accounts.oauth2.revoke(cachedToken.access_token, () => {}); } catch (e) { /* 失敗しても握りつぶす（ローカルの破棄が主目的） */ }
  }
  cachedToken = null;
}

// ===== 以下は副作用なしの純粋関数（テスト容易にするため分離） =====

// appDataFolder内をバックアップファイル名で検索するためのURL
export function buildSearchUrl(filename = BACKUP_FILENAME) {
  const q = encodeURIComponent(`name='${filename.replace(/'/g, "\\'")}' and trashed=false`);
  return `${DRIVE_FILES_ENDPOINT}?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)`;
}

// multipart/related のアップロード用ボディを組み立てる（Drive APIの仕様に沿った形式）
export function buildMultipartBody(metadata, content, boundary) {
  return (
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n` +
    `--${boundary}--`
  );
}

export function buildUploadUrl(existingId) {
  return existingId
    ? `${DRIVE_UPLOAD_ENDPOINT}/${existingId}?uploadType=multipart`
    : `${DRIVE_UPLOAD_ENDPOINT}?uploadType=multipart`;
}

export function buildDownloadUrl(fileId) {
  return `${DRIVE_FILES_ENDPOINT}/${fileId}?alt=media`;
}

// ===== 以下はfetchを伴う実処理 =====

// 通信が固まって「通信中…」のまま戻らなくなるのを防ぐ共通ラッパー
async function fetchWithTimeout(url, options) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') {
      throw new Error('通信がタイムアウトしました（電波状況をご確認のうえ、もう一度お試しください）');
    }
    throw e;
  }
}

async function findFileId(token, filename) {
  const res = await fetchWithTimeout(buildSearchUrl(filename), { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Drive内の検索に失敗しました（HTTP ${res.status}）`);
  const data = await res.json();
  return data.files && data.files[0] ? data.files[0].id : null;
}

// content: 書き出すJSON文字列。filenameを分けることで、手動の全体バックアップ
// （BACKUP_FILENAME）と自動同期の軽量ペイロード（SYNC_FILENAME）が同じファイルを
// 奪い合わないようにしている。
export async function uploadBackup(token, content, filename = BACKUP_FILENAME) {
  const existingId = await findFileId(token, filename);
  const metadata = existingId ? { name: filename } : { name: filename, parents: ['appDataFolder'] };
  const boundary = `shinkyu-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const body = buildMultipartBody(metadata, content, boundary);
  const res = await fetchWithTimeout(buildUploadUrl(existingId), {
    method: existingId ? 'PATCH' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!res.ok) throw new Error(`Google Driveへの保存に失敗しました（HTTP ${res.status}）`);
  return res.json();
}

// 戻り値: 書き出されたJSON文字列。appDataFolderに保存が無ければ null
export async function downloadBackup(token, filename = BACKUP_FILENAME) {
  const fileId = await findFileId(token, filename);
  if (!fileId) return null;
  const res = await fetchWithTimeout(buildDownloadUrl(fileId), { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Google Driveからの取得に失敗しました（HTTP ${res.status}）`);
  return res.text();
}
