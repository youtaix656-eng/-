import { useEffect, useRef, useState } from 'react';
import * as engine from '../lib/audioEngine.js';
import { useAudioEngine } from '../lib/audioEngine.js';
import {
  loadAudioHistory, subscribeAudioHistory, deleteAudioHistory, clearAutoHistory,
  historyTitle, positionText, historyTimeText, saveCurrentAsPinned, currentReviewTitle, AUDIO_PINNED_MAX,
  pinHistoryEntry, currentHistoryKey, heardCount, PROTECTED_HISTORY_KEYS,
  AUDIO_HISTORY_SAVE_FAILED, OPEN_AUDIO_HISTORY,
} from '../lib/audioPlayHistory.js';
import { nativeTakeRecovered } from '../lib/nativeBridge.js';

// 端末の側で止めた理由（audioEngine.js の stopNote）。黙って止まったように見せない
const STOP_NOTES = {
  call: '📞 電話のため止めました。電話が終わると続きから再生します',
  callEnd: '📞 電話が終わったので、続きから再生します',
  noisy: '🎧 イヤホンが外れたので止めました。▶で続きから再生します',
  button: '⏸ イヤホン・ロック画面のボタンで止まりました。▶で続きから再生します',
  failing: '⚠️ 読み上げが続けて失敗したので止めました。端末の読み上げの設定（日本語の音声データ）を確かめてから▶で続きから再生してください',
};

// どの画面からでも表示される音声ミニプレーヤー。
// 音声学習で再生を始めた後に他の画面へ移っても、ここから停止・スキップできる。
// 2026-11-15（ユーザー指定）：①問題番号を出す ②アプリを閉じて開き直しても、最後に聞いていた
// ところを出す（▶でそこから再開） ③再生履歴を持ち、押すとその位置へ飛ぶ。
// ※ アプリを閉じている間は音は鳴らない。開き直した時に「続きから」を出すだけ。
export default function MiniPlayer({ hidden, onOpen, onJump, lifted }) {
  const snap = useAudioEngine();
  const [history, setHistory] = useState(() => loadAudioHistory());
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [savedNote, setSavedNote] = useState('');
  // 知らせの消える時刻は1つだけ（続けて2回押すと、1回目の消す予約が2回目の知らせを早く消していた）
  const noteTimerRef = useRef(null);
  const showNote = (text, ms = 5000) => {
    setSavedNote(text);
    clearTimeout(noteTimerRef.current);
    noteTimerRef.current = setTimeout(() => setSavedNote(''), ms);
  };
  // 止めた理由（電話・イヤホンが外れた・続けて読めなかった）を知らせる
  const stopSeq = snap.stopNote?.seq || 0;
  useEffect(() => {
    if (!stopSeq) return;
    const t = STOP_NOTES[snap.stopNote?.reason];
    if (t) showNote(t, 10000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopSeq]);
  // アプリ版：画面の中身が端末に止められて作り直した時は、開いた時に一度だけ知らせる
  useEffect(() => {
    let alive = true;
    nativeTakeRecovered().then((r) => {
      if (alive && r) showNote('🔄 端末のメモリ不足で画面が止められたため、読み込み直しました。下のバーの▶で前回の続きから再生できます', 15000);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => clearTimeout(noteTimerRef.current), []);
  const noteForPin = (e) => (e?.error === 'full'
    ? `保存した所が${AUDIO_PINNED_MAX}件でいっぱいです。🕘の「保存した所」から要らないものを消してから保存してください`
    : e ? `💾 保存しました：${historyTitle(e)}（${positionText(e)}）。🕘の「保存した所」から開けます`
      : 'この読み上げ方は保存できません（連結学習モード・キーワード単位の読み上げ）');
  const saveHere = () => showNote(noteForPin(saveCurrentAsPinned()));
  useEffect(() => subscribeAudioHistory(setHistory), []);
  // ✕で閉じたあとでも、音声学習の画面の「🕘 再生履歴を開く」から戻れるように
  useEffect(() => {
    const onOpen = () => { setDismissed(false); setOpen(true); };
    window.addEventListener(OPEN_AUDIO_HISTORY, onOpen);
    return () => window.removeEventListener(OPEN_AUDIO_HISTORY, onOpen);
  }, []);
  // 履歴を端末に書けなかった時に黙らない（1分に1回まで）
  const failNoteAtRef = useRef(0);
  useEffect(() => {
    const onFail = () => {
      if (Date.now() - failNoteAtRef.current < 60000) return;
      failNoteAtRef.current = Date.now();
      showNote('⚠️ 再生履歴を端末に保存できませんでした（保存の空きが足りない可能性があります）。💾の要らないものを消すと直ることがあります');
    };
    window.addEventListener(AUDIO_HISTORY_SAVE_FAILED, onFail);
    return () => window.removeEventListener(AUDIO_HISTORY_SAVE_FAILED, onFail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 履歴の一覧は Esc でも閉じる
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (ev) => { if (ev.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const live = snap.hasPlan && snap.started;
  // 再生を始めたら、「閉じた」印は外す（次に止めた時にまた続きが出るように）
  useEffect(() => { if (live) setDismissed(false); }, [live]);

  if (hidden) return null;
  // 「続きから」に出すのは自動の履歴の先頭（本人が保存したものは🕘の一覧から開く）
  const last = history.find((h) => !h.pinned) || history[0] || null;
  // 再生中・一時停止中はいまの内容。そうでなければ、最後に聞いていたところ（閉じる前の続き）。
  if (!live && (!last || dismissed)) {
    // バーを出さない時も、止めた理由・作り直した知らせは出す（黙らない）
    return savedNote ? <div className={`mini-saved-note mini-note-fixed${lifted ? ' lifted' : ''}`} role="status">{savedNote}</div> : null;
  }

  const d = snap.display;
  const label = live ? (currentReviewTitle() || labelOf(d)) : historyTitle(last);
  const sub = live ? subOf(d)
    : last.done ? '▶ で最初から再生'
      : last.kind === 'review' ? `▶ で続き（${last.index + 1}問目）から再生`
      : ((last.text || '').length > 30 ? last.text.slice(0, 30) + '…' : (last.text || ''));
  // 問題番号（音声学習の画面・声の「◯問目」と同じ数字。テーマの案内などは番号を持たないので位置で出す）
  const qTotal = live ? engine.getPlanDisplays().reduce((m, d) => Math.max(m, (d && d.qNo) || 0), 0) : 0;
  const pos = live
    ? (snap.display?.qNo && qTotal ? `${snap.display.qNo}問目 / 全${qTotal}問` : snap.total > 0 ? `${snap.index + 1} / ${snap.total}` : '')
    : positionText(last);

  const jump = (entry, autoPlay) => { setOpen(false); onJump?.(entry, autoPlay); };
  const pins = history.filter((h) => h.pinned);
  const autos = history.filter((h) => !h.pinned);
  const removeOne = (h) => {
    const heard = heardCount(h);
    const lines = [`「${historyTitle(h)}」の履歴を消しますか？`];
    if (heard > 0 && !h.pinned) lines.push(`聞いた${heard}問の印も消え、次は最初から流れます。`);
    if (!h.pinned && live && currentHistoryKey() === h.key) lines.push('いま聞いている束なので、続けて聞くとまた記録されます。');
    if (!window.confirm(lines.join('\n'))) return;
    deleteAudioHistory(h.key);
  };
  const renderItem = (h) => (
    <li key={h.key}>
      <button type="button" className="mini-history-item" onClick={() => jump(h, true)}>
        <span className="mini-history-title">{h.pinned && <span className="mini-pin" aria-label="保存したもの">💾</span>}{historyTitle(h)}<b>{positionText(h)}</b></span>
        <span className="mini-history-sub">{h.done ? '最後まで聞きました。押すと最初から再生します。' : h.kind === 'review' ? `▶ 続きの${h.index + 1}問目から再生${h.text ? `・${h.text}` : ''}` : (h.text || '（問題文なし）')}</span>
        <span className="mini-history-at">{historyTimeText(h.at)}</span>
      </button>
      {!h.pinned && (
        <button type="button" className="mini-history-del" onClick={() => showNote(noteForPin(pinHistoryEntry(h.key)))} aria-label={`${historyTitle(h)}を💾で保存`}>💾</button>
      )}
      <button type="button" className="mini-history-del" onClick={() => removeOne(h)} aria-label={`${historyTitle(h)}の履歴を消す`}>🗑</button>
    </li>
  );

  return (
    <div className={`mini-player${lifted ? ' lifted' : ''}`} role="region" aria-label="音声ミニプレーヤー">
      {open && (
        <div className="mini-history" role="dialog" aria-label="音声の再生履歴">
          <div className="mini-history-head">
            <span>🕘 再生履歴（押すとその問題から再生）</span>
            <button type="button" onClick={() => setOpen(false)} aria-label="履歴を閉じる">✕</button>
          </div>
          {live && (
            <button type="button" className="mini-history-save" onClick={saveHere}>💾 いま聞いている所を保存する</button>
          )}
          {history.length === 0 && <p className="mini-history-empty">まだ履歴はありません。科目などを選んで再生すると、ここに残ります。</p>}
          {pins.length > 0 && <p className="mini-history-sec">💾 保存した所（消すまで残ります・{pins.length}/{AUDIO_PINNED_MAX}件）</p>}
          <ul>{pins.map(renderItem)}</ul>
          {autos.length > 0 && <p className="mini-history-sec">🕘 最近聞いたもの（自動）</p>}
          <ul>{autos.map(renderItem)}</ul>
          <div className="mini-history-foot">
            <span>押すと、その続きから再生します。間違えた問題（△✕）や問題集は、聞いていた並びのまま、聞いた所の続きから流します。連結学習モード・キーワード単位の読み上げは履歴に残りません。💾は「💾」で保存した所で、消すまで残ります（🕘の行の💾で、再生していない時も保存できます）。</span>
            {autos.length > 0 && (
              <button type="button" onClick={() => {
                if (window.confirm(`自動で残った履歴（🕘 最近聞いたもの）をすべて消しますか？\n💾で保存した所${autos.some((h) => PROTECTED_HISTORY_KEYS.has(h.key)) ? 'と、問題集（黄色い丸）の聞いた印' : ''}は消えません。`)) clearAutoHistory();
              }}>自動の履歴をすべて消す</button>
            )}
          </div>
        </div>
      )}
      {savedNote && <div className="mini-saved-note" role="status">{savedNote}</div>}
      <button
        className="mini-open"
        onClick={() => (live ? onOpen?.() : jump(last, false))}
        aria-label={live ? '音声学習を開く' : '前回の続きを開く'}
      >
        <span className={`mini-eq ${live && snap.playing ? 'on' : ''}`}><i /><i /><i /></span>
        <span className="mini-texts">
          <span className="mini-title">
            {!live && <span className="mini-tag">{last.done ? 'もう一度' : '続きから'}</span>}
            <span className="mini-title-text">{label}</span>
            {live && pos && <span className="mini-pos">{pos}</span>}
          </span>
          {/* 続きから（再生していない時）は位置の文が長いので、題名の行ではなく下の行に出す
              （幅360pxで題名が「誤…」まで切れて、何を聞いていたか分からなかった） */}
          <span className="mini-sub">{!live && pos ? `${pos}・${sub}` : sub}</span>
        </span>
      </button>
      <div className="mini-controls">
        {live && <button onClick={() => engine.skip(-1)} disabled={snap.index === 0} aria-label="前へ">⏮</button>}
        <button
          className="mini-main"
          onClick={() => (live ? engine.toggle() : jump(last, true))}
          aria-label={live ? '再生 / 一時停止' : '前回の続きから再生'}
        >
          {live && snap.playing ? '⏸' : '▶'}
        </button>
        {live && <button onClick={() => engine.skip(1)} disabled={snap.index >= snap.total - 1} aria-label="次へ">⏭</button>}
        {live && <button className="mini-save" onClick={saveHere} aria-label="いま聞いているところを保存">💾</button>}
        <button className="mini-hist" onClick={() => setOpen((v) => !v)} aria-label="再生履歴" aria-expanded={open}>🕘</button>
        <button
          className="mini-close"
          onClick={() => { setOpen(false); if (live) engine.close(); setDismissed(true); }}
          aria-label="停止して閉じる（聞いた位置は残ります）"
        >✕</button>
      </div>
    </div>
  );
}

function labelOf(d) {
  if (!d) return '音声学習';
  if (d.kind === 'flashcard') return `用語：${d.keyword}`;
  if (d.kind === 'summary') return `まとめ：${d.keyword}`;
  if (d.kind === 'compare') return `比較：${d.comp?.title || ''}`;
  if (d.kind === 'number') return `数字：${d.num?.topic || ''}`;
  const q = d.q;
  return (q && q.subject) || d.keyword || '音声学習';
}

function subOf(d) {
  if (!d) return '';
  if (d.kind === 'compare') return (d.comp?.members || []).join(' ⇔ ');
  if (d.kind === 'number') return d.num?.value || '';
  if (d.kind === 'summary' || d.kind === 'flashcard') return d.text || '';
  const q = d.q;
  const t = (q && q.question) || (q && q.image ? '図の問題' : '');
  return t.length > 30 ? t.slice(0, 30) + '…' : t;
}
