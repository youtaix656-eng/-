package com.youtaix656.shinkyu

import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Intent
import android.content.IntentFilter
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.media.MediaPlayer
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.StatFs
import android.provider.MediaStore
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import android.speech.tts.UtteranceProgressListener
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * 音声学習の束（10・20・60・300・900問）を、端末の読み上げで音声ファイル（.m4a）に書き出して
 * アプリの中に保存し、何度でも再生できるようにする（2026-12-08）。
 *
 * - begin／add／end：JS（src/lib/audioTracks.js）が読み上げる文と無音の並びを少しずつ渡す。
 *   別のスレッドで TextToSpeech.synthesizeToFile → AAC（32kbps・モノラル）に変換して1つのファイルにまとめる。
 *   進み具合は trackProgress、できあがりは trackBuilt で知らせる。
 * - play／pause／resume／seek／setRate／setLoop／stop／status：MediaPlayer で再生する
 *   （読み上げをその場で作る再生と違い、画面の裏の処理に頼らないので止まりにくい）。
 *   通知・イヤホンのボタンは BackgroundAudioPlugin が TrackPlayer.handleControl に渡す。
 * - exportToMusic：端末の「ミュージック／鍼灸国試」へ写す（ほかの音楽アプリでも聞けるように）。
 * - remove：消す。
 *
 * ブラウザ版の読み上げ（speechSynthesis）は音を取り出せないので、この機能はアプリ版だけ。
 */
// 同時に立ち上げる読み上げの数（端末の読み上げが中で1本しか動かない端末では、増やしても速くならない）
private const val SYNTH_WORKERS = 3
// 無音を書く時に使い回すゼロの音（毎回作らない）
private val ZERO = ShortArray(4096)

@CapacitorPlugin(name = "AudioTrack")
class AudioTrackPlugin : Plugin() {
    private val exec = Executors.newSingleThreadExecutor()

    private class BuildJob(val id: String, val total: Int) {
        val queue = LinkedBlockingQueue<Any>()
        @Volatile var canceled = false
        @Volatile var done = 0
    }

    private object End

    @Volatile private var job: BuildJob? = null

    override fun load() {
        instance = this
        TrackPlayer.init(context.applicationContext)
    }

    private fun tracksDir(): File = File(context.filesDir, "tracks").apply { mkdirs() }

    private fun safeId(s: String?): String? {
        val id = (s ?: "").replace(Regex("[^A-Za-z0-9_-]"), "")
        return if (id.isEmpty()) null else id
    }

    @PluginMethod
    fun begin(call: PluginCall) {
        val id = safeId(call.getString("id"))
        if (id == null) { call.reject("id がありません"); return }
        if (job != null) { call.reject("ほかの音声ファイルを作っています", "busy"); return }
        val need = (call.getDouble("needBytes") ?: 0.0).toLong()
        try {
            val free = StatFs(context.filesDir.path).availableBytes
            // 作る途中の一時ファイルぶんと余裕を見て、足りなければ始めない
            if (free < need + 80L * 1024 * 1024) {
                call.reject("端末の空きが足りません（あと約${((need + 80L * 1024 * 1024 - free) / 1024 / 1024) + 1}MB）", "nospace")
                return
            }
        } catch (e: Exception) { }
        val j = BuildJob(id, call.getInt("total") ?: 0)
        job = j
        exec.execute { runBuild(j) }
        call.resolve()
    }

    @PluginMethod
    fun add(call: PluginCall) {
        val j = job
        val id = safeId(call.getString("id"))
        if (j == null || j.id != id) { call.reject("作成中ではありません"); return }
        val arr = call.getArray("segments") ?: JSArray()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            j.queue.put(o)
        }
        call.resolve()
    }

    @PluginMethod
    fun end(call: PluginCall) {
        job?.queue?.put(End)
        call.resolve()
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        job?.let { it.canceled = true; it.queue.put(End) }
        call.resolve()
    }

    private fun emit(event: String, data: JSObject) {
        try { notifyListeners(event, data) } catch (e: Exception) { }
    }

    // ── 作る ──────────────────────────────────────────────
    // 速くする工夫（2026-12-08）：
    //  ① 間（無音）・問題の頭の印をはさまずに続く文は、1つにまとめて1回で読み上げに渡す（呼び出しの回数を減らす）
    //  ② 一度作った文の音は、文・速さ・高さ・声ごとに端末に残して使い回す（同じ問題を作り直す時に速い）
    //  ③ 読み上げ（別のスレッド）が次の文を作っている間に、こちらは前の文をAACに変換する（待ち時間を重ねる）
    private sealed class Act {
        class Speak(val fut: java.util.concurrent.Future<Pcm?>) : Act()
        class Silence(val ms: Long) : Act()
        object Mark : Act()
    }

    private fun cacheDir(): File = File(context.cacheDir, "trackpcm").apply { mkdirs() }

    private fun cacheKey(voice: String, text: String, rate: Float, pitch: Float): String {
        val md = java.security.MessageDigest.getInstance("SHA-1")
        val b = md.digest("$voice|$rate|$pitch|$text".toByteArray(Charsets.UTF_8))
        return b.joinToString("") { "%02x".format(it) }
    }

    private fun readCache(f: File): Pcm? {
        return try {
            val bytes = f.readBytes()
            if (bytes.size < 6) return null
            val bb = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
            val rate = bb.int
            val n = (bytes.size - 4) / 2
            val out = ShortArray(n)
            bb.asShortBuffer().get(out)
            f.setLastModified(System.currentTimeMillis())
            if (rate <= 0 || n == 0) null else Pcm(rate, out)
        } catch (e: Exception) { null }
    }

    private fun writeCache(f: File, pcm: Pcm) {
        try {
            val bb = ByteBuffer.allocate(4 + pcm.samples.size * 2).order(ByteOrder.LITTLE_ENDIAN)
            bb.putInt(pcm.rate)
            bb.asShortBuffer().put(pcm.samples)
            val tmp = File(f.path + ".tmp")
            tmp.writeBytes(bb.array())
            tmp.renameTo(f)
        } catch (e: Exception) { }
    }

    // 残した音が大きくなりすぎたら、長く使っていないものから消す（目安150MB）
    private fun pruneCache() {
        try {
            val files = cacheDir().listFiles()?.sortedBy { it.lastModified() } ?: return
            var total = files.sumOf { it.length() }
            val limit = 150L * 1024 * 1024
            for (f in files) {
                if (total <= limit) break
                total -= f.length()
                f.delete()
            }
        } catch (e: Exception) { }
    }

    private fun joinText(a: String, b: String): String {
        if (a.isEmpty()) return b
        val last = a.last()
        return if ("。．！？!?、,.".indexOf(last) >= 0) a + b else "$a。$b"
    }

    private fun runBuild(j: BuildJob) {
        val dir = tracksDir()
        val tmp = File(dir, j.id + ".part")
        val out = File(dir, j.id + ".m4a")
        val wavDir = File(context.cacheDir, "track-build").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
        var synthExec: java.util.concurrent.ExecutorService? = null
        // 残す音の書き込みは別のスレッドで（読み上げ・変換を待たせない）
        val cacheWriter = Executors.newSingleThreadExecutor()
        var wl: PowerManager.WakeLock? = null
        val synths = ArrayList<Synth>()
        var enc: AacWriter? = null
        val markers = JSArray()
        val acts = java.util.ArrayDeque<Act>()
        var pendingSilenceMs = 0L
        var marks = 0
        var failStreak = 0
        var skipped = 0
        var n = 0
        val t0 = System.currentTimeMillis()
        val synthMs = java.util.concurrent.atomic.AtomicLong(0)
        val cacheHits = java.util.concurrent.atomic.AtomicInteger(0)
        var units = 0
        var encodeMs = 0L
        var waitMs = 0L
        // まとめている途中の文
        var bufText = StringBuilder()
        var bufRate = 1f
        var bufPitch = 1f
        val maxLen = try { (TextToSpeech.getMaxSpeechInputLength() - 1).coerceAtMost(1500) } catch (e: Exception) { 1500 }
        try {
            wl = (context.getSystemService(Context.POWER_SERVICE) as PowerManager)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "shinkyu:trackBuild").apply {
                    setReferenceCounted(false); acquire(3 * 60 * 60 * 1000L)
                }
            // ① 読み上げを3つまで同時に立ち上げ、別々の文を並行して作る。
            //    2つめ以降は1つめと同じ声に固定する（声がそろわないと、使い回しと音の細かさがずれる＝⑩）。
            //    立ち上がらない・同じ声にできない時は、立ち上がった数だけで作る。
            val first = Synth(context.applicationContext, null)
            synths.add(first)
            val voice = first.voiceKey
            for (k in 1 until SYNTH_WORKERS) {
                try {
                    val extra = Synth(context.applicationContext, voice)
                    if (extra.voiceKey == voice) synths.add(extra) else extra.shutdown()
                } catch (e: Exception) { break }
            }
            val pool = LinkedBlockingQueue<Synth>(synths)
            val ex = Executors.newFixedThreadPool(synths.size)
            synthExec = ex
            val keepAhead = synths.size * 2 + 2

            fun submit(text: String, rate: Float, pitch: Float) {
                units += 1
                val key = cacheKey(voice, text, rate, pitch)
                val idx = n++
                acts.add(Act.Speak(ex.submit<Pcm?> {
                    val cf = File(cacheDir(), "$key.pcm")
                    if (cf.exists()) {
                        val hit = readCache(cf)
                        if (hit != null) { cacheHits.incrementAndGet(); return@submit hit }
                    }
                    val wav = File(wavDir, "u$idx.wav")
                    val sy = pool.take()
                    val st = System.currentTimeMillis()
                    val pcm = try {
                        if (sy.toFile(text, rate, pitch, wav)) readWav(wav) else null
                    } finally {
                        synthMs.addAndGet(System.currentTimeMillis() - st)
                        pool.put(sy)
                    }
                    wav.delete()
                    // ⑦ 残す音は別のスレッドで書く（この読み上げのスレッドを待たせない）
                    if (pcm != null && pcm.samples.isNotEmpty()) {
                        try { cacheWriter.execute { writeCache(cf, pcm) } } catch (e: Exception) { }
                    }
                    pcm
                }))
            }
            fun flushText() {
                if (bufText.isNotEmpty()) submit(bufText.toString(), bufRate, bufPitch)
                bufText = StringBuilder()
            }
            // 先頭から順に、作り終えたものをAACへ。wait=true の時は作り終わるまで待つ
            fun drain(wait: Boolean, keepAhead: Int) {
                while (acts.isNotEmpty()) {
                    val head = acts.peekFirst()
                    when (head) {
                        is Act.Mark -> {
                            acts.pollFirst()
                            markers.put(enc?.positionMs() ?: pendingSilenceMs)
                            marks += 1
                            j.done = marks
                            emit("trackProgress", JSObject().put("id", j.id).put("done", marks).put("total", j.total))
                        }
                        is Act.Silence -> {
                            acts.pollFirst()
                            val e = System.currentTimeMillis()
                            if (enc == null) pendingSilenceMs += head.ms else enc!!.silence(head.ms)
                            encodeMs += System.currentTimeMillis() - e
                        }
                        is Act.Speak -> {
                            val speaking = acts.count { it is Act.Speak }
                            if (!head.fut.isDone && !wait && speaking <= keepAhead) return
                            acts.pollFirst()
                            val w = System.currentTimeMillis()
                            val pcm = try { head.fut.get(150, TimeUnit.SECONDS) } catch (e: Exception) { null }
                            waitMs += System.currentTimeMillis() - w
                            if (j.canceled) return
                            if (pcm == null || pcm.samples.isEmpty()) {
                                skipped += 1
                                failStreak += 1
                                // 続けて失敗する時は、日本語の読み上げが使えない等。黙って空のファイルにしない
                                if (failStreak >= 5) throw Exception("読み上げを音声にできませんでした。端末の読み上げの設定（日本語の音声データ）を確かめてください")
                                continue
                            }
                            failStreak = 0
                            val e = System.currentTimeMillis()
                            if (enc == null) {
                                enc = AacWriter(tmp, pcm.rate)
                                if (pendingSilenceMs > 0) enc!!.silence(pendingSilenceMs)
                            }
                            enc!!.write(if (pcm.rate == enc!!.rate) pcm.samples else resample(pcm.samples, pcm.rate, enc!!.rate))
                            encodeMs += System.currentTimeMillis() - e
                        }
                    }
                }
            }

            while (true) {
                // JS から長く何も来ない（画面が閉じられた等）時は、作るのをやめる
                val item = j.queue.poll(180, TimeUnit.SECONDS) ?: throw Exception("文が届かなくなりました")
                if (item === End || j.canceled) break
                val seg = item as JSONObject
                when {
                    seg.has("m") -> { flushText(); acts.add(Act.Mark) }
                    seg.has("s") -> {
                        val ms = seg.optLong("s", 0).coerceIn(0, 120000)
                        flushText()
                        if (ms > 0) acts.add(Act.Silence(ms))
                    }
                    seg.has("t") -> {
                        val text = seg.optString("t", "").trim()
                        if (text.isBlank()) continue
                        val rate = seg.optDouble("r", 1.0).toFloat().coerceIn(0.1f, 4f)
                        val pitch = seg.optDouble("p", 1.0).toFloat().coerceIn(0.1f, 4f)
                        // ⑥ 問題番号・案内（束ごとに変わる文）は単独で作る。問題の中身と混ぜると、番号が変わるだけで使い回せなくなる
                        if (seg.optBoolean("solo", false)) {
                            flushText()
                            submit(text, rate, pitch)
                            drain(false, keepAhead)
                            if (j.canceled) break
                            continue
                        }
                        if (bufText.isNotEmpty() && (rate != bufRate || pitch != bufPitch || bufText.length + text.length + 1 > maxLen)) flushText()
                        if (bufText.isEmpty()) { bufRate = rate; bufPitch = pitch }
                        bufText = StringBuilder(joinText(bufText.toString(), text))
                    }
                }
                // 読み上げを先に走らせ、その後ろの作り終えたものから変換する
                drain(false, keepAhead)
                if (j.canceled) break
            }
            if (!j.canceled) { flushText(); drain(true, 0) }
            if (j.canceled) throw InterruptedException("canceled")
            val e = enc ?: throw Exception("読み上げる文がありませんでした")
            e.finish()
            val dur = e.positionMs()
            enc = null
            out.delete()
            if (!tmp.renameTo(out)) throw Exception("保存できませんでした")
            val result = JSObject().put("id", j.id).put("ok", true).put("durationMs", dur)
                .put("bytes", out.length()).put("markers", markers).put("skipped", skipped)
                .put("elapsedMs", System.currentTimeMillis() - t0).put("synthMs", synthMs.get())
                .put("encodeMs", encodeMs).put("waitMs", waitMs)
                .put("units", units).put("cacheHits", cacheHits.get()).put("workers", synths.size)
            // 画面（WebView）が途中で読み込み直されて結果を受け取れなかった時のため、できあがりの情報を横に残す
            try { File(dir, j.id + ".json").writeText(result.toString()) } catch (x: Exception) { }
            emit("trackBuilt", result)
        } catch (e: Throwable) {
            try { enc?.abort() } catch (x: Exception) { }
            tmp.delete()
            val canceled = j.canceled || e is InterruptedException
            val result = JSObject().put("id", j.id).put("ok", false).put("canceled", canceled)
                .put("error", if (canceled) "やめました" else (e.message ?: "作れませんでした"))
            try { File(dir, j.id + ".json").writeText(result.toString()) } catch (x: Exception) { }
            emit("trackBuilt", result)
        } finally {
            acts.forEach { if (it is Act.Speak) it.fut.cancel(true) }
            synthExec?.shutdownNow()
            try { synthExec?.awaitTermination(5, TimeUnit.SECONDS) } catch (e: Exception) { }
            synths.forEach { try { it.shutdown() } catch (e: Exception) { } }
            // 残す音の書き込みを終えてから、大きさの見直しをする
            cacheWriter.shutdown()
            try { cacheWriter.awaitTermination(20, TimeUnit.SECONDS) } catch (e: Exception) { }
            try { if (wl?.isHeld == true) wl.release() } catch (e: Exception) { }
            wavDir.listFiles()?.forEach { it.delete() }
            pruneCache()
            job = null
        }
    }

    // 書き出し専用の読み上げ（再生用の NativeTtsPlugin とは別に持つ。再生中の読み上げを乱さないため）
    private class Synth(ctx: Context, fixedVoice: String?) {
        private val initLatch = CountDownLatch(1)
        private var ok = false
        private val tts: TextToSpeech
        @Volatile private var latch: CountDownLatch? = null
        @Volatile private var current: String? = null
        @Volatile private var done = false
        private var seq = 0
        var voiceKey: String = ""

        init {
            tts = TextToSpeech(ctx) { status ->
                ok = status == TextToSpeech.SUCCESS
                initLatch.countDown()
            }
            if (!initLatch.await(20, TimeUnit.SECONDS) || !ok) {
                shutdown()
                throw Exception("端末の読み上げエンジンを使えませんでした")
            }
            val r = tts.setLanguage(Locale.JAPAN)
            if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                shutdown()
                throw Exception("日本語の読み上げデータがありません。端末の設定（ユーザー補助 → テキスト読み上げ）で入れてください")
            }
            // ③ 端末の中で読める日本語の声のうち「ふつうの品質」の声に固定する（高品質の声ほど作るのが重いため）。
            //    ふつうの品質が無い端末は、いちばん近い品質の声。ネットの声は使わない（失敗しやすい）。
            //    2つめ以降の読み上げは、1つめと同じ名前の声にそろえる。
            try {
                val list = tts.voices?.filter {
                    it.locale.language == "ja" && !it.isNetworkConnectionRequired &&
                        !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
                } ?: emptyList()
                val pick = if (fixedVoice != null) list.firstOrNull { it.name == fixedVoice }
                    else list.minWithOrNull(compareBy({ Math.abs(it.quality - Voice.QUALITY_NORMAL) }, { it.quality }))
                if (pick != null) tts.voice = pick
            } catch (e: Exception) { }
            voiceKey = try { tts.voice?.name ?: "" } catch (e: Exception) { "" }
            tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}
                override fun onDone(utteranceId: String?) { if (utteranceId == current) { done = true; latch?.countDown() } }
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) { if (utteranceId == current) { done = false; latch?.countDown() } }
                override fun onError(utteranceId: String?, errorCode: Int) { if (utteranceId == current) { done = false; latch?.countDown() } }
            })
        }

        fun toFile(text: String, rate: Float, pitch: Float, file: File): Boolean {
            val max = try { TextToSpeech.getMaxSpeechInputLength() } catch (e: Exception) { 4000 }
            val t = if (text.length > max - 1) text.substring(0, max - 1) else text
            tts.setSpeechRate(rate)
            tts.setPitch(pitch)
            val id = "b" + (++seq)
            current = id
            done = false
            val l = CountDownLatch(1)
            latch = l
            val r = tts.synthesizeToFile(t, Bundle(), file, id)
            if (r != TextToSpeech.SUCCESS) return false
            if (!l.await(120, TimeUnit.SECONDS)) { try { tts.stop() } catch (e: Exception) { }; return false }
            return done && file.length() > 44
        }

        fun shutdown() { try { tts.stop(); tts.shutdown() } catch (e: Exception) { } }
    }

    private class Pcm(val rate: Int, val samples: ShortArray)

    private fun le16(b: ByteArray, p: Int) = (b[p].toInt() and 0xff) or ((b[p + 1].toInt()) shl 8)
    private fun le32(b: ByteArray, p: Int) = (b[p].toInt() and 0xff) or ((b[p + 1].toInt() and 0xff) shl 8) or
        ((b[p + 2].toInt() and 0xff) shl 16) or ((b[p + 3].toInt() and 0xff) shl 24)

    // WAV（RIFF）を読み、モノラル16bitにそろえる
    private fun readWav(f: File): Pcm? {
        if (!f.exists() || f.length() < 44) return null
        val b = f.readBytes()
        if (String(b, 0, 4, Charsets.US_ASCII) != "RIFF" || String(b, 8, 4, Charsets.US_ASCII) != "WAVE") return null
        var p = 12
        var rate = 0
        var ch = 1
        var bits = 16
        var dataOff = -1
        var dataLen = 0
        while (p + 8 <= b.size) {
            val cid = String(b, p, 4, Charsets.US_ASCII)
            val size = le32(b, p + 4)
            val body = p + 8
            if (cid == "fmt " && body + 16 <= b.size) {
                ch = le16(b, body + 2).coerceAtLeast(1)
                rate = le32(b, body + 4)
                bits = le16(b, body + 14)
            } else if (cid == "data") {
                dataOff = body
                val rest = b.size - body
                dataLen = if (size <= 0 || size > rest) rest else size
                break
            }
            if (size < 0) break
            p = body + size + (size and 1)
        }
        if (dataOff < 0 || rate <= 0) return null
        val bytesPer = if (bits == 8) 1 else 2
        val frames = dataLen / (bytesPer * ch)
        val out = ShortArray(frames)
        for (i in 0 until frames) {
            var sum = 0
            for (c in 0 until ch) {
                val q = dataOff + (i * ch + c) * bytesPer
                sum += if (bits == 8) (((b[q].toInt() and 0xff) - 128) shl 8) else (le16(b, q).toShort().toInt())
            }
            out[i] = (sum / ch).toShort()
        }
        return Pcm(rate, out)
    }

    private fun resample(src: ShortArray, from: Int, to: Int): ShortArray {
        if (src.isEmpty() || from == to) return src
        val n = (src.size.toLong() * to / from).toInt().coerceAtLeast(1)
        val out = ShortArray(n)
        for (i in 0 until n) {
            val x = i.toDouble() * from / to
            val i0 = x.toInt().coerceAtMost(src.size - 1)
            val i1 = (i0 + 1).coerceAtMost(src.size - 1)
            val f = x - i0
            out[i] = (src[i0] * (1 - f) + src[i1] * f).toInt().toShort()
        }
        return out
    }

    // AAC（.m4a）へ少しずつ書く（900問でも全体をメモリに持たない）
    private class AacWriter(file: File, val rate: Int) {
        private val codec: MediaCodec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        private val muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        private val info = MediaCodec.BufferInfo()
        private var track = -1
        private var started = false
        private var samples = 0L

        init {
            val fmt = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, 1).apply {
                setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
                setInteger(MediaFormat.KEY_BIT_RATE, 32000)
                setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
            }
            codec.configure(fmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            codec.start()
        }

        fun positionMs(): Long = samples * 1000 / rate

        fun write(s: ShortArray, len: Int = s.size) {
            var off = 0
            var idle = 0
            while (off < len) {
                val idx = codec.dequeueInputBuffer(10000)
                if (idx >= 0) {
                    val buf = codec.getInputBuffer(idx)!!
                    buf.clear()
                    buf.order(ByteOrder.LITTLE_ENDIAN)
                    val n = minOf(len - off, buf.capacity() / 2)
                    buf.asShortBuffer().put(s, off, n)
                    codec.queueInputBuffer(idx, 0, n * 2, samples * 1_000_000 / rate, 0)
                    samples += n
                    off += n
                    idle = 0
                } else if (++idle > 3000) throw Exception("音声の変換が止まりました")
                drain(false)
            }
        }

        fun silence(ms: Long) {
            var left = ms * rate / 1000
            while (left > 0) {
                val n = minOf(left, ZERO.size.toLong()).toInt()
                write(ZERO, n)
                left -= n
            }
        }

        private fun drain(eos: Boolean) {
            var tries = 0
            while (true) {
                val idx = codec.dequeueOutputBuffer(info, if (eos) 10000 else 0)
                when {
                    idx == MediaCodec.INFO_TRY_AGAIN_LATER -> {
                        if (!eos || ++tries > 500) return
                    }
                    idx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        if (!started) {
                            track = muxer.addTrack(codec.outputFormat)
                            muxer.start()
                            started = true
                        }
                    }
                    idx >= 0 -> {
                        val buf = codec.getOutputBuffer(idx)
                        if ((info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) info.size = 0
                        if (info.size > 0 && started && buf != null) {
                            buf.position(info.offset)
                            buf.limit(info.offset + info.size)
                            muxer.writeSampleData(track, buf, info)
                        }
                        codec.releaseOutputBuffer(idx, false)
                        if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) return
                    }
                }
            }
        }

        fun finish() {
            var tries = 0
            while (true) {
                val idx = codec.dequeueInputBuffer(10000)
                if (idx >= 0) {
                    codec.queueInputBuffer(idx, 0, 0, samples * 1_000_000 / rate, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                    break
                }
                drain(false)
                if (++tries > 500) break
            }
            drain(true)
            try { codec.stop() } catch (e: Exception) { }
            codec.release()
            if (started) muxer.stop()
            muxer.release()
        }

        fun abort() {
            try { codec.release() } catch (e: Exception) { }
            try { muxer.release() } catch (e: Exception) { }
        }
    }

    // ── 再生 ──────────────────────────────────────────────
    @PluginMethod
    fun play(call: PluginCall) {
        val id = safeId(call.getString("id"))
        val f = if (id == null) null else File(tracksDir(), "$id.m4a")
        if (f == null || !f.exists()) { call.reject("音声ファイルが見つかりません（消えたか、別の端末で作ったものです）", "missing"); return }
        val markers = call.getArray("markers")
        val list = mutableListOf<Long>()
        if (markers != null) for (i in 0 until markers.length()) list.add(markers.optLong(i))
        activity.runOnUiThread {
            try {
                TrackPlayer.play(
                    id!!, f, (call.getInt("positionMs") ?: 0).toLong(),
                    (call.getFloat("rate") ?: 1f), call.getBoolean("loop") ?: false, list
                )
                call.resolve(TrackPlayer.status())
            } catch (e: Exception) {
                call.reject(e.message ?: "再生できませんでした")
            }
        }
    }

    @PluginMethod
    fun pause(call: PluginCall) { activity.runOnUiThread { TrackPlayer.pause(); call.resolve(TrackPlayer.status()) } }

    @PluginMethod
    fun resume(call: PluginCall) { activity.runOnUiThread { TrackPlayer.resume(); call.resolve(TrackPlayer.status()) } }

    @PluginMethod
    fun seek(call: PluginCall) {
        activity.runOnUiThread { TrackPlayer.seek((call.getInt("positionMs") ?: 0).toLong()); call.resolve(TrackPlayer.status()) }
    }

    @PluginMethod
    fun step(call: PluginCall) {
        activity.runOnUiThread { TrackPlayer.step(call.getInt("dir") ?: 1); call.resolve(TrackPlayer.status()) }
    }

    @PluginMethod
    fun setRate(call: PluginCall) {
        activity.runOnUiThread { TrackPlayer.setRate(call.getFloat("rate") ?: 1f); call.resolve(TrackPlayer.status()) }
    }

    @PluginMethod
    fun setLoop(call: PluginCall) {
        activity.runOnUiThread { TrackPlayer.setLoop(call.getBoolean("loop") ?: false); call.resolve(TrackPlayer.status()) }
    }

    @PluginMethod
    fun stop(call: PluginCall) { activity.runOnUiThread { TrackPlayer.release(); call.resolve(TrackPlayer.status()) } }

    @PluginMethod
    fun status(call: PluginCall) { activity.runOnUiThread { call.resolve(TrackPlayer.status()) } }

    // 作っている途中か・できあがったか（画面を読み込み直したあとに、続きを出す・結果を拾うため）
    @PluginMethod
    fun meta(call: PluginCall) {
        val id = safeId(call.getString("id"))
        if (id == null) { call.resolve(JSObject().put("state", "none")); return }
        val j = job
        if (j != null && j.id == id) {
            call.resolve(JSObject().put("state", "building").put("done", j.done).put("total", j.total))
            return
        }
        val f = File(tracksDir(), "$id.json")
        if (f.exists()) {
            try { call.resolve(JSObject().put("state", "done").put("result", JSObject(f.readText()))); return } catch (e: Exception) { }
        }
        call.resolve(JSObject().put("state", "none"))
    }

    // ── ファイル ──────────────────────────────────────────
    @PluginMethod
    fun info(call: PluginCall) {
        val ids = call.getArray("ids") ?: JSArray()
        val ret = JSObject()
        for (i in 0 until ids.length()) {
            val id = safeId(ids.optString(i)) ?: continue
            val f = File(tracksDir(), "$id.m4a")
            ret.put(id, if (f.exists()) f.length() else -1)
        }
        call.resolve(JSObject().put("files", ret))
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        val id = safeId(call.getString("id"))
        if (id == null) { call.resolve(); return }
        activity.runOnUiThread {
            if (TrackPlayer.currentId == id) TrackPlayer.release()
            File(tracksDir(), "$id.m4a").delete()
            File(tracksDir(), "$id.json").delete()
            call.resolve()
        }
    }

    @PluginMethod
    fun exportToMusic(call: PluginCall) {
        val id = safeId(call.getString("id"))
        val src = if (id == null) null else File(tracksDir(), "$id.m4a")
        if (src == null || !src.exists()) { call.reject("音声ファイルが見つかりません"); return }
        val name = (call.getString("name") ?: id!!).replace(Regex("[\\\\/:*?\"<>|\\n\\r]"), "_").take(80) + ".m4a"
        exec.execute {
            try {
                val ret = JSObject()
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val resolver = context.contentResolver
                    val values = ContentValues().apply {
                        put(MediaStore.Audio.Media.DISPLAY_NAME, name)
                        put(MediaStore.Audio.Media.MIME_TYPE, "audio/mp4")
                        put(MediaStore.Audio.Media.RELATIVE_PATH, Environment.DIRECTORY_MUSIC + "/鍼灸国試")
                        put(MediaStore.Audio.Media.IS_PENDING, 1)
                    }
                    val uri = resolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values)
                        ?: throw Exception("書き出し先を作れませんでした")
                    try {
                        resolver.openOutputStream(uri)?.use { o -> src.inputStream().use { it.copyTo(o) } }
                            ?: throw Exception("書き出し先に書き込めませんでした")
                        resolver.update(uri, ContentValues().apply { put(MediaStore.Audio.Media.IS_PENDING, 0) }, null, null)
                    } catch (e: Exception) {
                        try { resolver.delete(uri, null, null) } catch (x: Exception) { }
                        throw e
                    }
                    ret.put("location", "ミュージック／鍼灸国試")
                } else {
                    val dir = context.getExternalFilesDir(Environment.DIRECTORY_MUSIC) ?: throw Exception("書き出し先がありません")
                    dir.mkdirs()
                    val f = File(dir, name)
                    src.copyTo(f, overwrite = true)
                    ret.put("location", f.absolutePath)
                }
                ret.put("filename", name)
                call.resolve(ret)
            } catch (e: Exception) {
                call.reject(e.message ?: "書き出せませんでした")
            }
        }
    }

    override fun handleOnDestroy() {
        val act = activity
        if (act != null && !act.isChangingConfigurations) {
            job?.let { it.canceled = true; it.queue.put(End) }
            TrackPlayer.release()
        }
        if (instance === this) instance = null
        super.handleOnDestroy()
    }

    companion object {
        @Volatile var instance: AudioTrackPlugin? = null
        fun emitState(data: JSObject) { instance?.emit("trackState", data) }
    }
}

/** 作った音声ファイルの再生（アプリに1つだけ）。 */
object TrackPlayer {
    private var appCtx: Context? = null
    private var mp: MediaPlayer? = null
    var currentId: String? = null
        private set
    private var rate = 1f
    private var looping = false
    private var markers: List<Long> = emptyList()
    private var pausedByFocus = false
    private var focusReq: AudioFocusRequest? = null
    private val main = Handler(Looper.getMainLooper())

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        main.post {
            when (change) {
                // 電話・音声アシスタントなどで一時的に取られた時は止め、戻ったら続きから
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                    if (mp?.isPlaying == true) { pausedByFocus = true; pause() }
                }
                AudioManager.AUDIOFOCUS_GAIN -> if (pausedByFocus) { pausedByFocus = false; resume() }
                // ほかのアプリが音楽を流し始めた（永続的に取られた）時は止めない（ポモドーロの曲と一緒に聞けるように）
            }
        }
    }

    fun init(ctx: Context) {
        if (appCtx != null) return
        appCtx = ctx
        // イヤホン（Bluetooth を含む）が外れたら止める（スピーカーから急に鳴り出さないように）
        val r = object : BroadcastReceiver() {
            override fun onReceive(c: Context, intent: Intent) {
                if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY && mp?.isPlaying == true) main.post { pause() }
            }
        }
        val filter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ctx.registerReceiver(r, filter, Context.RECEIVER_EXPORTED)
            else ctx.registerReceiver(r, filter)
        } catch (e: Exception) { }
    }

    private fun am(): AudioManager? = appCtx?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

    @Suppress("DEPRECATION")
    private fun requestFocus() {
        val a = am() ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val req = focusReq ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attrs())
                    .setOnAudioFocusChangeListener(focusListener)
                    .build().also { focusReq = it }
                a.requestAudioFocus(req)
            } else {
                a.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
            }
        } catch (e: Exception) { }
    }

    @Suppress("DEPRECATION")
    private fun abandonFocus() {
        val a = am() ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusReq?.let { a.abandonAudioFocusRequest(it) }
            } else {
                a.abandonAudioFocus(focusListener)
            }
        } catch (e: Exception) { }
    }

    private fun attrs(): AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    fun play(id: String, file: File, positionMs: Long, rate0: Float, loop: Boolean, marks: List<Long>) {
        release()
        val ctx = appCtx ?: throw Exception("再生の準備ができていません")
        val p = MediaPlayer()
        p.setAudioAttributes(attrs())
        p.setWakeMode(ctx, PowerManager.PARTIAL_WAKE_LOCK)
        p.setDataSource(file.path)
        p.prepare()
        p.isLooping = loop
        p.setOnCompletionListener {
            if (!looping) {
                abandonFocus()
                AudioTrackPlugin.emitState(status().put("ended", true))
            }
        }
        p.setOnErrorListener { _, _, _ ->
            AudioTrackPlugin.emitState(status().put("error", "再生中に問題が起きました"))
            true
        }
        mp = p
        currentId = id
        markers = marks
        looping = loop
        rate = rate0.coerceIn(0.5f, 3f)
        if (positionMs > 0) p.seekTo(positionMs.coerceIn(0, p.duration.toLong()).toInt())
        requestFocus()
        p.start()
        applyRate()
        AudioTrackPlugin.emitState(status())
    }

    private fun applyRate() {
        val p = mp ?: return
        try {
            val wasPlaying = p.isPlaying
            p.playbackParams = p.playbackParams.setSpeed(rate)
            // 止まっている時に速さを変えると再生が始まってしまう端末がある
            if (!wasPlaying && p.isPlaying) p.pause()
        } catch (e: Exception) { }
    }

    fun pause() {
        val p = mp ?: return
        try { if (p.isPlaying) p.pause() } catch (e: Exception) { }
        AudioTrackPlugin.emitState(status())
    }

    fun resume() {
        val p = mp ?: return
        try {
            requestFocus()
            if (!p.isPlaying) p.start()
            applyRate()
        } catch (e: Exception) { }
        pausedByFocus = false
        AudioTrackPlugin.emitState(status())
    }

    fun seek(ms: Long) {
        val p = mp ?: return
        try { p.seekTo(ms.coerceIn(0, p.duration.toLong()).toInt()) } catch (e: Exception) { }
        AudioTrackPlugin.emitState(status())
    }

    // 前の問題／次の問題へ（作った時に覚えた、各問題の始まりの時刻へ）
    fun step(dir: Int) {
        val p = mp ?: return
        val pos = try { p.currentPosition.toLong() } catch (e: Exception) { 0L }
        if (markers.isEmpty()) { seek(pos + dir * 15000L); return }
        val target = if (dir > 0) markers.firstOrNull { it > pos + 300 } ?: return
        else {
            // 今の問題の始まりから2秒以上たっていれば、今の問題の頭へ。そうでなければ1つ前へ
            val cur = markers.lastOrNull { it <= pos } ?: 0L
            if (pos - cur > 2000) cur else (markers.lastOrNull { it < cur } ?: 0L)
        }
        seek(target)
    }

    fun setRate(r: Float) { rate = r.coerceIn(0.5f, 3f); applyRate(); AudioTrackPlugin.emitState(status()) }

    fun setLoop(l: Boolean) {
        looping = l
        try { mp?.isLooping = l } catch (e: Exception) { }
        AudioTrackPlugin.emitState(status())
    }

    fun release() {
        val p = mp
        mp = null
        currentId = null
        markers = emptyList()
        pausedByFocus = false
        if (p != null) {
            try { p.stop() } catch (e: Exception) { }
            try { p.release() } catch (e: Exception) { }
            abandonFocus()
            AudioTrackPlugin.emitState(status().put("stopped", true))
        }
    }

    fun status(): JSObject {
        val p = mp
        val o = JSObject()
        o.put("id", currentId)
        o.put("playing", try { p?.isPlaying == true } catch (e: Exception) { false })
        o.put("positionMs", try { p?.currentPosition ?: 0 } catch (e: Exception) { 0 })
        o.put("durationMs", try { p?.duration ?: 0 } catch (e: Exception) { 0 })
        o.put("rate", rate.toDouble())
        o.put("loop", looping)
        return o
    }

    // 通知・ロック画面・イヤホンのボタン。音声ファイルを読み込んでいる間はこちらで受ける（true を返す）
    fun handleControl(action: String): Boolean {
        val p = mp ?: return false
        main.post {
            when (action) {
                "playPause" -> if (p.isPlaying) pause() else resume()
                "pause" -> pause()
                "play" -> resume()
                "next" -> step(1)
                "prev" -> step(-1)
            }
        }
        return true
    }
}
