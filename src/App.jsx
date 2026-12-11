import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { downloadFile, backupFileName } from './lib/download.js';
import { useStore } from './lib/useStore.js';
import {
  exportAll, loadLastView, saveLastView,
  loadQuizProgress, loadExamProgress, loadReviewProgress, loadAudioProgress,
} from './lib/storage.js';
import { pickTopResumeCandidate } from './lib/resumeHub.js';
import { daysUntil } from './lib/gamify.js';
import { haripanReminder, daysSinceLastMockExam, shiftReminderKey } from './data/haripan.js';
import { daysSinceLastZero } from './lib/reviewZeroLog.js';
import { loadAudioReviewLog, daysSinceLastAudioReview } from './lib/audioReviewLog.js';
import { speak, cancelSpeech, isSpeechSupported } from './lib/speech.js';
import { useAudioEngine } from './lib/audioEngine.js';
// 常時マウント・下部ナビの主要タブは即時読み込み（体感速度優先）。
import Home from './components/Home.jsx';
import CalendarScreen from './components/Calendar.jsx';
import Quiz from './components/Quiz.jsx';
import Review from './components/Review.jsx';
import AudioMode from './components/AudioMode.jsx';
import Exam from './components/Exam.jsx';
import MiniPlayer from './components/MiniPlayer.jsx';
import { loadAudioHistory } from './lib/audioPlayHistory.js';
import { loadAudioProgressSync, newerProgress } from './lib/audioProgressSync.js';
import ScrollArrows from './components/ScrollArrows.jsx';
import { dueAlarms, markFired, snoozeAlarm, SNOOZE_MIN } from './lib/alarm.js';
// AuthGate（ロック未設定なら使わない）・Pomodoro（オプトイン機能）は、必要な人にだけ
// 起動時バンドルの負担が乗るようlazy化（他の30以上の画面と同じ扱い）。
const AuthGate = lazy(() => import('./components/AuthGate.jsx'));
const Pomodoro = lazy(() => import('./components/Pomodoro.jsx'));
import HistoryPanel from './components/HistoryPanel.jsx';
import { nativeNotify } from './lib/nativeBridge.js';
// それ以外の画面は初回訪問時だけ読み込む（コード分割）。1.6MBの単一バンドルを分割し、
// ホーム/カレンダー/一問一答/復習/音声/模試だけで開いた時の初期表示を軽くする。
const Session = lazy(() => import('./components/Session.jsx'));
const ChoiceQuiz = lazy(() => import('./components/ChoiceQuiz.jsx'));
const MnemonicNotebook = lazy(() => import('./components/MnemonicNotebook.jsx'));
const FeatureIndex = lazy(() => import('./components/FeatureIndex.jsx'));
const Dashboard = lazy(() => import('./components/Dashboard.jsx'));
const Analytics = lazy(() => import('./components/Analytics.jsx'));
const Memos = lazy(() => import('./components/Memos.jsx'));
const Settings = lazy(() => import('./components/Settings.jsx'));
const Ocr = lazy(() => import('./components/Ocr.jsx'));
const QuestionTools = lazy(() => import('./components/QuestionTools.jsx'));
const ExamScope = lazy(() => import('./components/ExamScope.jsx'));
const ConnectedLearning = lazy(() => import('./components/ConnectedLearning.jsx'));
const Builder = lazy(() => import('./components/Builder.jsx'));
const Import = lazy(() => import('./components/Import.jsx'));
const Parse = lazy(() => import('./components/Parse.jsx'));
const NoteGen = lazy(() => import('./components/NoteGen.jsx'));
const Venues = lazy(() => import('./components/Venues.jsx'));
const ExamContent = lazy(() => import('./components/ExamContent.jsx'));
const Experiences = lazy(() => import('./components/Experiences.jsx'));
const MindMap = lazy(() => import('./components/MindMap.jsx'));
const PastExamTrends = lazy(() => import('./components/PastExamTrends.jsx'));
const TableOfContents = lazy(() => import('./components/TableOfContents.jsx'));
const Toc = lazy(() => import('./components/Toc.jsx'));
const SubjectIndex = lazy(() => import('./components/SubjectIndex.jsx'));
const UnreadPages = lazy(() => import('./components/UnreadPages.jsx'));
const MistakeNote = lazy(() => import('./components/MistakeNote.jsx'));
const Roadmap = lazy(() => import('./components/Roadmap.jsx'));
const NumberFacts = lazy(() => import('./components/NumberFacts.jsx'));
const CoverageMap = lazy(() => import('./components/CoverageMap.jsx'));
const KnowledgeGraph = lazy(() => import('./components/KnowledgeGraph.jsx'));
const Flashcards = lazy(() => import('./components/Flashcards.jsx'));
const MigrationGuide = lazy(() => import('./components/MigrationGuide.jsx'));
const WeeklyJournal = lazy(() => import('./components/WeeklyJournal.jsx'));
const ExplainNotes = lazy(() => import('./components/ExplainNotes.jsx'));
const ExamDayChecklist = lazy(() => import('./components/ExamDayChecklist.jsx'));
const AcupointTap = lazy(() => import('./components/AcupointTap.jsx'));
const MnemonicQuiz = lazy(() => import('./components/MnemonicQuiz.jsx'));
const KeiketsuReverseQuiz = lazy(() => import('./components/KeiketsuReverseQuiz.jsx'));
const KeiketsuLibrary = lazy(() => import('./components/KeiketsuLibrary.jsx'));
const KeizetsuIndex = lazy(() => import('./components/KeizetsuIndex.jsx'));
const KeizetsuTextbook = lazy(() => import('./components/KeizetsuTextbook.jsx'));
const KeizetsuPageImages = lazy(() => import('./components/KeizetsuPageImages.jsx'));
const Faq = lazy(() => import('./components/Faq.jsx'));
const Clock = lazy(() => import('./components/Clock.jsx'));
const Weather = lazy(() => import('./components/Weather.jsx'));
const AlarmRinger = lazy(() => import('./components/AlarmRinger.jsx'));
const CognitiveStyleGuide = lazy(() => import('./components/CognitiveStyleGuide.jsx'));
const CognitiveTraining = lazy(() => import('./components/CognitiveTraining.jsx'));
const G100Guide = lazy(() => import('./components/G100Guide.jsx'));

// 端末の通知（リマインド）。アプリ版は WebView に Notification API が無いので端末の通知で出す。
function systemNotify(title, body, id) {
  if (nativeNotify({ title, body, id })) return;
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(title, { body });
    }
  } catch (e) { /* noop */ }
}

function ViewLoading() {
  return (
    <div className="view">
      <div className="empty">
        <div className="ico">⏳</div>
        <p>読み込み中…</p>
      </div>
    </div>
  );
}

const UNLOCK_KEY = 'shinkyu:unlocked';

const NAV = [
  { id: 'home', label: 'ホーム', ico: '🏠' },
  // ホームの横に時計・天気（2026-11-15・ユーザー指定）。画面そのものはlazyのまま。
  { id: 'clock', label: '時計', ico: '🕐' },
  { id: 'weather', label: '天気', ico: '🌤️' },
  { id: 'calendar', label: 'カレンダー', ico: '🗓️' },
  { id: 'quiz', label: '一問一答', ico: '✏️' },
  { id: 'review', label: '復習', ico: '🔁' },
  { id: 'audio', label: '音声', ico: '🎧' },
  { id: 'exam', label: '模試', ico: '📝' },
];

const DAY_MS = 24 * 60 * 60 * 1000;

// 画面 → 表示タイトル（ヘッダー・履歴で共用）
const VIEW_TITLES = {
  home: '鍼灸国試 対策アプリ',
  quiz: '一問一答',
  choicequiz: '4択問題',
  session: '学習（10・60・300・900）',
  review: '間違えた問題',
  audio: '音声学習',
  exam: '模擬試験',
  dashboard: '弱点分析',
  coverage: '網羅マップ',
  pasttrends: '鍼灸過去問題の傾向と対策',
  migrationguide: '機種変更ガイド',
  kgraph: '知識グラフ',
  analytics: '分析・攻略率・合格診断',
  roadmap: '合格するためのロードマップ',
  unread: '読み取れないページ',
  mistakes: '間違いノート',
  numbers: '数値の棚卸し・一括更新',
  memos: 'メモ一覧',
  ocr: '写真から取り込み',
  tools: '問題ツール',
  scope: '試験範囲',
  connect: '連結学習',
  builder: '出題を作る',
  import: '問題を取り込む',
  parse: '自由文から自動作成',
  notegen: '文章から問題を作る',
  calendar: 'カレンダー',
  venues: '試験会場・ホテル',
  examcontent: '鍼灸国家試験の内容',
  experiences: '体験談ノート',
  mindmap: 'マインドマップ',
  flashcards: 'フラッシュカード',
  mnemonics: '語呂合わせノート',
  features: '全機能一覧',
  faq: '鍼灸国試アプリ Q&A',
  clock: '時計・アラーム',
  weather: '天気',
  cognitivestyle: 'あなたの学習スタイル',
  cognitivetraining: '認知特性トレーニング',
  g100guide: 'G-100 1〜100周ガイド',
  toc: '目次',
  glossary: '用語集（目次・索引）',
  subjectindex: '科目別 索引・辞書',
  settings: '設定',
};


// PWAのホーム画面アイコン長押しショートカット（manifest.webmanifestのshortcuts）から
// `?view=xxx` 付きで開かれた時に、その画面から起動する。
// VIEW_TITLESは見出し表示用の一覧で全画面を網羅していない（journal等が漏れている）ため、
// 許可リストにはできない。ショートカットの対象は下部ナビの画面で十分なので、NAVのidだけを許可し、
// 不正な値は既定の'home'にフォールバックする。
function initialViewFromUrl() {
  try {
    const v = new URLSearchParams(window.location.search).get('view');
    return v && NAV.some((n) => n.id === v) ? v : 'home';
  } catch (e) {
    return 'home';
  }
}

export default function App() {
  const store = useStore();
  const [view, setView] = useState(initialViewFromUrl);
  // 音声学習×連結学習は、再生中（一時停止中も含む）に別画面へ移っても音声学習画面の状態
  // （フィルタ・連結学習モード・再生位置等）が消えてリセットされないよう、他の下部ナビ画面と
  // 違って「再生中は裏で生かしたまま」にする（ユーザー指定・2026-11-11）。以前はview変化の
  // たびにAudioModeがアンマウント→再マウントされ、フィルタ等のローカルstateが初期値に戻った
  // 結果、再構築された読み上げ計画の署名(sig)が元の計画と一致せず、engine.load()が
  // stop()を呼んでしまっていた（画面を素通りしただけで音声が止まる・最初に戻る不具合）。
  const audioSnap = useAudioEngine();
  const audioKeepAlive = audioSnap.hasPlan && audioSnap.started;
  const [toast, setToast] = useState(null);
  const [importText, setImportText] = useState('');
  const [installPrompt, setInstallPrompt] = useState(null);
  const [quizSubject, setQuizSubject] = useState(null);
  const [quizQuestions, setQuizQuestions] = useState(null);
  const [quizAutoResume, setQuizAutoResume] = useState(false);
  const [examAutoResume, setExamAutoResume] = useState(false);
  const [reviewAutoResume, setReviewAutoResume] = useState(false);
  const [audioResumeFilters, setAudioResumeFilters] = useState(null);
  // アプリを開いた時の「前回の続きから」ダイアログ（ユーザー指定・2026-11-08）。
  // undefined=まだ判定していない／null=対象なしと判定済み／object=1件だけ提示する候補。
  const [resumeCandidate, setResumeCandidate] = useState(undefined);
  useEffect(() => {
    if (!store.loaded || resumeCandidate !== undefined) return;
    let alive = true;
    Promise.all([loadQuizProgress(), loadExamProgress(), loadReviewProgress(), loadAudioProgress()]).then(
      ([quizProgress, examProgress, reviewProgress, audioProgress]) => {
        if (!alive) return;
        setResumeCandidate(
          pickTopResumeCandidate({
            session: store.session, quizProgress, examProgress, reviewProgress,
            // 閉じる直前の1問も取りこぼさないよう、同期で書いた控えと比べて新しい方を使う
            audioProgress: newerProgress(audioProgress, loadAudioProgressSync()),
            questions: store.questions,
          })
        );
      }
    );
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.loaded]);
  // 盲目の受験生からの改善提案#10：モーダル系の画面はフォーカスを自動で先頭へ移し、
  // 画面を見ずにタブ移動だけで全部読み上げ・選択できるようにする。
  const resumeDialogRef = useRef(null);
  // useEffect/useLayoutEffectのどちらでも、このダイアログが出た直後の1回目の呼び出しでは
  // resumeDialogRef.current がまだ null のまま（実機QAで発見。この巨大なApp.jsxには
  // 他にも多数の副作用が同じタイミングで走るため、コミットの反映順が単純には読めない）。
  // rAFで次の描画フレームまで待ってから.focus()するほうが確実で、他のUIライブラリでも
  // モーダルの自動フォーカスに使われる定番の回避策。
  useEffect(() => {
    if (!resumeCandidate) return;
    // この巨大なApp.jsxでは他の副作用と重なるためか、refへの反映がかなり遅れることが
    // 実機QAで分かった（rAFを20フレーム待っても反映されないことがあった）。
    // refを待つのではなく、実際にDOMへ現れた瞬間をMutationObserverで直接捉える方が確実。
    if (document.querySelector('.modal[role="dialog"]')) {
      resumeDialogRef.current?.focus();
      return;
    }
    const obs = new MutationObserver(() => {
      const el = document.querySelector('.modal[role="dialog"]');
      if (el) { el.focus(); obs.disconnect(); }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, [resumeCandidate]);
  const resumeDialogYes = () => {
    const c = resumeCandidate;
    if (!c) return;
    if (c.key === 'quiz') setQuizAutoResume(true);
    if (c.key === 'exam') setExamAutoResume(true);
    if (c.key === 'review') setReviewAutoResume(true);
    if (c.key === 'audio') {
      // 誤答・△✕の束なら、再生履歴に残した並び（まだ聞いていない問題だけ）へ戻す
      const rev = c.reviewKey ? loadAudioHistory().find((h) => h.key === c.reviewKey) : null;
      if (rev) setAudioResumeFilters({ ...rev, exact: true, autoPlay: true });
      // 束の履歴が消されていた時は、題から取った科目名（「3科目」など）で絞り込まない
      else if (c.reviewKey) showToast('この誤答・△✕の続きは履歴から消されていたため、音声学習の画面だけ開きます');
      // 読み方（連結学習モード・件数など）ごと保存してある時は、それをそのまま戻して続きから再生
      else if (c.fromProgress) setAudioResumeFilters({ fromProgress: true });
      else setAudioResumeFilters({ subject: c.subject, genre: c.genre, keyword: c.keyword, round: c.round });
    }
    setView(c.view);
    setResumeCandidate(null);
  };
  const resumeDialogNo = () => {
    setResumeCandidate(null);
    setView('home');
  };
  const [focusKeyword, setFocusKeyword] = useState(null);
  const [focusFlashcardKeyword, setFocusFlashcardKeyword] = useState(null);
  const [focusMnemonicKeyword, setFocusMnemonicKeyword] = useState(null);
  const [focusGlossaryTerm, setFocusGlossaryTerm] = useState(null);
  const [subjectIndexSubject, setSubjectIndexSubject] = useState('医療概論');
  const [ocrInitialImage, setOcrInitialImage] = useState(null);
  const [focusGraphConcept, setFocusGraphConcept] = useState(null);
  const [focusRoadmapLevel, setFocusRoadmapLevel] = useState(null);
  const [focusTrainingMode, setFocusTrainingMode] = useState(null);
  const [audioReview, setAudioReview] = useState(false);
  // 音声だけでの復習（AudioMode.jsx）の実施ログ。毎日のリマインド通知に一言相乗りさせる
  // ためだけに使う軽量な読み込み（新規#8。別のリマインド設定は作らない）。
  const [audioReviewLog, setAudioReviewLog] = useState([]);
  useEffect(() => { loadAudioReviewLog().then(setAudioReviewLog); }, []);
  // #18：Homeの「復習だけ◯問」からワンタップでReviewを自動開始するための中継。
  const [reviewQuickStart, setReviewQuickStart] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [unlocked, setUnlocked] = useState(() => {
    try {
      // 2026-11-12：以前はsessionStorageに持っていたが、Androidが背面タブの
      // プロセスを回収した直後（ブラウザからは「新しいセッション」に見える）にも
      // 毎回ログイン画面へ戻ってしまっていた（この端末内ロックはサーバー認証ではなく
      // 「人に見られないための軽い鍵」なので、ブラウザを明示的に閉じ直したわけでもない
      // バックグラウンド回収のたびに毎回求める必要はない）。localStorageへ変更し、
      // 端末のブラウザデータを消す・この画面から明示的に鍵を外す、までは解錠状態を保つ。
      return localStorage.getItem(UNLOCK_KEY) === '1';
    } catch (e) {
      return false;
    }
  });

  // 画面ロック（ユーザー指定・2026-11-14）：集中したい時に上下左右スクロール・他画面への
  // 移動を止める「集中モード」。AuthGate（端末内ログイン・上のunlocked/UNLOCK_KEY）とは
  // 無関係の別機能——用語が混ざらないよう意図的に`screenLocked`という別名にしている。
  // ページ再読み込みで解除される仕様（settings/localStorageへ保存しない）。本当に出られなく
  // なるリスクを避けるため、意図的にセッション内だけの状態にする（できないことをできる
  // ふりに書かない方針どおり、この制限はUIの案内文にも明記する）。
  const [screenLocked, setScreenLocked] = useState(false);
  const lockHintAtRef = useRef(0);
  const LOCK_UNLOCK_MS = 600;
  const lockUnlockTimerRef = useRef(null);
  const lockUnlockFiredRef = useRef(false);
  const clearLockUnlockTimer = () => {
    if (lockUnlockTimerRef.current) {
      clearTimeout(lockUnlockTimerRef.current);
      lockUnlockTimerRef.current = null;
    }
  };
  // 長押しで解除・タップでは解除しない（Home.jsxのuseLongPressと同じ考え方を
  // ここだけで使うローカル実装として踏襲。誤って一瞬触れただけで解除されないように）。
  const lockBadgeHandlers = {
    onPointerDown: () => {
      lockUnlockFiredRef.current = false;
      clearLockUnlockTimer();
      lockUnlockTimerRef.current = setTimeout(() => {
        lockUnlockFiredRef.current = true;
        setScreenLocked(false);
        showToast('🔓 ロックを解除しました');
      }, LOCK_UNLOCK_MS);
    },
    onPointerUp: clearLockUnlockTimer,
    onPointerLeave: clearLockUnlockTimer,
    onPointerCancel: clearLockUnlockTimer,
    onContextMenu: (e) => e.preventDefault(),
    onClick: () => {
      if (lockUnlockFiredRef.current) {
        lockUnlockFiredRef.current = false;
        return;
      }
      showToast('🔒 長押し（0.6秒）で解除できます');
    },
  };
  // ロック中は上下左右のスクロール・ホイール・矢印キー等によるページ移動を止める。
  useEffect(() => {
    if (!screenLocked) return;
    const prevOverflow = document.body.style.overflow;
    const prevTouchAction = document.body.style.touchAction;
    document.body.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    const preventDefault = (e) => e.preventDefault();
    const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', ' '];
    // ロック中はキー操作でも画面を動かさない（Tab で別のボタンへ移って Enter で押す、も止める）。
    // 解除の目印（南京錠）にいる時の Enter／スペース長押しだけは通す。
    const preventKeyScroll = (e) => {
      // 鳴っているアラームの「止める」も通す（ロックより手前に出る画面のため）
      if (e.target && e.target.closest && e.target.closest('.screen-lock-badge, .alarm-ring-backdrop')) return;
      if (SCROLL_KEYS.includes(e.key) || e.key === 'Tab' || e.key === 'Enter') e.preventDefault();
    };
    window.addEventListener('touchmove', preventDefault, { passive: false });
    window.addEventListener('wheel', preventDefault, { passive: false });
    window.addEventListener('keydown', preventKeyScroll, { passive: false });
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.touchAction = prevTouchAction;
      window.removeEventListener('touchmove', preventDefault);
      window.removeEventListener('wheel', preventDefault);
      window.removeEventListener('keydown', preventKeyScroll);
    };
  }, [screenLocked]);

  const examDaysLeft = () => daysUntil(store.settings.examDate);
  const showToast = (msg) => setToast(msg);

  // 時計画面のアラームの見張り（2026-11-15追加）。アプリを開いている／バックグラウンドに
  // ある間だけ、1秒ごと（＋タブに戻った時）に「鳴らす時刻か」を見る。判定はlib/alarm.js。
  // アラームが1件もONでなければタイマー自体を回さない。
  const [ringingAlarm, setRingingAlarm] = useState(null);
  useEffect(() => {
    const alarms = store.settings.alarms;
    if (!store.loaded || ringingAlarm || !Array.isArray(alarms) || !alarms.some((a) => a.enabled)) return undefined;
    const check = () => {
      const now = Date.now();
      const due = dueAlarms(alarms, now);
      if (due.length === 0) return;
      // 同じ時刻に複数あっても、一度に鳴らすのは1件だけ。印を付けるのも鳴らした1件だけにして、
      // 残りは「止める」のあとに続けて鳴らす（印だけ付けて、鳴らさないまま消さない）。
      const first = due[0];
      store.updateSettings({ alarms: alarms.map((a) => (a.id === first.id ? markFired(a, now) : a)) });
      setRingingAlarm(first);
      // 裏に回っている時は画面の鳴動が見えないので、端末の通知でも知らせる（アプリ版は端末の通知）
      if (typeof document !== 'undefined' && document.hidden) {
        systemNotify('⏰ アラーム', `${first.time || ''} ${first.label || ''}`.trim() || 'アラームの時刻です', 4303);
      }
    };
    check();
    const t = setInterval(check, 1000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', check);
    };
  }, [store.loaded, store.settings.alarms, ringingAlarm]); // eslint-disable-line react-hooks/exhaustive-deps
  const snoozeRingingAlarm = () => {
    const id = ringingAlarm?.id;
    const alarms = Array.isArray(store.settings.alarms) ? store.settings.alarms : [];
    store.updateSettings({ alarms: alarms.map((a) => (a.id === id ? snoozeAlarm(a) : a)) });
    setRingingAlarm(null);
    showToast(`😴 ${SNOOZE_MIN}分後にもう一度鳴らします`);
  };
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  // 新しいバージョンの反映が、ポモドーロ実行中のため保留されていることを知らせる
  // （main.jsxのService Worker更新ロジックから発火。黙って何も起きないと不安なため）。
  useEffect(() => {
    const onDeferred = () => showToast('🔄 新しいバージョンがあります。ポモドーロが一区切りつき次第、自動で反映されます');
    window.addEventListener('app-update-deferred', onDeferred);
    return () => window.removeEventListener('app-update-deferred', onDeferred);
  }, []);

  // 学習セッションが完了画面（行き止まり）になっているかどうか。完了済みセッションを
  // 「前回開いていた画面」として復元・保存すると、タブの再読み込み（Androidが背面タブの
  // プロセスを回収した場合など）のたびに毎回この完了画面へ戻ってしまい、他画面へ
  // 移れないように見える不具合になる（終了する／もう一度以外に抜け道が無いため）。
  const isDeadEndSession = (s) => !s || s.pos >= s.target;

  // 前回開いていた画面を復元（アプリを閉じて開き直しても続きから）
  const viewRestored = useRef(false);
  useEffect(() => {
    if (!store.loaded || viewRestored.current) return;
    let cancelled = false;
    loadLastView().then((v) => {
      if (cancelled) return;
      // ハッシュ経由の取り込み等で既に他画面へ切り替わっている場合は尊重。
      // 完了済みセッションへの復元は行わない（行き止まりになるため）。
      if (v && typeof v === 'string' && v !== 'home' && !(v === 'session' && isDeadEndSession(store.session))) {
        setView((cur) => (cur === 'home' ? v : cur));
      }
      // 復元が完了してから保存を有効化する（初期の 'home' で上書きしないため）
      viewRestored.current = true;
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.loaded]);

  // 画面を切り替えるたびに保存（復元完了後のみ）。完了済みセッションは「home」として
  // 保存し、次回の復元が行き止まりの完了画面に落ちないようにする。
  useEffect(() => {
    if (!store.loaded || !viewRestored.current) return;
    const v = view === 'session' && isDeadEndSession(store.session) ? 'home' : view;
    saveLastView(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, store.loaded, store.session]);

  // 直近の履歴に記録（ホーム以外の画面を開いたとき）。復元完了後のみ。
  useEffect(() => {
    if (!store.loaded || !viewRestored.current || view === 'home') return;
    store.logActivity(activityInfo(view));
  }, [view, store.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // 一度でも開いた画面を記録（消えない集合。「まだ使ったことのない機能」の判定用、
  // Home.jsxのfeatureDiscoveryが参照する。activityと違い件数上限で古い訪問が消えない）。
  useEffect(() => {
    if (!store.loaded || !viewRestored.current) return;
    store.markViewVisited(view);
  }, [view, store.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // 端末だけに取り込む体験メモ（#notes=…）を反映したら知らせて画面を開く
  useEffect(() => {
    if (store.seedToast > 0) {
      showToast(`体験談を${store.seedToast}件、この端末に取り込みました`);
      setView('experiences');
      store.clearSeedToast();
    }
  }, [store.seedToast]); // eslint-disable-line react-hooks/exhaustive-deps

  // チャットから投げた問題の取り込みリンク（#import=…）を反映したら目次を開く
  useEffect(() => {
    if (store.importedToast > 0) {
      showToast(`問題を${store.importedToast}問、この端末に取り込みました`);
      setView('toc');
      store.clearImportedToast();
    }
  }, [store.importedToast]); // eslint-disable-line react-hooks/exhaustive-deps

  // コンテンツ拡充パイプライン（#15）：同梱データの版上げで新しい問題が追加されたら知らせる
  useEffect(() => {
    if (store.contentSeedToast) {
      const { total, bySubject } = store.contentSeedToast;
      const detail = (bySubject || []).map((s) => `${s.subject}+${s.count}`).join('・');
      showToast(`問題データが更新されました：+${total}問${detail ? `（${detail}）` : ''}`);
      store.clearContentSeedToast();
    }
  }, [store.contentSeedToast]); // eslint-disable-line react-hooks/exhaustive-deps

  // 別端末からQR/URLで進捗を取り込んだら知らせてホームへ
  useEffect(() => {
    if (store.syncToast > 0) {
      showToast('別端末の学習データを取り込みました');
      setView('home');
      store.clearSyncToast();
    }
  }, [store.syncToast]); // eslint-disable-line react-hooks/exhaustive-deps

  // Googleドライブ自動同期で他端末の進捗を取り込んだら知らせる（画面遷移はしない＝作業の邪魔をしない）
  useEffect(() => {
    if (store.cloudAutoSyncToast > 0) {
      showToast('他の端末の進捗をクラウドから反映しました');
      store.clearCloudAutoSyncToast();
    }
  }, [store.cloudAutoSyncToast]); // eslint-disable-line react-hooks/exhaustive-deps

  // 毎日のリマインド通知（指定時刻以降にアプリを開いていたら1日1回）
  // 1分ごとの見直しは最新の記録で数える（以前は見張りを始めた時点の復習件数などのまま知らせていた）。
  const reminderStoreRef = useRef(store);
  reminderStoreRef.current = store;
  useEffect(() => {
    if (!store.loaded) return;
    const check = () => {
      const store = reminderStoreRef.current;
      const r = store.settings.reminder;
      if (!r || !r.enabled) return;
      const now = new Date();
      // 端末の日付（toISOString は UTC なので、日本時間の朝9時より前は前日になり、1日に2回知らせていた）
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      if (r.lastNotified === today) return;
      const [hh, mm] = String(r.time || '07:00').split(':').map((x) => parseInt(x, 10));
      const target = new Date(now);
      // 0時（00:00）を「未設定」と取り違えて7時にしていた
      target.setHours(Number.isFinite(hh) ? hh : 7, Number.isFinite(mm) ? mm : 0, 0, 0);
      if (now < target) return;
      // ハリオ先生からのリマインド（通知＋アプリ内トースト＋読み上げ）。復習期限の件数・
      //   何日ゼロに戻せていないか（#6）も伝える。
      const body = haripanReminder(
        store.settings.examDate,
        (store.dueReviewQuestions || []).length,
        daysSinceLastZero(store.reviewZeroLog),
        daysSinceLastMockExam(store.examResults),
        daysSinceLastAudioReview(audioReviewLog)
        // 勤務明けの一言は、下の勤務明けリマインドが別に知らせる（ここで重ねると2回出る）
      );
      systemNotify('ハリオ先生', body, 4301);
      showToast(`🩹 ハリオ先生：${body}`);
      // アプリを開いていれば声で伝える（喋る）
      try {
        if (isSpeechSupported() && typeof document !== 'undefined' && document.visibilityState === 'visible') {
          cancelSpeech();
          speak(body, { rate: store.settings.speechRate || 1, pitch: store.settings.speechPitch || 1 }).catch(() => {});
        }
      } catch (e) {
        /* noop */
      }
      store.updateSettings({ reminder: { ...r, lastNotified: today } });
    };
    check();
    const iv = setInterval(check, 60 * 1000);
    return () => clearInterval(iv);
  }, [store.loaded, store.settings.reminder]); // eslint-disable-line react-hooks/exhaustive-deps

  // 夜勤・交代勤務の勤務明けリマインド。以前は毎日のリマインドの文に一言添えるだけで、
  // 毎日のリマインドをオンにしていないと出ず、オンでも朝の通知時刻が勤務明けの90分に
  // 重ならない限り一度も出なかった。勤務明けの90分の間に開いていたら、その回に1度だけ知らせる。
  useEffect(() => {
    if (!store.loaded) return;
    const check = () => {
      const st = reminderStoreRef.current;
      const sr = st.settings.shiftReminder;
      const key = shiftReminderKey(sr);
      if (!key || sr.lastNotified === key) return;
      const body = 'ハリオだ。勤務明けだな、お疲れさま。無理せず耳だけで短く復習しよう。' +
        ((st.dueReviewQuestions || []).length ? `今日の復習は${st.dueReviewQuestions.length}問あるぞ。` : '');
      systemNotify('ハリオ先生', body, 4302);
      showToast(`🌙 ${body}`);
      st.updateSettings({ shiftReminder: { ...sr, lastNotified: key } });
    };
    // 毎日のリマインドと同時に出すと、お知らせが1枠しかないので先の方が消える。少し遅らせる
    const first = setTimeout(check, 6000);
    const iv = setInterval(check, 60 * 1000);
    return () => { clearTimeout(first); clearInterval(iv); };
  }, [store.loaded, store.settings.shiftReminder]); // eslint-disable-line react-hooks/exhaustive-deps

  // PWA インストールプロンプトを捕捉
  useEffect(() => {
    const onBip = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onBip);
    return () => window.removeEventListener('beforeinstallprompt', onBip);
  }, []);

  // 全データバックアップ（reminder / 自動バックアップ共通）
  const doBackup = async (silent = false) => {
    const data = await exportAll();
    const r = await downloadFile(JSON.stringify(data), backupFileName(), 'application/json');
    if (!r.ok) {
      if (!silent) showToast(`バックアップを保存できませんでした（${r.error}）`);
      return;
    }
    store.markBackedUp();
    if (!silent) showToast(r.native ? `バックアップを「${r.location}」に保存しました` : 'バックアップを保存しました');
    else showToast(r.native ? `自動バックアップを「${r.location}」に保存しました（1日1回）` : '自動バックアップを保存しました（1日1回・ダウンロードに保存）');
  };

  // 起動時の自動バックアップ（1日1回まで）
  const autoBackupDone = useRef(false);
  useEffect(() => {
    if (!store.loaded || autoBackupDone.current) return;
    autoBackupDone.current = true;
    const { autoBackupOnStart, lastAutoBackup } = store.settings;
    if (autoBackupOnStart && Date.now() - (lastAutoBackup || 0) > DAY_MS) {
      // 履歴が空のときは何もしない
      // 黙って保存すると、どこにファイルが増えているのか分からないので、保存できた時だけ一言知らせる
      if (store.history.length > 0) doBackup(true).then(() => {}).catch(() => {});
    }
  }, [store.loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const installApp = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const openOcr = () => setView('ocr');
  const startSubjectQuiz = (subjectName) => {
    setQuizSubject(subjectName);
    setView('quiz');
  };
  const openKeyword = (kw) => {
    setFocusKeyword(kw);
    setView('connect');
  };
  // 語呂合わせノート→フラッシュカードへの連携（openKeywordと同じ「一度だけ消費」の型）。
  const openFlashcardKeyword = (kw) => {
    setFocusFlashcardKeyword(kw);
    setView('flashcards');
  };
  // 復習画面の弱点タグ→語呂合わせノートへの「その場登録」導線（openFlashcardKeywordと同じ型）。
  const openMnemonicKeyword = (kw) => {
    setFocusMnemonicKeyword(kw);
    setView('mnemonics');
  };
  // 連結学習→知識グラフへの連携（同じく「一度だけ消費」の型）。
  const openGraphConcept = (concept) => {
    setFocusGraphConcept(concept);
    setView('kgraph');
  };
  // 音声学習→用語集への連携（同じ「一度だけ消費」の型）。一致する用語が無ければ
  // Toc.jsx側で索引のまま留まり、検索欄にその語を入れておく（見つからない目印を渡さない）。
  const openGlossaryTerm = (kw) => {
    setFocusGlossaryTerm(kw);
    setView('glossary');
  };
  const jumpToRoadmapLevel = (levelId) => {
    setFocusRoadmapLevel(levelId);
    setView('roadmap');
  };
  const jumpToTraining = (mode) => {
    setFocusTrainingMode(mode);
    setView('cognitivetraining');
  };
  const startCustomQuiz = (questionsList) => {
    setQuizQuestions(questionsList);
    setView('quiz');
  };
  const sendOcrToImport = (csv) => {
    setImportText(csv);
    setView('settings');
  };
  // 教科書ページ写真（KeizetsuPageImages.jsx）→OCR画面への連携。
  const sendPhotoToOcr = (dataUrl) => {
    setOcrInitialImage(dataUrl);
    setView('ocr');
  };

  // 履歴に残す情報（タイトル・ジャンル）を今の文脈から組み立てる
  const activityInfo = (v) => {
    const info = { view: v, title: VIEW_TITLES[v] || '', genre: '', subject: '', keyword: '' };
    if (v === 'quiz' && quizSubject) {
      info.subject = quizSubject;
      info.title = `一問一答：${quizSubject}`;
      info.genre = quizSubject;
    } else if (v === 'session') {
      const s = store.session && store.session.subject && store.session.subject !== 'all' ? store.session.subject : '';
      if (s) info.genre = s;
      info.subject = s;
    } else if ((v === 'connect' || v === 'mindmap') && focusKeyword) {
      info.keyword = focusKeyword;
      info.genre = focusKeyword;
    }
    return info;
  };

  // 履歴カードのダブルタップで元の画面へ飛ぶ
  const jumpToActivity = (e) => {
    setShowHistory(false);
    if (e.view === 'quiz' && e.subject) {
      startSubjectQuiz(e.subject);
    } else if (e.view === 'connect' && e.keyword) {
      openKeyword(e.keyword);
    } else {
      setView(e.view);
    }
  };

  const unlock = () => {
    try {
      localStorage.setItem(UNLOCK_KEY, '1');
    } catch (e) {
      /* noop */
    }
    setUnlocked(true);
  };

  // 使っている最中に設定画面でログインを新しく設定した時は、その場ではロックしない
  // （以前は「ログインを設定しました」の直後にログイン画面へ飛ばされていた）。
  // 解除した時も、次に設定した時に備えて解錠の印をそろえる。
  const prevAuthRef = useRef(undefined);
  useEffect(() => {
    if (!store.loaded) return;
    const prev = prevAuthRef.current;
    prevAuthRef.current = store.auth || null;
    if (prev === null && store.auth) unlock();
  }, [store.loaded, store.auth]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- 初期ロード中 ----
  if (!store.loaded) {
    return (
      <div className="splash">
        <div className="splash-logo">🩺</div>
        <div className="splash-title">鍼灸国試 対策アプリ</div>
        <div className="splash-sub">データを読み込んでいます…</div>
      </div>
    );
  }

  // ---- ログイン（端末内ロック）----
  // 鍵が設定済みで未解錠ならログイン画面。未設定なら初回のみ設定画面（スキップ可）。
  if (store.auth && !unlocked) {
    return (
      <Suspense fallback={<ViewLoading />}>
        <AuthGate mode="login" auth={store.auth} onSetAuth={store.setAuth} onUnlock={unlock} />
      </Suspense>
    );
  }
  if (!store.auth && !store.settings.authSkipped) {
    return (
      <Suspense fallback={<ViewLoading />}>
        <AuthGate
          mode="setup"
          auth={null}
          onSetAuth={store.setAuth}
          onUnlock={unlock}
          onSkip={() => store.updateSettings({ authSkipped: true })}
        />
      </Suspense>
    );
  }

  // 復習の総数（reviewQuestions）だと常に「99+」に張り付いて達成感が無いという指摘のため、
  // 下部ナビのバッジは「今日やるべき件数」（期限が来ているものだけ）に限定する。
  const reviewCount = store.dueReviewQuestions.length;
  const needBackup =
    (store.settings.answersSinceBackup || 0) >= (store.settings.backupReminderEvery || 50);
  // #22：学習セッション（10・60・300・900）を実際に解いている最中はバナーを出さない
  //   （問題に集中している途中で割り込むと、解答フローが途切れる）。完了画面・開始画面は対象外。
  const inActiveSession = view === 'session' && !!store.session && store.session.pos < store.session.target;

  const renderView = () => {
    switch (view) {
      case 'home':
      default:
        // 未知のview（壊れたlastView等）はここへ落ちるが、以前はhomeと別々にpropsを
        // 渡していたため、この経路だけonQuickReview・onGoAudioReview・installPrompt等が
        // 欠けたまま劣化したHomeが描画されていた（チップを押しても何も起きない）。
        // 同じ1つのJSXを両方のcaseで使うことで、以後この種のズレを起こさないようにする。
        return (
          <Home
            store={store}
            onNavigate={setView}
            onResumeQuiz={() => {
              setQuizAutoResume(true);
              setView('quiz');
            }}
            installPrompt={installPrompt}
            onInstall={installApp}
            onJumpToRoadmapLevel={jumpToRoadmapLevel}
            onStartSubjectQuiz={startSubjectQuiz}
            onQuickReview={(n) => {
              setReviewQuickStart(n);
              setView('review');
            }}
            onGoAudioReview={() => {
              setAudioReview(true);
              setView('audio');
            }}
            onOpenGlossaryTerm={openGlossaryTerm}
            onOpenSubjectIndex={(s) => { setSubjectIndexSubject(s); setView('subjectindex'); }}
          />
        );
      case 'subjectindex':
        return (
          <SubjectIndex
            store={store}
            subject={subjectIndexSubject}
            onChangeSubject={setSubjectIndexSubject}
            onStartCustomQuiz={startCustomQuiz}
            onOpenGlossaryTerm={openGlossaryTerm}
          />
        );
      case 'quiz':
        return (
          <Quiz
            store={store}
            initialSubject={quizSubject}
            initialQuestions={quizQuestions}
            autoResume={quizAutoResume}
            onConsumeAutoResume={() => setQuizAutoResume(false)}
            onConsumed={() => {
              setQuizSubject(null);
              setQuizQuestions(null);
            }}
            onOpenKeyword={openKeyword}
            onToast={showToast}
          />
        );
      case 'session':
        return (
          <Session
            store={store}
            onToast={showToast}
            onOpenKeyword={openKeyword}
            onGoReview={() => setView('review')}
            onGoAudio={() => {
              setAudioReview(true);
              setView('audio');
            }}
            onGoAnalytics={() => setView('analytics')}
          />
        );
      case 'review':
        return (
          <Review
            store={store}
            onToast={showToast}
            onOpenKeyword={openKeyword}
            onGoAudio={(ids) => {
              setAudioReview(ids && ids.length ? { ids } : true);
              setView('audio');
            }}
            quickStartCount={reviewQuickStart}
            onConsumeQuickStart={() => setReviewQuickStart(null)}
            onOpenGraphConcept={openGraphConcept}
            onOpenFlashcardKeyword={openFlashcardKeyword}
            onOpenMnemonicKeyword={openMnemonicKeyword}
            autoResume={reviewAutoResume}
            onConsumeAutoResume={() => setReviewAutoResume(false)}
          />
        );
      case 'audio':
        // AudioMode自体は下の「再生中は裏で生かしたまま」の仕組みで別の場所に描画する
        // （ここでnullを返しても、再生中・表示中のどちらでも欠けることはない）。
        return null;
      case 'exam':
        return <Exam store={store} onNavigate={setView} autoResume={examAutoResume} onConsumeAutoResume={() => setExamAutoResume(false)} onGoMockDayAudio={(day) => { setAudioReview({ mockDay: day }); setView('audio'); }} />;
      case 'choicequiz':
        return <ChoiceQuiz store={store} onStartQuiz={startCustomQuiz} />;
      case 'dashboard':
        return <Dashboard store={store} onNavigate={setView} />;
      case 'analytics':
        return <Analytics store={store} onNavigate={setView} onToast={showToast} />;
      case 'journal':
        return <WeeklyJournal store={store} onNavigate={setView} onToast={showToast} />;
      case 'explain':
        return <ExplainNotes store={store} onNavigate={setView} />;
      case 'unread':
        return <UnreadPages store={store} onToast={showToast} onOpenImport={() => setView('import')} />;
      case 'mistakes':
        return <MistakeNote store={store} onToast={showToast} />;
      case 'numbers':
        return <NumberFacts store={store} onToast={showToast} />;
      case 'coverage':
        return <CoverageMap store={store} onStartSubject={startSubjectQuiz} onNavigate={setView} onToast={showToast} />;
      case 'pasttrends':
        return <PastExamTrends store={store} onStartQuiz={startCustomQuiz} onOpenKeyword={openKeyword} />;
      case 'migrationguide':
        return <MigrationGuide store={store} onToast={showToast} />;
      case 'kgraph':
        return <KnowledgeGraph
          store={store}
          onOpenKeyword={openKeyword}
          onStudyConcepts={(concepts) => {
            const set = new Set(concepts);
            const qs = store.questions.filter((q) => (q.tags || []).some((t) => set.has(t)));
            if (qs.length) startCustomQuiz(qs);
          }}
          focusConcept={focusGraphConcept}
          onConsumeFocusConcept={() => setFocusGraphConcept(null)}
        />;
      case 'roadmap':
        return (
          <Roadmap
            store={store}
            onNavigate={setView}
            focusLevel={focusRoadmapLevel}
            onConsumeFocusLevel={() => setFocusRoadmapLevel(null)}
          />
        );
      case 'memos':
        return <Memos store={store} />;
      case 'ocr':
        return (
          <Ocr
            onToast={showToast}
            onSendToImport={sendOcrToImport}
            initialImage={ocrInitialImage}
            onConsumeInitialImage={() => setOcrInitialImage(null)}
          />
        )
      case 'tools':
        return <QuestionTools store={store} onToast={showToast} />;
      case 'scope':
        return (
          <ExamScope
            store={store}
            onStartSubject={startSubjectQuiz}
            onOpenSettings={() => setView('settings')}
          />
        );
      case 'builder':
        return <Builder store={store} onStartQuiz={startCustomQuiz} onOpenKeyword={openKeyword} />;
      case 'import':
        return (
          <Import
            onSendToImport={sendOcrToImport}
            onOpenOcr={openOcr}
            onOpenParse={() => setView('parse')}
            onOpenNoteGen={() => setView('notegen')}
            onOpenUnread={() => setView('unread')}
            onToast={showToast}
          />
        );
      case 'parse':
        return <Parse store={store} onToast={showToast} onDone={() => setView('import')} />;
      case 'notegen':
        return <NoteGen store={store} onToast={showToast} onDone={() => setView('import')} />;
      case 'calendar':
        return (
          <CalendarScreen
            store={store}
            onToast={showToast}
            onNavigate={setView}
            onStartAudioSubject={(subject) => { setAudioResumeFilters({ subject }); setView('audio'); }}
          />
        );
      case 'venues':
        return <Venues store={store} onToast={showToast} />;
      case 'examcontent':
        return <ExamContent store={store} onToast={showToast} />;
      case 'examday':
        return <ExamDayChecklist store={store} onNavigate={setView} />;
      case 'experiences':
        return <Experiences store={store} onToast={showToast} />;
      case 'mindmap':
        return <MindMap store={store} onOpenKeyword={openKeyword} />;
      case 'flashcards':
        return (
          <Flashcards
            store={store}
            onNavigate={setView}
            focusKeyword={focusFlashcardKeyword}
            onConsumeKeyword={() => setFocusFlashcardKeyword(null)}
          />
        );
      case 'acupointtap':
        return <AcupointTap onNavigate={setView} />;
      case 'keiketsureverse':
        return <KeiketsuReverseQuiz onNavigate={setView} />;
      case 'keiketsulibrary':
        return <KeiketsuLibrary onToast={showToast} onNavigate={setView} />;
      case 'keizetsuindex':
        return <KeizetsuIndex onNavigate={setView} />;
      case 'keizetsutextbook':
        return <KeizetsuTextbook store={store} onNavigate={setView} />;
      case 'keizetsupageimages':
        return <KeizetsuPageImages onToast={showToast} onNavigate={setView} onSendToOcr={sendPhotoToOcr} />;
      case 'mnemonics':
        return (
          <MnemonicNotebook
            store={store}
            onToast={showToast}
            onNavigate={setView}
            onOpenFlashcard={openFlashcardKeyword}
            focusKeyword={focusMnemonicKeyword}
            onConsumeFocusKeyword={() => setFocusMnemonicKeyword(null)}
          />
        );
      case 'mnemonicquiz':
        return <MnemonicQuiz store={store} onNavigate={setView} />;
      case 'features':
        return <FeatureIndex onNavigate={setView} />;
      case 'faq':
        return <Faq />;
      case 'clock':
        return <Clock store={store} onToast={showToast} />;
      case 'weather':
        return <Weather store={store} onToast={showToast} />;
      case 'cognitivestyle':
        return <CognitiveStyleGuide onNavigate={setView} onOpenTraining={jumpToTraining} />;
      case 'cognitivetraining':
        return (
          <CognitiveTraining
            initialMode={focusTrainingMode}
            onConsumeInitialMode={() => setFocusTrainingMode(null)}
          />
        );
      case 'g100guide':
        return <G100Guide store={store} onNavigate={setView} />;
      case 'toc':
        return <TableOfContents store={store} onStartQuiz={startCustomQuiz} onOpenKeyword={openKeyword} onNavigate={setView} />;
      case 'glossary':
        return (
          <Toc
            store={store}
            onToast={showToast}
            onNavigate={setView}
            onOpenKeyword={openKeyword}
            onOpenGraphConcept={openGraphConcept}
            onOpenFlashcardKeyword={openFlashcardKeyword}
            onStartCustomQuiz={startCustomQuiz}
            focusKeyword={focusGlossaryTerm}
            onConsumeFocusKeyword={() => setFocusGlossaryTerm(null)}
          />
        );
      case 'connect':
        return (
          <ConnectedLearning
            store={store}
            onToast={showToast}
            focusKeyword={focusKeyword}
            onConsumeKeyword={() => setFocusKeyword(null)}
            onOpenGraph={openGraphConcept}
          />
        );
      case 'settings':
        return (
          <Settings
            store={store}
            onToast={showToast}
            onOpenOcr={openOcr}
            importText={importText}
            onConsumeImportText={() => setImportText('')}
            onNavigate={setView}
          />
        );
    }
  };

  const headerTitle = () => VIEW_TITLES[view] || '鍼灸国試 対策アプリ';

  const pomoOn = !!(store.settings.pomodoro && store.settings.pomodoro.enabled);
  const a11y = store.settings.a11y || {};
  const fontScale = a11y.fontScale || 1;
  const appClassName = [
    'app',
    pomoOn ? 'has-pomo' : '',
    a11y.reduceMotion ? 'reduce-motion' : '',
    a11y.highContrast ? 'high-contrast' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={appClassName} style={fontScale !== 1 ? { zoom: fontScale } : undefined}>
      <Suspense fallback={null}>
        <Pomodoro store={store} onToast={showToast} />
      </Suspense>
      <header className="app-header">
        <h1>
          {view === 'home' ? (
            <>🩺 鍼灸国試 対策アプリ</>
          ) : (
            <>
              {!screenLocked && (
                <button
                  onClick={() => setView('home')}
                  className="back-btn"
                  aria-label="ホームへ"
                >
                  ‹
                </button>
              )}
              {headerTitle()}
            </>
          )}
        </h1>
        {view === 'home' && <p className="subtitle">過去問ベースで、合格まで着実に。</p>}
        {view === 'home' && !screenLocked && (
          <button
            className="hist-open-btn"
            onClick={() => setShowHistory(true)}
            aria-label="直近の履歴"
            title="直近の履歴"
          >
            🕘
          </button>
        )}
        {!screenLocked && (
          <button
            className={`lock-toggle-btn${view === 'home' ? ' with-hist' : ''}`}
            onClick={() => { setScreenLocked(true); showToast('🔒 画面をロックしました（長押しで解除）'); }}
            aria-label="画面をロックする（スクロール・画面移動を止める）"
            title="画面をロックする"
          >
            🔓
          </button>
        )}
      </header>

      {showHistory && (
        <HistoryPanel
          activity={store.activity}
          onClose={() => setShowHistory(false)}
          onJump={jumpToActivity}
          onClear={store.clearActivity}
        />
      )}

      <main>
        {/* バックアップ促しバナー */}
        {needBackup && view !== 'settings' && !inActiveSession && (
          <div className="reminder-banner">
            <span>
              📌 前回の保存（または案内）から{store.settings.answersSinceBackup}問解きました。データ消失に備えて保存しましょう。
            </span>
            <div className="reminder-actions">
              <button className="btn sm primary" onClick={() => doBackup(false)}>
                今すぐ保存
              </button>
              <button
                className="btn sm ghost"
                onClick={() => store.snoozeBackupReminder()}
                aria-label="あとで"
              >
                あとで
              </button>
            </div>
          </div>
        )}
        <Suspense fallback={<ViewLoading />}>{renderView()}</Suspense>
        {/* 音声学習×連結学習：再生中（一時停止中も含む）は画面を離れてもアンマウントしない
            （上のaudioKeepAlive参照）。再生していなければ他の画面と同じく通常どおり
            表示中だけマウントする（不要な常駐で起動後の処理が増えないようにするため）。 */}
        {(view === 'audio' || audioKeepAlive) && (
          <div style={view === 'audio' ? undefined : { display: 'none' }}>
            <AudioMode
              store={store}
              onToast={showToast}
              reviewPreset={audioReview}
              onConsumePreset={() => setAudioReview(false)}
              onNavigate={setView}
              onOpenFlashcardKeyword={openFlashcardKeyword}
              onOpenMnemonicKeyword={openMnemonicKeyword}
              onOpenGraphConcept={openGraphConcept}
              onOpenGlossaryTerm={openGlossaryTerm}
              resumeFilters={audioResumeFilters}
              onConsumeResumeFilters={() => setAudioResumeFilters(null)}
            />
          </div>
        )}
      </main>

      {/* 盲目の受験生からの改善提案（2026-11-14・ユーザー承認済み）#1：トーストは画面にしか
          出ておらず、スクリーンリーダーには伝わらなかった。role/aria-liveで読み上げさせる。 */}
      {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}

      {/* アラームが鳴っている間の画面（時計画面のアラーム。どの画面にいても上に出す） */}
      {ringingAlarm && (
        <Suspense fallback={null}>
          <AlarmRinger
            alarm={ringingAlarm}
            volume={store.settings.alarmVolume ?? 1}
            onStop={() => setRingingAlarm(null)}
            onSnooze={snoozeRingingAlarm}
          />
        </Suspense>
      )}

      {/* 画面ロック中の南京錠マーク（ユーザー指定）：常に画面上に表示し、長押し（0.6秒）
          だけで解除できる。タップでは解除しない（誤って一瞬触れただけで解除されないように）。
          スクロール・画面移動の封じ込め自体は上のuseEffect・ScrollArrows/roadmap-bar/
          MiniPlayer/bottom-navの各箇所で行っており、この要素自体は目印＋解除ボタン。 */}
      {/* ロック中は画面全体を覆う透明な幕で、タップ・クリックを南京錠以外どこにも届かせない
          （以前はスクロールと下部ナビだけ止めていて、画面の中のボタンは押せてしまっていた）。 */}
      {screenLocked && (
        <div
          className="screen-lock-shield"
          aria-hidden="true"
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const now = Date.now();
            if (now - (lockHintAtRef.current || 0) > 2500) {
              lockHintAtRef.current = now;
              showToast('🔒 ロック中です。右下の南京錠を長押し（0.6秒）すると解除できます');
            }
          }}
          onContextMenu={(e) => e.preventDefault()}
        />
      )}
      {screenLocked && (
        <button
          className="screen-lock-badge"
          aria-label="画面はロック中です。長押し（0.6秒）で解除できます"
          title="長押し（0.6秒）で解除"
          {...lockBadgeHandlers}
        >
          <span className="screen-lock-badge-ico">🔒</span>
          <span className="screen-lock-badge-label">ロック中<br />長押しで解除</span>
        </button>
      )}

      {/* 前回の続きからダイアログ（ユーザー指定・2026-11-08）：アプリを開いた直後、
          学習・一問一答・模試・復習・音声学習×連結学習のうち最後に触れていた1件だけを
          機能名・ジャンル名・キーワード名・残り◯問で確認する。 */}
      {resumeCandidate && (
        <div className="modal-backdrop" onClick={resumeDialogNo}>
          <div
            className="modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="resume-dialog-title"
            tabIndex={-1}
            ref={resumeDialogRef}
          >
            <h3 className="modal-title" id="resume-dialog-title">前回の続きから</h3>
            <p>①科目名：{resumeCandidate.subject || 'なし'}</p>
            <p>②ジャンル名：{resumeCandidate.genre || 'なし'}</p>
            <p>③キーワード名：{resumeCandidate.keyword || 'なし'}</p>
            <p>④残り{resumeCandidate.remaining}問</p>
            {resumeCandidate.modeLabel && <p className="muted" style={{ fontSize: 13 }}>読み方：{resumeCandidate.modeLabel}</p>}
            <p style={{ marginTop: 10, fontWeight: 700 }}>続きから始めますか？</p>
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button className="btn primary block" onClick={resumeDialogYes}>はい</button>
              <button className="btn block" onClick={resumeDialogNo}>いいえ</button>
            </div>
          </div>
        </div>
      )}

      {/* 右端のスクロール矢印：長い画面を1画面ずつ動かす。
          **画面の分岐（renderView）の中に入れないこと**——入れるとその画面にしか出ない。
          動かない画面では自分で消える。 */}
      {!screenLocked && <ScrollArrows view={view} />}

      {/* 音声ミニプレーヤー：常時表示（ユーザー指定・2026-11-08）。再生中は音声学習画面
          （フルプレーヤーと並ぶ形）も含めて全画面の下部に常に出す。hidden指定は行わず、
          表示の有無はMiniPlayer自身のsnap.hasPlan/snap.startedの判定だけに委ねる。
          画面ロック中はタップでの画面移動（音声学習画面を開く）を防ぐためhiddenにする。 */}
      <MiniPlayer
        hidden={screenLocked}
        onOpen={() => setView('audio')}
        onJump={(entry, autoPlay) => {
          // 再生履歴・閉じる前の続きへ飛ぶ：同じ絞り込みにそろえて、その問題番号から
          // 誤答・△✕（kind:'review'）は聞いていた並び（ids）と聞いた印（heard）もそのまま渡す
          setAudioResumeFilters({ ...entry, exact: true, autoPlay: !!autoPlay });
          setView('audio');
        }}
        lifted={view !== 'roadmap'}
      />

      {/* 合格ロードマップ：どの画面からでも開ける常設バー（ロードマップ画面自体では非表示） */}
      {view !== 'roadmap' && !screenLocked && (
        <button className="roadmap-bar" onClick={() => setView('roadmap')}>
          <span className="roadmap-bar-ico">🗺️</span>
          <span className="roadmap-bar-label">合格ロードマップ</span>
          <span className="roadmap-bar-cta">開く ›</span>
        </button>
      )}

      <nav className="bottom-nav">
        {NAV.map((n) => (
          <button
            key={n.id}
            className={view === n.id ? 'active' : ''}
            disabled={screenLocked}
            onClick={() => setView(n.id)}
          >
            <span className="ico" style={{ position: 'relative' }}>
              {n.ico}
              {n.id === 'review' && reviewCount > 0 && (
                <span className="nav-dot">{reviewCount > 99 ? '99+' : reviewCount}</span>
              )}
            </span>
            {n.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
