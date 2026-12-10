// 音声学習の束（10・20・60・300・900問）を音声ファイルにして、何度でも聞く（2026-12-08）。
// アプリ版（Android）だけ。作る・再生は lib/audioTracks.js → android/.../AudioTrackPlugin.kt。
import { useEffect, useState } from 'react';
import * as tr from '../lib/audioTracks.js';

const RATES = [1, 1.25, 1.5, 2];

export default function AudioTracksCard({ makeRequest, questionCount = 0, rate = 1, onToast }) {
  const native = tr.canMakeTracks();
  const [tracks, setTracks] = useState(() => tr.loadTracks());
  const [missing, setMissing] = useState({}); // id → true（ファイルが端末に無い）
  const [progress, setProgress] = useState(() => tr.getBuildState()); // {done, total, title}
  const [st, setSt] = useState(null); // 再生の状態（端末から）
  const [playRate, setPlayRate] = useState(() => tr.loadTrackPrefs().rate);
  const [loop, setLoop] = useState(() => tr.loadTrackPrefs().loop);
  const [dragMs, setDragMs] = useState(null);
  const [busyId, setBusyId] = useState(null);

  // 作っている途中の進み具合（画面を離れて戻っても続きを出す）。画面が無い間に終わった結果も知らせる
  useEffect(() => {
    const off = tr.subscribeBuild((v) => { setProgress(v); if (!v) setTracks(tr.loadTracks()); });
    const r = tr.takeLastBuildResult();
    if (r) {
      setTracks(tr.loadTracks());
      onToast?.(r.ok ? `✅ 「${r.track.title}」を作りました` : (r.canceled ? '作るのをやめました' : `⚠️ 作れませんでした：${r.error}`));
    }
    // 作っている途中で画面が読み込み直されていたら、続きを出す（終わっていれば一覧へ拾う）
    tr.recoverPendingBuild().then((x) => {
      if (!x) return;
      setTracks(tr.loadTracks());
      onToast?.(x.ok ? `✅ 「${x.track.title}」を作りました` : (x.canceled ? '作るのをやめました' : `⚠️ 作れませんでした：${x.error}`));
    });
    return off;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ファイルが端末に残っているか（アプリを入れ直す・端末を変えると無くなる）
  // （位置を残すたびに一覧が新しくなるので、確かめ直すのはファイルの顔ぶれが変わった時だけ）
  const idsKey = tracks.map((t) => t.id).join(',');
  useEffect(() => {
    if (!native || !idsKey) return undefined;
    let alive = true;
    const ids = idsKey.split(',');
    tr.trackFilesInfo(ids).then((files) => {
      if (!alive) return;
      const m = {};
      ids.forEach((id) => { if (files[id] === -1) m[id] = true; });
      setMissing(m);
    });
    return () => { alive = false; };
  }, [native, idsKey]);

  // 再生の状態。どこまで聞いたかを覚えて、次に開いた時にそこから再生する
  useEffect(() => {
    if (!native) return undefined;
    let alive = true;
    tr.trackStatus().then((s) => { if (alive && s?.id) setSt(s); });
    const off = tr.onTrackState((d) => {
      if (!alive) return;
      if (d.stopped || !d.id) { setSt(null); setTracks(tr.loadTracks()); return; }
      setSt(d);
      // どこまで聞いたかは lib/audioTracks.js が残す。止めた・聞き終えた時だけ一覧を読み直す
      if (d.ended || !d.playing) setTimeout(() => { if (alive) setTracks(tr.loadTracks()); }, 300);
      if (d.ended) onToast?.('🎧 音声ファイルを最後まで聞きました');
      if (d.error) onToast?.(`⚠️ ${d.error}`);
    });
    return () => { alive = false; off(); };
  }, [native]); // eslint-disable-line react-hooks/exhaustive-deps

  // 再生中は、つまみを動かすため1秒ごとに位置を聞く
  useEffect(() => {
    if (!st?.playing) return undefined;
    const t = setInterval(() => { tr.trackStatus().then((s) => { if (s?.id) setSt(s); }); }, 1000);
    return () => clearInterval(t);
  }, [st?.playing]);

  if (!native) {
    return (
      <div style={{ marginTop: 8 }}>
        <p className="hint">
          ブラウザ版では作れません（ブラウザの読み上げは、音を取り出してファイルにできないため）。
          アプリ版（Android）で使えます。ブラウザ版で何度も聞く時は、件数を選んで「繰り返し」をオンにしてください。
        </p>
      </div>
    );
  }

  const estSec = questionCount * 25 / Math.max(0.5, rate);
  const tooMany = questionCount > tr.TRACK_MAX_QUESTIONS;
  const building = !!progress;

  const make = async () => {
    if (building) return;
    const req = makeRequest?.();
    if (!req || req.error) { onToast?.(req?.error || '読み上げる問題がありません'); return; }
    if (req.questions > tr.TRACK_MAX_QUESTIONS) {
      onToast?.(`${tr.TRACK_MAX_QUESTIONS}問までです。件数（10・20・60・300・900）を選んでください`);
      return;
    }
    const sec = tr.estimateSegmentsSec(req.segments);
    if (sec > 30 * 60 && !window.confirm(
      `約${Math.round(sec / 60)}分・約${tr.formatMB(tr.estimateTrackBytes(sec))}の音声ファイルを作ります。`
      + `作るのにも同じくらいの時間がかかることがあります。作っている間は、この画面を開いたままにしてください。作りますか？`,
    )) return;
    const r = await tr.buildTrack({ title: req.title, segments: req.segments, total: req.total });
    if (r.ok) {
      setTracks(tr.loadTracks());
      onToast?.(`✅ 「${r.track.title}」を作りました（${tr.formatDuration(r.track.durationMs)}${r.track.skipped ? `・読めなかった文${r.track.skipped}個` : ''}）${r.track.build ? `　${tr.buildSummary(r.track.build)}` : ''}`);
    } else if (r.canceled) {
      onToast?.('作るのをやめました');
    } else {
      onToast?.(`⚠️ ${r.error}`);
    }
  };

  const play = async (t) => {
    if (missing[t.id]) { onToast?.('このファイルは端末にありません（アプリを入れ直した等）。消して作り直してください'); return; }
    try {
      setBusyId(t.id);
      const s = await tr.playTrack(t, { rate: playRate, loop });
      setTracks(tr.loadTracks());
      if (s) setSt(s);
    } catch (e) {
      if (e?.code === 'missing' || /見つかりません/.test(e?.message || '')) setMissing((m) => ({ ...m, [t.id]: true }));
      onToast?.(`⚠️ ${e?.message || '再生できませんでした'}`);
    } finally {
      setBusyId(null);
    }
  };
  const toggle = async (t) => {
    if (st?.id === t.id) {
      const s = st.playing ? await tr.pauseTrack() : await tr.resumeTrack();
      if (s) setSt(s);
      return;
    }
    await play(t);
  };
  const remove = async (t) => {
    if (!window.confirm(`「${t.title}」を消しますか？（端末の中のファイルも消えます。戻せません）`)) return;
    setTracks(await tr.removeTrack(t.id));
    if (st?.id === t.id) setSt(null);
  };
  const doExport = async (t) => {
    setBusyId(t.id);
    const r = await tr.exportTrack(t);
    setBusyId(null);
    onToast?.(r.ok ? `🎵 「${r.location}」に書き出しました（ほかの音楽アプリでも聞けます）` : `⚠️ ${r.error}`);
  };
  const changeRate = async (r) => {
    setPlayRate(r);
    tr.saveTrackPrefs({ rate: r });
    if (st?.id) { const s = await tr.setTrackRate(r); if (s) setSt(s); }
  };
  const changeLoop = async () => {
    const v = !loop;
    setLoop(v);
    tr.saveTrackPrefs({ loop: v });
    if (st?.id) { const s = await tr.setTrackLoop(v); if (s) setSt(s); }
  };

  return (
    <div style={{ marginTop: 8 }}>
      <p className="hint">
        いま選んでいる束（件数チップの10・20・60・300・900問など）を、端末の読み上げで1つの音声ファイルにします。
        今の速さ・間・読み方のまま入ります。作ったあとは、画面を消しても・電波が無くても、何度でも聞けます。
        一度作った文の音は端末に残して使い回すので、同じ問題をもう一度作る時は速くなります（速さを変えると作り直しになります）。声は作るのが軽い「ふつうの品質」の声に固定し、考える間は3秒にそろえます。
        1問の中（問題文・選択肢）に同じ読みで字の違う言葉が2つ以上ある時は、その言葉のすぐあとに区別の言い方を入れます（例：少海、すくないうみのしょうかい）。
      </p>
      {!building && (
        <button type="button" className="btn primary block" disabled={questionCount === 0 || tooMany} onClick={make}>
          ⬇️ この束を音声ファイルにする（{questionCount}問・約{Math.max(1, Math.round(estSec / 60))}分・約{tr.formatMB(tr.estimateTrackBytes(estSec))}）
        </button>
      )}
      {questionCount === 0 && <p className="hint">先に読み上げる問題を選んでください（科目・件数など）。</p>}
      {tooMany && <p className="hint">⚠️ {questionCount}問は多すぎます。件数（10・20・60・300・900）を選んでください。</p>}
      {building && (
        <div className="card" style={{ marginTop: 8 }} role="status" aria-live="polite">
          <p style={{ margin: 0 }}><strong>作っています…</strong>（{progress.done} / {progress.total}問）</p>
          <div className="progress" style={{ margin: '8px 0' }}>
            <span style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
          </div>
          <p className="hint">この画面を開いたままにしてください（画面を消しても作り続けます）。</p>
          <button type="button" className="btn ghost sm" onClick={() => tr.cancelBuild()}>やめる</button>
        </div>
      )}

      {tracks.length > 0 && (
        <>
          <h3 style={{ fontSize: 15, margin: '14px 0 6px' }}>🎵 作った音声ファイル（{tracks.length}）</h3>
          <div className="btn-row" style={{ flexWrap: 'wrap', marginBottom: 6 }}>
            <span className="hint" style={{ alignSelf: 'center' }}>速さ</span>
            {RATES.map((r) => (
              <button key={r} type="button" className={`chip${playRate === r ? ' active' : ''}`} aria-pressed={playRate === r} onClick={() => changeRate(r)}>{r}×</button>
            ))}
            <button type="button" className={`chip${loop ? ' active' : ''}`} aria-pressed={loop} onClick={changeLoop}>🔁 くり返し</button>
          </div>
          <ul className="list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {tracks.map((t) => {
              const cur = st?.id === t.id;
              const dur = (cur && st.durationMs) || t.durationMs || 0;
              const pos = cur ? (dragMs ?? st.positionMs ?? 0) : (t.positionMs || 0);
              return (
                <li key={t.id} className="card" style={{ marginBottom: 8, padding: 10 }}>
                  <div style={{ fontWeight: 600, wordBreak: 'break-all' }}>{t.title}</div>
                  <div className="hint">
                    {t.count}問・{tr.formatDuration(t.durationMs)}・{tr.formatMB(t.bytes)}
                    {t.positionMs > 0 && !cur ? `・続き ${tr.formatDuration(t.positionMs)}から` : ''}
                    {missing[t.id] ? '・⚠️ ファイルがありません' : ''}
                  </div>
                  {t.build && <div className="hint" style={{ fontSize: 12 }}>⏱ {tr.buildSummary(t.build)}</div>}
                  {cur && (
                    <input
                      type="range" min={0} max={Math.max(1, dur)} step={1000} value={Math.min(pos, dur)}
                      aria-label="再生位置"
                      style={{ width: '100%', margin: '6px 0' }}
                      onChange={(e) => setDragMs(Number(e.target.value))}
                      onPointerUp={() => { if (dragMs != null) { tr.seekTrack(dragMs); setDragMs(null); } }}
                      onKeyUp={() => { if (dragMs != null) { tr.seekTrack(dragMs); setDragMs(null); } }}
                      onBlur={() => setDragMs(null)}
                    />
                  )}
                  {cur && <div className="hint">{tr.formatDuration(pos)} / {tr.formatDuration(dur)}</div>}
                  <div className="btn-row" style={{ flexWrap: 'wrap', marginTop: 6 }}>
                    {cur && <button type="button" className="btn ghost sm" onClick={() => tr.stepTrack(-1)} aria-label="前の問題へ">◀ 前の問題</button>}
                    <button type="button" className="btn primary sm" disabled={busyId === t.id || missing[t.id]} onClick={() => toggle(t)}>
                      {cur && st.playing ? '⏸ 止める' : '▶ 聞く'}
                    </button>
                    {cur && <button type="button" className="btn ghost sm" onClick={() => tr.stepTrack(1)} aria-label="次の問題へ">次の問題 ▶</button>}
                    {cur && <button type="button" className="btn ghost sm" onClick={async () => { await tr.stopTrack(); setSt(null); setTracks(tr.loadTracks()); }}>■ 閉じる</button>}
                    {!missing[t.id] && <button type="button" className="btn ghost sm" disabled={busyId === t.id} onClick={() => doExport(t)}>🎵 ミュージックへ書き出す</button>}
                    <button type="button" className="btn ghost sm" onClick={() => remove(t)}>🗑 消す</button>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="hint">
            ファイルは端末の中だけにあり、バックアップ・別の端末には入りません。聞いても○△✕の記録には数えません
            （記録したい時はふつうの音声学習で聞いてください）。通知・ロック画面・イヤホンのボタンでも止める・前後の問題へ移れます。
          </p>
        </>
      )}
    </div>
  );
}
