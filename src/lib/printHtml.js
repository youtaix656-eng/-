// 印刷用の HTML を印刷画面に出す（間違いノート・週次ジャーナル・進捗レポートで共用・単一の正）。
// ブラウザ：別タブに開いて、その中の script が window.print() を呼ぶ（今までどおり）。
// アプリ版（Android の WebView）：window.open が null を返し window.print も何もしないので、
//   ネイティブの印刷画面（プリンター選択・「PDF形式で保存」）を開く（NativePrintPlugin.kt）。
// 戻り値 { ok, error }。失敗しても例外は投げない。
import { canNativePrint, nativePrintHtml } from './nativeBridge.js';

export async function printHtmlDocument(html, { title } = {}) {
  if (canNativePrint()) return nativePrintHtml(html, title);
  let w = null;
  try { w = window.open('', '_blank'); } catch (e) { w = null; }
  if (!w) return { ok: false, error: '印刷の画面を開けませんでした（ポップアップがブロックされた可能性があります。ブラウザの設定をご確認ください）' };
  try {
    w.document.open();
    w.document.write(html);
    w.document.close();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: '印刷の画面を開けませんでした' };
  }
}
