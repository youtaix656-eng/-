package com.youtaix656.shinkyu;

import android.content.Intent;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 自作プラグイン（音声学習×連結学習の背景再生用フォアグラウンドサービス橋渡し）は
        // super.onCreate()より前に登録する（Capacitorの既定の作法）。
        registerPlugin(BackgroundAudioPlugin.class);
        // バックアップなどのファイル書き出し（WebView では <a download> が効かないため）
        registerPlugin(BackupFilePlugin.class);
        // 読み上げ（WebView には speechSynthesis が無いため、Android 本体の TextToSpeech を使う）
        registerPlugin(NativeTtsPlugin.class);
        // 音声認識（WebView には SpeechRecognition が無いため、Android 本体の SpeechRecognizer を使う）
        registerPlugin(NativeSttPlugin.class);
        registerPlugin(NativePrefsPlugin.class);
        // 印刷（WebView では window.open／window.print が使えないため）
        registerPlugin(NativePrintPlugin.class);
        // 音声学習の束を音声ファイル（.m4a）に書き出して、何度も聞けるようにする
        registerPlugin(AudioTrackPlugin.class);
        super.onCreate(savedInstanceState);

        // 音量ボタンで「メディアの音量」（読み上げの音量）を変えられるようにする
        setVolumeControlStream(AudioManager.STREAM_MUSIC);

        // 画面（WebView）の中身を動かしている別のプロセスが、メモリ不足で端末に止められた時。
        // 何もしないとアプリごと落ちて、読み上げが途中で止まる。落とさずに画面を作り直し、
        // 次に開いた時に「止められたので読み込み直した」と知らせる（続きの位置は1問ごとに保存済み）。
        if (getBridge() != null) {
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                    BackgroundAudioPlugin.markRendererGone(MainActivity.this);
                    try {
                        startService(new Intent(MainActivity.this, BackgroundAudioService.class)
                            .setAction(BackgroundAudioService.ACTION_STOP));
                    } catch (Exception e) {
                        // noop
                    }
                    runOnUiThread(MainActivity.this::recreate);
                    return true;
                }
            });
        }

        // 戻るボタンでアプリを閉じない（閉じると再生中の音声学習が止まる）。
        // このアプリは画面の切り替えを履歴に積まないので、戻れない時は裏に回すだけにする。
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv != null && wv.canGoBack()) wv.goBack();
                else moveTaskToBack(true);
            }
        });
    }

    @Override
    public void onStart() {
        super.onStart();
        // 休憩明けの自動再開・合図音など、ボタンを押さずに鳴らす音を止めない
        try {
            getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
        } catch (Exception e) {
            // noop
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        // 音声学習の再生中（フォアグラウンドサービスが動いている間）は、裏に回っても
        // WebView の JS を止めない（止まると次の問題へ進めない）。
        if (BackgroundAudioService.getRunning() || BackgroundAudioService.getRequested()) {
            try {
                WebView wv = getBridge().getWebView();
                wv.onResume();
                wv.resumeTimers();
                // 画面が見えていない間は、端末が中身のプロセスの優先度を下げ、メモリが足りないと
                // 先に止めてしまう（読み上げが途中で止まる原因の1つ）。再生中は下げさせない。
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
                }
            } catch (Exception e) {
                // noop
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        // 画面に戻ったら、ふだんの優先度の決め方に戻す
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && getBridge() != null) {
                getBridge().getWebView().setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
            }
        } catch (Exception e) {
            // noop
        }
    }
}
