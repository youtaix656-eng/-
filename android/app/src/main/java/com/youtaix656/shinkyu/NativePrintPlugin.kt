package com.youtaix656.shinkyu

import android.content.Context
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebView
import android.webkit.WebViewClient
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * 印刷（PDFとして保存を含む）。WebView では window.open が null を返し window.print も
 * 何もしないので、間違いノート・週次ジャーナル・進捗レポートの「印刷」がアプリ版では
 * 動かなかった。受け取った HTML を画面に出さない WebView に読ませ、Android の印刷画面
 * （プリンター選択・「PDF形式で保存」）を開く。
 *
 * 【未検証】このセッションには Android SDK が無いため、実機での動作は確かめていない。
 */
@CapacitorPlugin(name = "NativePrint")
class NativePrintPlugin : Plugin() {

    // 印刷が終わるまで WebView を持ち続ける（持たないと読み込み途中で捨てられる）
    private var printView: WebView? = null

    @PluginMethod
    fun print(call: PluginCall) {
        val html = call.getString("html")
        if (html.isNullOrEmpty()) {
            call.reject("印刷する内容がありません")
            return
        }
        val jobName = call.getString("title") ?: "鍼灸国試対策"
        val act = activity
        if (act == null) {
            call.reject("画面が見つかりません")
            return
        }
        act.runOnUiThread {
            try {
                val wv = WebView(act)
                // onPageFinished は端末によって2回来ることがある（印刷の画面が2つ開かないように1回だけ）
                var done = false
                // 印刷用の HTML に含まれる自動 window.print() の script は動かさない
                wv.settings.javaScriptEnabled = false
                wv.webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView, url: String?) {
                        if (done) return
                        done = true
                        try {
                            val pm = act.getSystemService(Context.PRINT_SERVICE) as PrintManager
                            val adapter = view.createPrintDocumentAdapter(jobName)
                            pm.print(jobName, adapter, PrintAttributes.Builder().build())
                            call.resolve()
                        } catch (e: Exception) {
                            call.reject("印刷の画面を開けませんでした")
                        }
                    }
                }
                printView = wv
                wv.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
            } catch (e: Exception) {
                call.reject("印刷の画面を開けませんでした")
            }
        }
    }
}
