package com.youtaix656.shinkyu

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/**
 * アプリ版（Android の WebView）には speechSynthesis（Web Speech API）が無く、
 * 音声学習の画面が「お使いのブラウザは音声合成に対応していません」で止まっていた。
 * Android 本体の読み上げ（TextToSpeech）で代わりに読む。
 * JS 側は src/lib/speech.js（nativeTts() があればこちらを使う）。
 *
 * - speak：1つの文を読み、読み終わったら resolve（止められたら {canceled:true}）。
 *   後ろに並べる（QUEUE_ADD）＝ブラウザの speechSynthesis.speak と同じ振る舞い。
 * - stop：読み上げを止め、並んでいる分も含めて {canceled:true} で返す。
 * - isAvailable：日本語で読めるか（読み上げエンジン・日本語の音声データがあるか）。
 */
@CapacitorPlugin(name = "NativeTts")
class NativeTtsPlugin : Plugin() {
    private var tts: TextToSpeech? = null
    private var ready = false
    private var initError: String? = null
    private val waitingInit = mutableListOf<() -> Unit>()
    private val pending = ConcurrentHashMap<String, PluginCall>()
    private var seq = 0L

    // 日本語の読み上げデータが無かった（あとから入れられる）か、エンジンそのものが使えなかったか
    private var langMissing = false
    private var restarting = false

    // 話し始めた（onStart が来た）読み上げの id。stop の直後に並べた読み上げを、端末の読み上げが
    // 黙って捨てることがある（よく知られた挙動）。その時は終わりの知らせが二度と来ず、JS 側が
    // 1分近く待ったまま止まっていた。始まらないまま何も話していなければ、1回だけ並べ直す。
    private val started = ConcurrentHashMap.newKeySet<String>()
    private val handler = Handler(Looper.getMainLooper())
    private val START_CHECK_MS = 4000L

    override fun load() {
        initEngine()
    }

    private fun audioAttrs(): AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    // 日本語にできるかを試す。できれば ready。設定で日本語の音声データを入れて戻った時にも使う
    // （以前は起動した時の結果を持ち続け、データを入れてもアプリを開き直すまで読めなかった）。
    private fun applyLanguage(): Boolean {
        val r = tts?.setLanguage(Locale.JAPAN) ?: TextToSpeech.LANG_NOT_SUPPORTED
        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
            ready = false
            langMissing = true
            initError = "日本語の読み上げデータがありません。端末の設定（ユーザー補助 → テキスト読み上げ）で日本語の音声データを入れてください。"
            return false
        }
        ready = true
        langMissing = false
        initError = null
        // 「メディアの音量」で鳴らす（着信音・通知の音量にならないように）
        try { tts?.setAudioAttributes(audioAttrs()) } catch (e: Exception) { }
        preferOfflineVoice()
        return true
    }

    // 選ばれている日本語の声がネットにつながないと読めない声だと、画面を消している間・電波の
    // 弱い所で読み上げが失敗し続け、問題を次々に飛ばして止まったように聞こえる。端末の中で
    // 読める日本語の声があれば、そちらを使う（無ければ今のまま）。
    private fun preferOfflineVoice() {
        try {
            val engine = tts ?: return
            val cur = engine.voice
            if (cur != null && !cur.isNetworkConnectionRequired && cur.locale.language == "ja") return
            val local = engine.voices?.filter {
                it.locale.language == "ja" && !it.isNetworkConnectionRequired &&
                    !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
            }?.maxByOrNull { it.quality } ?: return
            engine.voice = local
        } catch (e: Exception) {
            // noop（声の一覧が取れない端末は今のまま）
        }
    }

    private fun initEngine() {
        ready = false
        initError = null
        langMissing = false
        tts = TextToSpeech(context) { status ->
            if (status == TextToSpeech.SUCCESS) {
                applyLanguage()
            } else {
                initError = "端末の読み上げエンジンを使えませんでした。端末の設定（ユーザー補助 → テキスト読み上げ）を確認してください。"
            }
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {
                    utteranceId?.let { started.add(it) }
                }
                override fun onDone(utteranceId: String?) {
                    utteranceId?.let { started.remove(it); pending.remove(it)?.resolve(JSObject().put("canceled", false)) }
                }
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    utteranceId?.let { pending.remove(it)?.reject("読み上げに失敗しました") }
                }
                override fun onError(utteranceId: String?, errorCode: Int) {
                    // ネットの声で失敗した時は、端末の中の声に替えて次から読めるようにする
                    if (errorCode == TextToSpeech.ERROR_NETWORK || errorCode == TextToSpeech.ERROR_NETWORK_TIMEOUT) preferOfflineVoice()
                    utteranceId?.let { started.remove(it); pending.remove(it)?.reject("読み上げに失敗しました（$errorCode）") }
                    // 読み上げエンジンが落ちた（ほかのアプリの更新・メモリ不足で切られた等）。作り直す
                    if (errorCode == TextToSpeech.ERROR_SERVICE) restartEngine()
                }
                override fun onStop(utteranceId: String?, interrupted: Boolean) {
                    utteranceId?.let { started.remove(it); pending.remove(it)?.resolve(JSObject().put("canceled", true)) }
                }
            })
            restarting = false
            val list = synchronized(waitingInit) { waitingInit.toList().also { waitingInit.clear() } }
            list.forEach { it() }
        }
    }

    // エンジンが落ちた時は作り直し、待っている呼び出しはその後に続ける（1問ずつ飛ばし続けない）
    private fun restartEngine() {
        synchronized(waitingInit) {
            if (restarting) return
            restarting = true
        }
        // 落ちたエンジンに並んでいた分（無音の間など）は二度と終わりの知らせが来ない。
        // 返さずに作り直すと、JS 側がその1つを待ったまま止まり続けていた。止められた扱いで返す
        val ids = pending.keys.toList()
        ids.forEach { pending.remove(it)?.resolve(JSObject().put("canceled", true)) }
        activity.runOnUiThread {
            try { tts?.shutdown() } catch (e: Exception) { }
            tts = null
            initEngine()
        }
    }

    private fun whenInit(fn: () -> Unit) {
        val run = synchronized(waitingInit) {
            if (!restarting && (ready || initError != null)) true else { waitingInit.add(fn); false }
        }
        if (run) {
            // 日本語のデータが無かった時は、呼ばれるたびに入ったかを確かめ直す
            if (!ready && langMissing && tts != null) applyLanguage()
            fn()
        }
    }

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        // 読み上げエンジンそのものが使えなかった時は、設定から戻った時などに作り直して確かめ直す
        if (!ready && !langMissing && initError != null && !restarting) restartEngine()
        whenInit {
            val ret = JSObject()
            ret.put("available", ready)
            ret.put("error", initError)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun speak(call: PluginCall) {
        val text = call.getString("text") ?: ""
        if (text.isBlank()) {
            call.resolve(JSObject().put("canceled", false))
            return
        }
        whenInit {
            val engine = tts
            if (!ready || engine == null) {
                call.reject(initError ?: "読み上げを使えません", "unavailable")
                return@whenInit
            }
            val rate = (call.getFloat("rate") ?: 1f).coerceIn(0.1f, 4f)
            val pitch = (call.getFloat("pitch") ?: 1f).coerceIn(0.1f, 4f)
            val volume = (call.getFloat("volume") ?: 1f).coerceIn(0f, 1f)
            engine.setSpeechRate(rate)
            engine.setPitch(pitch)
            val id = "u" + (++seq)
            pending[id] = call
            val params = Bundle()
            params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume)
            val r = engine.speak(text, TextToSpeech.QUEUE_ADD, params, id)
            if (r == TextToSpeech.SUCCESS) watchStart(id, 0) {
                // うしろに別の分が並んでいる時（1問ぶんをまとめて並べた時）は並べ直さない（後ろへ回ると
                // 順番が入れ替わる）。失敗として返し、JS が数えて次へ進む
                if (pending.keys.any { k -> (seqOf(k) ?: -1L) > (seqOf(id) ?: Long.MAX_VALUE) }) {
                    call.reject("読み上げが始まりませんでした")
                    return@watchStart
                }
                // 捨てられていた：同じ文をもう一度並べる（同じ呼び出しに結びつけ直す）
                val again = "u" + (++seq)
                pending[again] = call
                if (tts?.speak(text, TextToSpeech.QUEUE_ADD, params, again) != TextToSpeech.SUCCESS) {
                    pending.remove(again)
                    call.reject("読み上げを始められませんでした")
                } else watchStart(again, 1) {
                    // 2回目も始まらない：飛ばしたことにして JS へ返す（JS が続けて失敗を数えて止める）
                    call.reject("読み上げが始まりませんでした")
                }
            }
            if (r != TextToSpeech.SUCCESS) {
                pending.remove(id)
                if (call.getBoolean("_retried") != true) {
                    // エンジンが切られていた時は作り直してから1回だけ読み直す
                    call.data.put("_retried", true)
                    restartEngine()
                    speak(call)
                } else {
                    call.reject("読み上げを始められませんでした")
                }
            }
        }
    }

    // 並べた読み上げが始まったかを見張る。前のものを話している間（isSpeaking）は待ち続け、
    // 何も話していないのに始まらない時だけ onLost を呼ぶ（その id はもう待たない）。
    private fun watchStart(id: String, tries: Int, onLost: () -> Unit) {
        var quiet = 0
        val check = object : Runnable {
            override fun run() {
                if (!pending.containsKey(id) || started.contains(id)) return
                // 1問ぶんをまとめて並べた時（2026-12-08）：自分より前に並べた分がまだ終わっていなければ、
                // 順番を待っているだけ（無音の間は isSpeaking が false の端末がある）。失くしたと判断しない。
                val mySeq = seqOf(id)
                val waitingBehind = mySeq != null && pending.keys.any { k -> k != id && (seqOf(k) ?: Long.MAX_VALUE) < mySeq }
                val speaking = waitingBehind || try { tts?.isSpeaking == true } catch (e: Exception) { false }
                if (speaking) { quiet = 0; handler.postDelayed(this, START_CHECK_MS); return }
                quiet += 1
                if (quiet < 2) { handler.postDelayed(this, START_CHECK_MS); return }
                if (pending.remove(id) != null) {
                    if (tries >= 1 && id.startsWith("u")) restartEngine()
                    onLost()
                }
            }
        }
        handler.postDelayed(check, START_CHECK_MS)
    }

    private fun seqOf(id: String): Long? = id.drop(1).toLongOrNull()

    // JS 側の見張りが「読み上げが止まったまま」と判断した時に、エンジンを作り直す
    @PluginMethod
    fun reset(call: PluginCall) {
        restartEngine()
        call.resolve()
    }

    // 無音の間（問題と答えの間など）も読み上げの列の中で取る。WebView の setTimeout は
    // 画面を消している間に間引かれるが、ここは端末の読み上げが数えるので遅れない。
    @PluginMethod
    fun silence(call: PluginCall) {
        val ms = (call.getInt("ms") ?: 0).coerceIn(0, 120000)
        if (ms <= 0) {
            call.resolve(JSObject().put("canceled", false))
            return
        }
        whenInit {
            val engine = tts
            if (!ready || engine == null) {
                call.reject(initError ?: "読み上げを使えません")
                return@whenInit
            }
            val id = "s" + (++seq)
            pending[id] = call
            val r = engine.playSilentUtterance(ms.toLong(), TextToSpeech.QUEUE_ADD, id)
            // 無音が捨てられた時は、止められた扱いで返す（JS 側が残りの時間を数える）
            if (r == TextToSpeech.SUCCESS) watchStart(id, 1) { call.resolve(JSObject().put("canceled", true)) }
            if (r != TextToSpeech.SUCCESS) {
                pending.remove(id)
                call.reject("無音を入れられませんでした")
            }
        }
    }

    // イヤホン（有線・Bluetooth・USB）がつながっているか。WebView では機器の名前が取れないため。
    @PluginMethod
    fun headphones(call: PluginCall) {
        var found = false
        try {
            val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val types = setOf(
                AudioDeviceInfo.TYPE_WIRED_HEADSET,
                AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
                AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
                AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
                AudioDeviceInfo.TYPE_USB_HEADSET,
                26 // TYPE_BLE_HEADSET（Android 12 以上）
            )
            found = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in types }
        } catch (e: Exception) {
            // noop
        }
        call.resolve(JSObject().put("connected", found))
    }

    // 端末の読み上げの設定（日本語の音声データを入れる・声を選ぶ）を開く
    @PluginMethod
    fun openSettings(call: PluginCall) {
        try {
            val i = android.content.Intent("com.android.settings.TTS_SETTINGS")
            i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(i)
            call.resolve()
        } catch (e: Exception) {
            try {
                val i = android.content.Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS)
                i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(i)
                call.resolve()
            } catch (e2: Exception) {
                call.reject("設定を開けませんでした")
            }
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        tts?.stop()
        // onStop が来ない端末もあるので、残っている分はここで返す
        val ids = pending.keys.toList()
        ids.forEach { pending.remove(it)?.resolve(JSObject().put("canceled", true)) }
        started.clear()
        call.resolve()
    }

    override fun handleOnDestroy() {
        try {
            tts?.stop()
            tts?.shutdown()
        } catch (e: Exception) {
            // noop
        }
        tts = null
        super.handleOnDestroy()
    }
}
