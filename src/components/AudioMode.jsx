import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { mockDays, mockDayWrongIds, mockDayLabel } from '../lib/mockDayAudio.js';
import { isSpeechSupported, loadVoices, speak, cancelSpeech, nativeTtsProblem, openNativeTtsSettings, MIN_SPEECH_RATE, MAX_SPEECH_RATE, clampSpeechRate, browserSpeechRateCapped, speechRateCapFor, expandBatchOps } from '../lib/speech.js';
import * as storage from '../lib/storage.js';
import * as engine from '../lib/audioEngine.js';
import { useAudioEngine } from '../lib/audioEngine.js';
import { VOICE_PRESETS, resolveVoiceURI, presetById } from '../data/voices.js';
import { effectiveTags, shuffle } from '../lib/query.js';
import { dateKey } from '../lib/connect.js';
import { SUBJECT_TAG_NAMES } from '../data/examScope.js';
import { useMindmapData } from '../lib/mindmapDataLoader.js';
import { buildKanaIndex, foldKana, TERM_READINGS, numberToKana } from '../lib/yomi.js';
import { useSpeechText } from '../lib/speechTextLoader.js';
import { homophoneNotesFor, appendHomophoneNotes } from '../lib/homophoneNotes.js';

const SpeechStyleCard = lazy(() => import('./SpeechStyleCard.jsx'));
const RecStudyCard = lazy(() => import('./RecStudyCard.jsx'));
const EarGuideCard = lazy(() => import('./EarGuideCard.jsx'));
const StudyPlanGuideCard = lazy(() => import('./StudyPlanGuideCard.jsx'));
// 束を音声ファイルにして何度も聞く（2026-12-08、アプリ版だけ）。押した時に読み込む
const AudioTracksCard = lazy(() => import('./AudioTracksCard.jsx'));
// 「この言葉が分からない」（2026-12-01）。押した時に読み込む
const UnknownWordsList = lazy(() => import('./UnknownWordsCard.jsx'));
const UnknownWordPicker = lazy(() => import('./UnknownWordsCard.jsx').then((m) => ({ default: m.UnknownWordPicker })));
import { loadUnknownWords } from '../lib/unknownWords.js';
import * as rs from '../lib/recStudy.js';
const ReadingDictTools = lazy(() => import('./SpeechStyleCard.jsx').then((m) => ({ default: m.ReadingDictTools })));
import { reviewPoolFor, buildWeaknessSummary, weaknessSummaryToText, recommendNewPct } from '../lib/reviewPool.js';
import { studyStreak, subjectBalanceWarning, formatPercent, getSubjects } from '../lib/stats.js';
import { normalize, MASTER_STREAK, isLeech as isLeechState, GRADES } from '../lib/srs.js';
import { riskOf } from '../lib/reviewOrder.js';
import { answerGapSec } from '../lib/answerGap.js';
import { SESSION_TARGETS, sessionTargetLabel, estimateAudioSeconds, formatEstimateMinutes, audioSecPerItem, loadAudioPace, nextAudioPace, saveAudioPace, PACE_MIN_SAMPLES } from '../lib/sessionTargets.js';
import { loadTodayMood } from '../lib/mood.js';
import { detectBrokenYesterday, loadStreakBreakLog, breakReasonLabel } from '../lib/streakBreak.js';
import { roundKey, formatRound, isSameRound } from '../lib/round.js';
import { beep, vibrate, bellRing } from '../lib/sound.js';
import { startTicker } from '../lib/pomoTicker.js';
import { isVoiceCommandSupported, parseVoiceCommand, listenOnce } from '../lib/voiceCommand.js';
import { isNativeApp, nativeNotifyDone, nativeBatteryIgnoring, openNativeBatterySettings, nativeKeepAliveSet, nativeKeepAliveClear } from '../lib/nativeBridge.js';
import { detectHeadphoneHint } from '../lib/headphones.js';
import {
  loadAudioReviewLog, recordAudioReviewStart, recordAudioReviewFinish,
  completionRateByTarget, completionRateBySubject, topCombos, recentCombo, previousFinish, logToCsv,
} from '../lib/audioReviewLog.js';
import { latestMissType, missTypeLabel, MISS_TYPES } from '../lib/missTypes.js';
import { useMissTypeHandling } from '../lib/useMissTypeHandling.js';
import { loadSelfKindCounts, recordSelfKindCount } from '../lib/starWeak.js';
import { useMaruReview } from '../lib/useMaruReview.js';
import MaruReviewCard from './MaruReviewCard.jsx';
import ResetControl from './ResetControl.jsx';
import { isNowBestTime } from '../lib/timeOfDay.js';
import { buildCaseLinkMap, keepCasePairsAdjacentObjects } from '../lib/casePairs.js';
import { weakTagClusters } from '../lib/weakClusters.js';
import { roundRobinMerge, buildNewOnlyOrder, buildReviewOnlyOrder, buildMixedNoRepeatOrder } from '../lib/sessionOrder.js';
import { loadReviewZeroLog, daysSinceLastZero } from '../lib/reviewZeroLog.js';
import { loadRoundLog, appendRoundLog, previousForTarget, countForTarget, formatDuration, speedupPct } from '../lib/roundLog.js';
import { loadNextTask, saveNextTask } from '../lib/nextTask.js';
import { buildGenreBreakdown } from '../lib/genreBreakdown.js';
import { LEECH_THRESHOLD } from '../lib/srs.js';
import BreakTimer from './BreakTimer.jsx';
import ManagerReview from './ManagerReview.jsx';
import { SEIRI_BOOK_TITLE, SEIRI_BOOK_ADDED, SEIRI_BOOK_SESSION_KIND, seiriBookQuestions, mergeBookEntry } from '../lib/seiriBook.js';
import { recordAudioHistory, resolveJumpIndex, historyKeyOf, reviewResumePlan, loadAudioHistory, setCurrentAudioContext, openAudioHistoryPanel } from '../lib/audioPlayHistory.js';
import { clearAudioProgressSync, loadAudioProgressSync, saveAudioProgressSync, idsSignature, newerProgress } from '../lib/audioProgressSync.js';
import { resolveBufferUsage, bufferUsageLabel, planStudySession, DEFAULT_BASE_RATIO, estimatedAnswerSeconds } from '../lib/bufferSession.js';
import BufferPlanCard from './BufferPlanCard.jsx';
import { harioBufferEncourage, harioBaseTaskReminder } from '../data/haripan.js';
import { dailyForgettingPick } from '../lib/forgetting.js';
import { todayFocusSubjects } from '../lib/todayFocus.js';
import { scopeCoverage } from '../data/examScope.js';
import { daysUntil } from '../lib/gamify.js';
import { loadSnoozeLog, snoozeCount } from '../lib/snoozeLog.js';
import { loadContentSeedLog, recentlyAddedIds } from '../lib/contentSeedLog.js';
import { conceptsOf } from '../lib/concepts.js';
import { downloadFile } from '../lib/download.js';
import { loadLaterLookup, addLaterLookup, removeLaterLookup } from '../lib/laterLookup.js';
import { loadPronunciationReportLog, appendPronunciationReportLog } from '../lib/pronunciationReportLog.js';
import { recordRephrase } from '../lib/rephraseLog.js';
import { setBreakResumePending, clearBreakResumePending, loadBreakResumePending } from '../lib/audioBreakResumeFlag.js';
import { BODY_LOCATION_SETS } from '../data/bodyLocationMethod.js';
import { useKeiketsuCards } from '../lib/keiketsuCardsLoader.js';
import { resolveDailySubjectIndex, subjectAt, manualSubjectFor, pillPick, wrongCountBySubject } from '../lib/audioDailySubject.js';
import { COURSE_PHASES, catchUpCourse, coursePhaseOrdinal, courseScheduledEnd, courseTimeline, hhmmOf } from '../lib/pomoCourse.js';
import { CONFUSING_PAIRS } from '../lib/confusingPairsChecklist.js';
import { findIfThenScenario } from '../lib/ifThenScenarios.js';
import { readingOrderHintFor } from '../lib/subjectReadingTemplates.js';
import { phaseForDate } from '../data/roadmapPhases.js';
import { EXAM_BLUEPRINT_AM, EXAM_BLUEPRINT_PM } from '../data/examBlueprint.js';
import { buildBlueprintExam } from '../lib/examBuilder.js';
import { recordVoiceAnswerMiss } from '../lib/voiceAnswerLog.js';

// #7 二重符号化（Dual Coding）：問題文の中の自分のキーワード（curTags）だけを
// 白地に黒の反転表示にする。聴覚（読み上げ）＋視覚（強調表示）の二重の符号化を狙う。
// 長いタグから先に当てる（短いタグが先だと長いタグの一部だけ光って不自然になるため）。
function highlightKeywordsInText(text, tags) {
  if (!text || !Array.isArray(tags) || !tags.length) return text;
  const uniq = Array.from(new Set(tags.filter((t) => t && t.length >= 2))).sort((a, b) => b.length - a.length);
  if (!uniq.length) return text;
  let segments = [{ text, hl: false }];
  for (const tag of uniq) {
    const next = [];
    for (const seg of segments) {
      if (seg.hl) { next.push(seg); continue; }
      const parts = seg.text.split(tag);
      if (parts.length === 1) { next.push(seg); continue; }
      parts.forEach((p, i) => {
        if (p) next.push({ text: p, hl: false });
        if (i < parts.length - 1) next.push({ text: tag, hl: true });
      });
    }
    segments = next;
  }
  return segments.map((seg, i) => (seg.hl ? <mark key={i} className="kw-mark">{seg.text}</mark> : seg.text));
}

// C5・C6：声で解答モード向けの表記ゆれ対応（カタカナ/ひらがな・句読点・大小文字を吸収する
// 簡易正規化）。foldKana（yomi.js）は1文字単位のため、文字列全体に適用してから
// 記号を落とす。厳密な音韻比較ではないことを明記しておく。
function normalizeForMatch(s) {
  return (s || '')
    .split('')
    .map(foldKana)
    .join('')
    .replace(/[\s、。・「」『』,.!?！？\-ー〜]/g, '')
    .toLowerCase();
}
// C7：完全一致（match）／惜しい（close、正解の文字の6割以上が聞き取り結果に含まれる）／
// 当たらない（none）の3段階。「惜しい」だけ、もう一度言い直すチャンスを与える。
function voiceMatchLevel(heard, target) {
  const h = normalizeForMatch(heard);
  const t = normalizeForMatch(target);
  if (!h || !t) return 'none';
  // 聞き取りが正解を含む時だけ一致。以前は「正解が聞き取りを含む」でも一致にしていたため、
  // 「足」「の」のように1〜2文字しか聞き取れなかっただけで、正解の一部なら自動で○になっていた。
  // 正解の一部しか言えていない時は「惜しい」として言い直しの機会を出す（8割以上言えていれば一致）。
  if (h.includes(t)) return 'match';
  if (t.includes(h) && h.length >= Math.max(2, Math.ceil(t.length * 0.8))) return 'match';
  const tChars = Array.from(new Set(t.split('')));
  const hitCount = tChars.filter((c) => h.includes(c)).length;
  if (tChars.length > 0 && hitCount / tChars.length >= 0.6) return 'close';
  return 'none';
}

// 四択（選択肢が3つ以上ある、○×でない問題）。画面に選択肢を出し、問題を読んだあと3秒止まる（ユーザー指定）。
const FOUR_CHOICE_GAP_SEC = 3;
// 音声学習の件数チップ（学習画面の10・60・300・900に、録音学習の「1トラック＝15〜25問」の20を足したもの）
const AUDIO_TARGETS = [10, 20, ...SESSION_TARGETS.filter((t) => t !== 10)];
const isFourChoice = (q) => !!q && q.type !== 'ox' && Array.isArray(q.choices) && q.choices.length >= 3;

// E9：混同しやすい科目の組（紛らわしい名前のペア＝CONFUSING_PAIRSと同じ考え方を
// 科目単位に広げたもの）。既存の複数科目ローテーション（rotateSubjects）へそのまま渡す。
const CONFUSING_SUBJECT_PAIRS = [
  ['経絡経穴概論', '東洋医学概論'],
  ['はり理論', 'きゅう理論'],
  ['解剖学', '生理学'],
  ['臨床医学総論', '臨床医学各論'],
];

// A5：周回速度ログ（roundLog.js）の名前空間を音声学習用に分ける（Review.jsxの
//   toReviewRoundTarget＝10000+と同じ考え方。テキスト学習・音声学習・復習の3画面で
//   前回比較・通算回数が混ざらないようにする）。
const toAudioRoundTarget = (v) => 20000 + v;

// 連結モード（検索窓の下に並ぶ10項目）。id=0 は通常（全部順に読む）。
const MODES = [
  { id: 1, icon: '🔗', title: 'キーワード連鎖（芋づる式）', desc: '同じキーワードの問題を続けて読み、関連の強い言葉へ自動でつなげます。', when: '知識を幅広く結びつけたい／通しで復習したい時' },
  { id: 2, icon: '⚖️', title: '比較・対比読み', desc: 'まぎらわしい2つ以上を並べて読み、違いをはっきりさせます。', when: '似た用語を混同しがちな時' },
  { id: 3, icon: '🔢', title: '数値まとめ読み', desc: '覚えにくい数字だけを続けて読み上げます。', when: '数字が苦手／試験直前の総ざらいに' },
  { id: 4, icon: '⬜', title: '穴埋め音声', desc: 'キーワードを伏せて出題し、間をおいてから答えを読みます。', when: '思い出す力（想起）を鍛えたい時' },
  { id: 5, icon: '💪', title: '弱点キーワード優先', desc: 'これまで正答率の低い言葉の問題から順に読みます。', when: '苦手を先につぶしたい時' },
  { id: 6, icon: '📋', title: '選択肢読み上げ→解答', desc: '四択の選択肢まで読み、間をおいてから正解を言います。', when: '手が使えない移動中のミニテストに' },
  { id: 7, icon: '📚', title: '章（カテゴリ）通し読み', desc: '出題基準のカテゴリごとにまとめて読みます。', when: '範囲の全体像を耳でつかみたい時' },
  { id: 8, icon: '📝', title: 'つながりナレーション', desc: 'キーワードの要点を短い語りに再構成して読みます。', when: 'すき間時間でサッと要点確認したい時' },
  { id: 9, icon: '🎯', title: '適応（弱点に自動集中）', desc: 'これまでの正誤に応じて、弱点の問題を厚めに読みます。', when: '解くほど自分専用にしたい時' },
  { id: 10, icon: '📅', title: '今日の連結（デイリー）', desc: '今日の1キーワードと、復習期限が来た問題を優先して読みます。', when: '毎日3〜5分の習慣づけに' },
];
import {
  allKeywords,
  clustersMap,
  relatedKeywordMap,
  chainOrder,
  keywordAccuracy,
  dailyKeyword,
} from '../lib/audioplan.js';
import { scrollBehavior } from '../lib/motion.js';

// 音声学習モード × 連結学習法（強化版）
//   基本フロー: 問題 →（間）→ 正解＋解説 → 次…
//   連結の工夫:
//     #2 科目も読む（横断ミックス） / #1 関連キーワードへ連鎖 /
//     #5 答えの前にヒント / #6 逆向き確認 / #7 まとめ読み / #8 用語カード /
//     #3 弱点キーワード順 / #9 今日の連結 / #10 聞きながら自己採点＆キーワード追加
//   ※ アプリを開いた状態での利用を想定（画面OFF時の継続再生は不可）。

const PHASES = { KEYWORD: 'keyword', QUESTION: 'question', GAP: 'gap', ANSWER: 'answer', NOTE: 'note' };
// 次の問題の問題文が流れ始めてからこの時間内に○△✕を押したら、前の問題に付ける（アプリ内部の目安）
const GRADE_PREV_WINDOW_MS = 6000;
// 何も選ばずに▶を押した時の最初の件数（1セット＝60問。SESSION_TARGETSの60と同じ）
const AUTO_FIRST_TARGET = 60;
// 閉じて開き直した時に、読み方ごと戻せる読み上げの種類（同じ条件で同じ並びを作り直せるもの）
const RESTORABLE_SOURCES = ['all', 'filter', 'tagged', 'keyword', 'daily', 'weak'];
// プレーヤーの中に出す速さ（詳細設定の再生速度と同じ値を使う）
const PLAYER_RATES = [1.0, 1.5, 2.0, 2.5, 3.0, 4.0];
// 速さを細かく変える1段の幅（−／＋ボタン）
const RATE_STEP = 0.1;
const ALL_KW = '__all__';

// 設定トグル1行（初心者向けの説明つき）
function Opt({ on, onToggle, title, desc, disabled }) {
  return (
    <button
      className={`opt-row ${on ? 'on' : ''}`}
      onClick={onToggle}
      disabled={disabled}
      type="button"
    >
      <span className={`opt-switch ${on ? 'on' : ''}`}><span className="opt-knob" /></span>
      <span className="opt-main">
        <span className="opt-title">{title}</span>
        <span className="opt-desc">{desc}</span>
      </span>
    </button>
  );
}

// 音声ファイルで「問題」と数えない案内の項目（テーマ・残り◯問・2周目の案内）
const TRACK_INFO_KINDS = new Set(['intro', 'progress', 'passNote', 'blockNote']);
// 音声ファイルでの考える間（秒数に関係なく固定。ユーザー指定・2026-12-09）
const TRACK_GAP_MS = 3000;

export default function AudioMode({
  store, onToast, reviewPreset, onConsumePreset, onNavigate,
  onOpenFlashcardKeyword, onOpenMnemonicKeyword, onOpenGraphConcept, onOpenGlossaryTerm,
  resumeFilters, onConsumeResumeFilters,
}) {
  const {
    questions, links, history, srs, settings, updateSettings, recordAnswer, setLink, bookmarks, toggleBookmark,
    voiceCloneApiKey, kwMeta, examResults, reviewQuestions, memos, setMemo, setNextDue, loaded,
  } = store;
  const voiceClone = settings.voiceClone || { enabled: false, voiceId: '', voiceName: '' };
  const cloneActive = !!(voiceClone.enabled && voiceClone.voiceId && voiceCloneApiKey);

  const taggedQuestions = useMemo(
    () =>
      questions.filter(
        (q) =>
          (q.tags && q.tags.length) ||
          (links[q.id] && links[q.id].keywords && links[q.id].keywords.length)
      ),
    [questions, links]
  );
  // 復習対象プール：期限優先＋「念のため確認」込み（Session.jsxの「すべて復習」と同じ定義）
  const reviewPool = useMemo(() => reviewPoolFor(questions, srs), [questions, srs]);
  // customReviewIds（Review.jsx等から渡されたid配列）をquestionsへ変換する時、
  // 渡された配列の順序をそのまま保つ（Review.jsxは忘れそうな順・滞留日数順などの
  // 意味のある並びでidを渡しているため、questionsの収録順で作り直すとその並びが消えてしまう）。
  const questionsById = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const orderedByCustomIds = (ids) => ids.map((id) => questionsById.get(id)).filter(Boolean);
  // A7：要注意（リーチ、LEECH_THRESHOLD回以上の誤答）件数。開始前の画面で見えるようにする
  // （学習10・60・300・900の#7と同じ定義・同じ考え方）。
  const audioLeechCount = useMemo(() => questions.filter((q) => isLeechState(srs[q.id])).length, [questions, srs]);
  // 一番上の赤い長丸ボタン：「国家試験の科目×過去に間違えたところ」。日替わりで進む
  // 今日の科目（settings.audioDailySubjectRotationに保存した状態から、日付が変わった時だけ
  // 1つ進める。lib/audioDailySubject.jsが単一の正）の、誤答・△✕の問題だけに絞り込んだプール。
  // タップするだけでこのプールを即座に読み上げ始める（入力の手間ゼロ）。
  const dailySubjectState = useMemo(
    () => resolveDailySubjectIndex(settings.audioDailySubjectRotation),
    [settings.audioDailySubjectRotation]
  );
  useEffect(() => {
    if (!dailySubjectState.changed) return;
    updateSettings({ audioDailySubjectRotation: { index: dailySubjectState.index, dateKey: dailySubjectState.dateKey } });
  }, [dailySubjectState.changed, dailySubjectState.index, dailySubjectState.dateKey, updateSettings]);
  // 手動で選んだ科目（その日のうちだけ。日替わりの順番は変えない）
  const manualPillSubject = manualSubjectFor(settings.audioDailyManualSubject);
  const dailyWrongPick = useMemo(
    () => pillPick(questions, srs, dailySubjectState.index, manualPillSubject),
    [questions, srs, dailySubjectState.index, manualPillSubject]
  );
  const pillCounts = useMemo(() => wrongCountBySubject(questions, srs), [questions, srs]);
  const choosePillSubject = (subject) => {
    const autoSubject = subjectAt(dailySubjectState.index);
    // 自動の今日の科目を選び直した時・選んでいる科目をもう一度押した時は、手動の選択を外す
    if (subject === autoSubject || subject === manualPillSubject) updateSettings({ audioDailyManualSubject: null });
    else updateSettings({ audioDailyManualSubject: { subject, dateKey: dateKey() } });
  };
  const { streak, studiedToday } = useMemo(() => studyStreak(history), [history]);
  const [mood, setMood] = useState(null);
  useEffect(() => { loadTodayMood().then(setMood); }, []);
  const [streakBreakReasonLabel, setStreakBreakReasonLabel] = useState(null);
  useEffect(() => {
    const broken = detectBrokenYesterday(history);
    if (!broken) return;
    loadStreakBreakLog().then((log) => {
      const entry = log[String(broken)];
      const today = new Date(); today.setHours(0, 0, 0, 0);
      if (entry && new Date(entry.at).setHours(0, 0, 0, 0) === today.getTime()) {
        setStreakBreakReasonLabel(breakReasonLabel(entry.reason));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history]);
  // マスター済み累計・科目別マスター率（復習経由＝一度でも間違えた問題のうち）
  const masteredCount = useMemo(
    () => questions.filter((q) => {
      const s = normalize(srs[q.id]);
      return (s.wrongCount || 0) > 0 && (s.correctStreak || 0) >= MASTER_STREAK;
    }).length,
    [questions, srs]
  );
  // 症例の連問（casePairs.js）の隣接維持に使う対応表（元の収録順のquestionsから作る。
  // Session/Quiz/Review.jsxと同じ単一の正。シャッフル・ローテーションで引き離されないように）。
  const caseLinkMap = useMemo(() => buildCaseLinkMap(questions), [questions]);
  const adjustCasePairs = (qs) => keepCasePairsAdjacentObjects(qs, caseLinkMap.linkOf, caseLinkMap.pairOf);

  // 今日の1問（忘却予測の上位、Homeと同じ日替わりローテーション）
  const forgettingPick = useMemo(() => dailyForgettingPick(questions, srs), [questions, srs]);

  // 今日集中すべき科目（Review/Session/Homeと同じtodayFocus.jsを再利用。新しい判定は作らない）
  const focusSubject = useMemo(() => {
    const scope = scopeCoverage(questions, history);
    const picks = todayFocusSubjects(scope, daysUntil(settings.examDate), { questions, limit: 1, examResults });
    return picks[0] || null;
  }, [questions, history, settings.examDate, examResults]);

  // 科目バランスの偏り警告（Home/Analyticsと同じ判定）
  const balanceWarning = useMemo(() => subjectBalanceWarning(history, questions), [history, questions]);

  // 先送り（スヌーズ）記録（Review.jsxと同じ発生源）
  const [snoozeLogState, setSnoozeLogState] = useState({});
  useEffect(() => { loadSnoozeLog().then(setSnoozeLogState); }, []);

  // コンテンツ更新ログ（「🆕 新着だけ」フィルタ用。直近14日に追加された問題id）
  const [seedLog, setSeedLog] = useState([]);
  useEffect(() => { loadContentSeedLog().then(setSeedLog); }, []);
  const recentIds = useMemo(() => recentlyAddedIds(seedLog, Date.now() - 14 * 24 * 60 * 60 * 1000), [seedLog]);

  // 本当に期限が来ている問題（isInReview）のid集合。reviewPoolとの差分が「念のため確認」
  // （Review.jsxのnagameQuestionsと同じ考え方）。
  const reviewIdSet = useMemo(() => new Set((reviewQuestions || []).map((q) => q.id)), [reviewQuestions]);
  const [nagameOnly, setNagameOnly] = useState(false); // 🔎 念のため確認だけ
  const [excludeNagame, setExcludeNagame] = useState(false); // 念のため確認を除外
  const [snoozedOnly, setSnoozedOnly] = useState(false); // 😴 先送り中の問題だけ
  const [excludeSnoozed, setExcludeSnoozed] = useState(false); // 先送り中の問題を除外
  const applyNagameAndSnooze = (list) => {
    let out = list;
    if (nagameOnly) out = out.filter((q) => !reviewIdSet.has(q.id));
    else if (excludeNagame) out = out.filter((q) => reviewIdSet.has(q.id));
    if (snoozedOnly) out = out.filter((q) => snoozeCount(snoozeLogState, q.id) > 0);
    else if (excludeSnoozed) out = out.filter((q) => !snoozeCount(snoozeLogState, q.id));
    return out;
  };

  // 複数科目をバランスよく混ぜて読む「科目ローテーション」（2科目以上選ぶと単一科目選択より優先）
  const [rotateSubjects, setRotateSubjects] = useState([]);

  // 今日の目標（Mascot/Homeの全体の目標）。音声の自己採点もhistoryに積まれるため同じ計算で揃う。
  const dailyGoalCount = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return history.filter((h) => h.at && h.at >= today.getTime()).length;
  }, [history]);
  const dailyGoalTarget = settings.dailyGoal ?? 300;
  const effectiveDailyGoal = mood === 'tired' ? Math.max(20, Math.round(dailyGoalTarget * 0.5)) : dailyGoalTarget;
  // 新規5：今日の目標を達成した瞬間に一度だけお祝いする（それまではヘッダーの数字だけの表示だった）。
  const dailyGoalCelebratedRef = useRef(false);
  useEffect(() => {
    if (effectiveDailyGoal <= 0) return;
    if (dailyGoalCount >= effectiveDailyGoal) {
      if (!dailyGoalCelebratedRef.current) {
        dailyGoalCelebratedRef.current = true;
        onToast?.(`🎉 今日の目標${effectiveDailyGoal}問を達成しました！`);
      }
    } else {
      dailyGoalCelebratedRef.current = false;
    }
  }, [dailyGoalCount, effectiveDailyGoal, onToast]);

  // このタブがバックグラウンドの間に束が終わっても知らせる、既定オフのオプトイン通知。
  const [notifyOn, setNotifyOn] = useState(false);
  const toggleNotify = async () => {
    if (!notifyOn) {
      if (isNativeApp()) { setNotifyOn(true); return; } // アプリ版は端末の通知で知らせる（許可は再生を始めた時に求めている）
      if (typeof Notification === 'undefined') { onToast?.('この端末・ブラウザは通知に対応していません'); return; }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { onToast?.('通知が許可されませんでした'); return; }
    }
    setNotifyOn((v) => !v);
  };

  // 選択肢の順番をシャッフルして読む（「いつも3番」のように位置で覚えてしまうのを防ぐ）
  const [shuffleChoicesOn, setShuffleChoicesOn] = useState(false);
  // 並べ替えは問題ごとに決まった順（この画面を開いている間は同じ）。以前は読み上げを組み直すたびに
  // 乱数で並べ直していたので、画面に出す選択肢の番号と声の「正解は◯番」を合わせられなかった。
  const choiceSeedRef = useRef(Math.floor(Math.random() * 1e9));
  const shuffledChoicesFor = (q) => {
    if (!shuffleChoicesOn || q.type === 'ox' || !Array.isArray(q.choices)) return { choices: q.choices, answerIdx: q.answer };
    let h = choiceSeedRef.current;
    for (const ch of String(q.id)) h = (Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0);
    const rand = () => { h = (Math.imul(h, 1103515245) + 12345) >>> 0; return h / 4294967296; };
    const order = q.choices.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    return { choices: order.map((i) => q.choices[i]), answerIdx: order.indexOf(q.answer) };
  };

  // 読み間違いをその場で報告するミニフォーム（下の「読み方の手動補正」と同じ状態を使う）
  const [pfQuickOpen, setPfQuickOpen] = useState(false);
  // 「この言葉が分からない」で残した言葉（次からは意味を添えて読む）
  const [unknownWords, setUnknownWords] = useState(() => loadUnknownWords());
  const [unknownOpen, setUnknownOpen] = useState(false);
  // #52：誤読報告の履歴一覧（辞書(settings.pronunciationFixes)はtermキーの上書きで
  //   いつ報告したかを持たないため、履歴だけ別に残す）。
  const [pronReportLog, setPronReportLog] = useState([]);
  useEffect(() => { loadPronunciationReportLog().then(setPronReportLog); }, []);
  // #26：「あとで調べる」リスト（検索・用語集を開かず、その場でキーワードを控えておく）。
  const [laterLookup, setLaterLookup] = useState([]);
  useEffect(() => { loadLaterLookup().then(setLaterLookup); }, []);
  const [laterLookupOpen, setLaterLookupOpen] = useState(false);
  // 再生ボタンが4〜5画面下にあったので、「すぐ始める」カード群と検索の細かい条件は開いた時だけ出す
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [searchMoreOpen, setSearchMoreOpen] = useState(false);
  // 件数で「すべて」を自分で選んだか（選んでいない時、何も選ばずに▶で全収録問題を読み始めないように）
  const explicitAllRef = useRef(false);
  // ↑で自動で60問にした印。科目などを選び直したら外す（以前は選んだ科目でも60問だけのまま黙って続いていた）
  const autoTargetRef = useRef(false);
  // #1：体の場所法で読む経穴の組（既定は八会穴、増えたら選べるようにする）
  const [bodyLocationSetId, setBodyLocationSetId] = useState(BODY_LOCATION_SETS[0]?.id || null);
  // #28：宿題リプレイ。「あとで調べる」に登録してから12時間以上経ったものだけを対象にする
  // （同日中に追加したものを「翌日の宿題」として即座に出さないよう、一晩ぶんの間隔を置く）。
  // 同じ問題を何度「あとで調べる」に入れても1回だけ数える（件数の表示と読み上げが重ならないように）
  const homeworkIds = useMemo(
    () => [...new Set(laterLookup.filter((e) => e.questionId && Date.now() - (e.at || 0) >= 12 * 60 * 60 * 1000).map((e) => e.questionId))],
    [laterLookup]
  );

  // 直近の学習セッション（10・60・300・900）で間違えた問題
  const lastSessionMisses = useMemo(() => {
    const session = store.session;
    if (!session || !session.startedAt || !Array.isArray(session.ids)) return [];
    const idsSet = new Set(session.ids);
    const wrongIds = new Set();
    for (const h of history) {
      if (h.at >= session.startedAt && idsSet.has(h.questionId) && !h.correct) wrongIds.add(h.questionId);
    }
    return questions.filter((q) => wrongIds.has(q.id));
  }, [store.session, history, questions]);
  // 週間の読み上げ量（○△✕の自己採点回数）ミニグラフ
  const weeklyAudio = useMemo(() => {
    const DAY = 24 * 60 * 60 * 1000;
    const base = new Date(); base.setHours(0, 0, 0, 0);
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d0 = base.getTime() - i * DAY;
      const d1 = d0 + DAY;
      days.push(history.filter((h) => h.at >= d0 && h.at < d1).length);
    }
    return days;
  }, [history]);
  const weeklyAudioMax = Math.max(1, ...weeklyAudio);
  // K21：想起練習（recallMode／pureRecallOn）限定の今週・先週の比較。
  // バグ防止：buildWeeklyReport方式でnowをずらすと範囲に上限が無く二重に数えるため
  // （実際に以前WeeklyJournal.jsxで踏んだ不具合と同じ形）、[now-7d,now)・[now-14d,now-7d)の
  // 上限つき範囲を自分で計算する。
  const recallWeekStats = useMemo(() => {
    const DAY = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const thisWeek = history.filter((h) => h.source === 'audio-recall' && h.at >= now - 7 * DAY);
    const lastWeek = history.filter((h) => h.source === 'audio-recall' && h.at >= now - 14 * DAY && h.at < now - 7 * DAY);
    const acc = (list) => {
      if (!list.length) return null;
      return Math.round((list.filter((h) => h.correct).length / list.length) * 100);
    };
    return { thisCount: thisWeek.length, lastCount: lastWeek.length, thisAcc: acc(thisWeek), lastAcc: acc(lastWeek) };
  }, [history]);
  // M26：想起練習だけの今日の問題数（通常の今日の目標とは別の、想起にしぼった補助カウント）。
  const recallTodayCount = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return history.filter((h) => h.source === 'audio-recall' && h.at >= today.getTime()).length;
  }, [history]);

  // 連結学習の下ごしらえ（キーワードのクラスタ・関連・弱点・今日の分）
  const kwList = useMemo(() => allKeywords(questions, links), [questions, links]);
  const kwNames = useMemo(() => kwList.map((k) => k.keyword), [kwList]);
  const clusters = useMemo(() => clustersMap(questions, links), [questions, links]);
  const relatedMap = useMemo(() => relatedKeywordMap(questions, links), [questions, links]);
  const weakRanked = useMemo(() => keywordAccuracy(questions, links, history), [questions, links, history]);
  const weakNames = useMemo(() => weakRanked.map((w) => w.keyword), [weakRanked]);
  const dailyKw = useMemo(() => dailyKeyword(questions, links, dateKey()), [questions, links]);
  const hasKeywords = kwNames.length > 0;

  // ソース・キーワード選択（既定は全問題。検索で絞ると filter）
  // resumeFilters（App.jsxの「前回の続きから」ダイアログで「はい」を選んだ時だけ渡される）が
  // あれば、科目/ジャンル/キーワード/回の検索結果読み上げモードで初期化する（一度だけ消費する中継state、
  // 既存のfocusFlashcardKeyword等と同じパターン）。
  const [source, setSource] = useState(() => (resumeFilters ? 'filter' : 'all')); // all|filter（旧: review|tagged|keyword|daily|weak）
  // 体の場所法を選んだ瞬間だけ経穴カードデータを読み込む（起動時バンドルに含めないため）。
  // 経穴カードの読み（361穴）は読み上げの誤読対策にも使うので、音声の画面を開いたら読み込む
  // （起動時の束には入らない。動的importの別チャンク）。
  const keiketsuCards = useKeiketsuCards(true);
  const [mode, setMode] = useState(0); // 連結モード（0=通常, 1〜10）
  const [selectedKeyword, setSelectedKeyword] = useState('');
  // 復習画面の絞り込み条件から渡された問題idだけに絞る場合に使う（未指定なら通常の復習プール全体）
  const [customReviewIds, setCustomReviewIds] = useState(null);
  // 再生履歴から誤答・△✕を開き直した時の「並びをそのまま流す」印（2026-11-15）。
  // customReviewIdsと同じ配列（参照）の時だけ有効——ほかの開始ボタンが新しい配列を入れた瞬間に自然に外れる。
  // 有効な間は、念のため確認・先送り・シャッフル・要注意を先に・件数しぼり込みで並びを組み直さない。
  const [frozenReviewIds, setFrozenReviewIds] = useState(null);
  // いま聞いている誤答・△✕の束（再生履歴に残す単位）。{ key, title, sessionKind, ids, heard:Set, sig }
  const reviewSessionRef = useRef(null);
  // 「間違えた問題を読み上げる」で、学習(10・60・300・900)と同じ目安件数に区切る場合に使う
  // （nullは「すべて」＝従来どおり対象プール全体を読み上げる）。前回選んだ件数を覚えておく
  // （settings.lastAudioReviewTarget、未指定ならnull＝従来どおり毎回「すべて」から）。
  const [reviewTarget, setReviewTarget] = useState(() => settings.lastAudioReviewTarget ?? null);
  const [tracksOpen, setTracksOpen] = useState(false);
  // 「もう一度（同じ件数で別の問題を）」で、対象プールの何件目から切り出すか（周回オフセット）。
  // アプリを閉じて開き直した後も続きの束から始められるよう覚えておく（新規#10）。
  const [reviewOffset, setReviewOffset] = useState(() => settings.lastAudioReviewOffset ?? 0);
  const reviewOffsetRef = useRef(reviewOffset);
  reviewOffsetRef.current = reviewOffset;
  // reviewOffsetを変える操作は必ずこれを通して設定へ覚えておく（新規#10。setReviewOffsetを
  // 直接呼ぶとその場では動くが、閉じて開き直した時に前回の続きへ戻れなくなる）。
  const setReviewOffsetPersist = (updater) => {
    // 設定（App側の状態）への書き込みは、更新関数の外で行う（更新関数は描画の途中で呼ばれるので、
    // その中で App の状態を変えると「描画中に別の部品を更新した」警告になり、更新が落ちることがある）
    const next = typeof updater === 'function' ? updater(reviewOffsetRef.current) : updater;
    reviewOffsetRef.current = next;
    setReviewOffset(next);
    updateSettings({ lastAudioReviewOffset: next });
  };
  // 「まだ解いていない問題だけ」（検索フィルタ側に件数チップを使い回す）
  const [newOnly, setNewOnly] = useState(false);
  // ○の見直し／○の高速回転・本番想定・就寝前まとめの音声セッション中かどうか。recordAnswerのsource・
  //   見直し時の自動メモ・読み上げの最初の案内の題に使う。startMaruAudio等が設定し、他の開始経路でnullに戻す。
  const audioSessionKindRef = useRef(null);
  // 派生#41：直前（または今）のセッションが「◯分だけ」ミニセッションなら、その分数を保持する。
  //   完了画面の「もう5分だけ続ける」ボタン用。startQuickMinuteが設定し、他の明示的な
  //   セッション開始経路（audioSessionKindRefと同じ場所）でnullに戻す。
  const quickMinuteActiveRef = useRef(null);
  // 忘却リスクを「しきい値以上」ではなく「リスク上位◯件」で選ぶ時の件数（nullなら未使用）
  const [riskTopN, setRiskTopN] = useState(null);
  // ⚡ 問題文を省略し、正解と一言解説だけを素早く読む（ケアレスミス向けの超高速モード）
  const [skipQuestionText, setSkipQuestionText] = useState(false);
  // 🔔 考える時間（間）の前後に短い合図音を鳴らす
  const [beepOn, setBeepOn] = useState(false);
  // 📳 次の問題に進むたびに軽く振動する（Android系のブラウザのみ対応）
  const [vibrateTickOn, setVibrateTickOn] = useState(false);
  // 👆 画面を大きくタップして自己採点（タップ＝○・長押し＝✕）
  const [wideTapOn, setWideTapOn] = useState(false);
  const wideTapDownRef = useRef(0);
  // 盲目の受験生からの改善提案#3：独自のスワイプ操作（左右で前へ/次へ）は、
  // スクリーンリーダー自体のスワイプ操作（VoiceOver/TalkBack等）とぶつかる可能性がある。
  // 自動検知はできないため、手動でオフにできるようにする（既定はON＝今までどおり）。
  const [swipeNavOn, setSwipeNavOn] = useState(true);
  // 🎙️ 声で自己採点・操作（○/△/✕・次へ/前へ/止めて）。既定オフのオプトイン。
  const [voiceControlOn, setVoiceControlOn] = useState(false);
  // C5〜C7：声で解答モード（自由回答を声で言い、正解語と突き合わせて自動で○判定する）。
  // 既定オフ。安全のため「一致した時だけ自動で○」――聞き取れない・一致しない場合は
  // 一切自動✕にせず、そのまま通常の答え合わせへ進む（既存の声コマンドによる自己採点
  // とは別物：voiceControlOnは○/△/✕という決まった言葉を認識するだけで、こちらは
  // 答えの内容そのものを認識する）。
  const [voiceAnswerOn, setVoiceAnswerOn] = useState(false);
  const [voiceAnswerHeard, setVoiceAnswerHeard] = useState(null); // {questionId, heard, matched}
  const [voiceAnswerStats, setVoiceAnswerStats] = useState({ attempts: 0, matched: 0 });
  // 声が聞き取れなかった（no-speech）回数。3回続いたら一度だけヒントを出す
  // （voiceControlOn・voiceAnswerOnの両方の聞き取りで共用）。
  const noSpeechCountRef = useRef(0);
  const noSpeechHintShownRef = useRef(false);
  const micDeniedShownRef = useRef(false);
  const noteNoSpeech = (e) => {
    // マイクが許可されていない・この端末で音声認識が使えない時は、何度も聞き取りに失敗し続けるだけに
    // ならないよう理由を1回だけ知らせる（アプリ版で初めて使う時に出やすい）
    const code = e?.error || '';
    if ((code === 'not-allowed' || code === 'service-not-allowed' || code === 'not-supported') && !micDeniedShownRef.current) {
      micDeniedShownRef.current = true;
      onToast?.(code === 'not-supported'
        ? '🎙️ この端末では音声認識を使えません'
        : '🎙️ マイクが許可されていません。端末の設定 → アプリ → 鍼灸国試対策 → 権限 から許可してください');
      return;
    }
    noSpeechCountRef.current += 1;
    if (noSpeechCountRef.current >= 3 && !noSpeechHintShownRef.current) {
      noSpeechHintShownRef.current = true;
      onToast?.('🔈 声が聞き取れないことが続いています。周囲が静かな場所で試すといいかもしれません');
    }
  };
  // A1：完全想起モード（選択肢を一切読まず、問題文だけ→無音→声に出す→正解、という
  // より本番に近い想起練習）。recallModeに「選択肢を読まない＋間を長めにする」を重ねた版。
  const [pureRecallOn, setPureRecallOn] = useState(false);
  // A2：無音の長さを固定値ではなく、個人の解答ペース（estimatedAnswerSeconds）から
  // 1問ごとに計算し直す。
  const [adaptiveGapOn, setAdaptiveGapOn] = useState(false);
  // I15・I16・M24：体の場所法（経穴）で、位置→経穴名・経絡を声に出してから正解を聞く
  // 双方向の想起ステップ（source==='bodyLocation'の時だけ意味を持つ）。
  const [keiketsuRecallOn, setKeiketsuRecallOn] = useState(false);
  // H13：「自分の言葉で言い直す録音」の前に「後輩に教えるつもりで」という一言を読む。
  const [teachModeOn, setTeachModeOn] = useState(false);
  const recordStartAtRef = useRef(0);
  // 🎧 イヤホン接続を確認できた時だけ自動再生する
  const [headphoneOnly, setHeadphoneOnly] = useState(false);
  const [headphoneHint, setHeadphoneHint] = useState(null);
  // 10問ごとに「ここまで◯問、残り◯問」を声で知らせる
  const [progressAnnounceOn, setProgressAnnounceOn] = useState(false);
  // 再生スタイル：インプット（聞くだけ・自動で正解まで進む＝既定）／アウトプット（間で一度止め、
  // 「解答を見る」を押すまで正解を言わない＝自分で思い出す・解答してから答え合わせする形）。
  const [outputModeOn, setOutputModeOn] = useState(false);
  // このセッションで△・✕にした問題を、最後まで聞き終えたあと自動でもう一度だけ回す
  const [autoRequeueWrongOn, setAutoRequeueWrongOn] = useState(false);
  const requeuedRef = useRef(false);
  // 60問区切りで自動的にひと休み（Session.jsxの60問区切りの休憩と同じ考え方）
  const breakNotifiedRef = useRef(-1);
  // #43：次のセットまでの小休止を選べる（続ける/1分/5分/手動）。トーストで知らせるだけだった
  // ものを、実際に選べるバナーに変える。
  const [breakPending, setBreakPending] = useState(false);
  // 盲目の受験生からの改善提案#25・#29：区切りの理由（件数／時間／耳の疲労）で
  // バナーの文言・ボタンを出し分ける（既存の件数区切りのバナーをそのまま再利用する）。
  const [breakReason, setBreakReason] = useState('count');
  // 盲目の受験生からの改善提案#10：休憩バナーが出た時、フォーカスを自動で先頭の
  // ボタンへ移す（画面を見ずにタブ移動だけで選べるように）。
  const breakFirstBtnRef = useRef(null);
  // App.jsxの前回の続きからダイアログで実機QAで発見した問題と同じ対処：refへの反映を
  // 待つのではなく、実際にDOMへ現れた瞬間をMutationObserverで直接捉える方が確実。
  useEffect(() => {
    if (!breakPending) return;
    const sel = '[role="region"][aria-label="休憩の選択"] button';
    if (document.querySelector(sel)) { breakFirstBtnRef.current?.focus(); return; }
    const obs = new MutationObserver(() => {
      const el = document.querySelector(sel);
      if (el) { el.focus(); obs.disconnect(); }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, [breakPending]);
  const breakTimerRef = useRef(null);
  useEffect(() => () => { if (breakTimerRef.current) clearTimeout(breakTimerRef.current); }, []);
  // このセッションで自己採点した件数（声で読み上げる正答率の算出に使う。採点していなければnull扱い）
  const [sessionGradedCount, setSessionGradedCount] = useState(0);
  // 音声レビューの実施ログ（よく使う組み合わせ・完了率のおすすめに使う）
  const [audioLog, setAudioLog] = useState([]);
  useEffect(() => { loadAudioReviewLog().then(setAudioLog); }, []);
  useEffect(() => { detectHeadphoneHint().then(setHeadphoneHint); }, []);
  // 誤答理由（型）の分類データ（終了時の型別の件数読み上げに使う。新規#2）。
  // useMissTypeHandling（Session.jsx/Review.jsxと同じ単一の正）を使うことで、
  // ここで新しく分類した時もsetNextDueによる型別の間隔調整が効くようにする
  // （以前は直接recordMissTypeだけを呼び、間隔調整が一切効いていなかった）。
  const { missTypes, onMissType } = useMissTypeHandling(setNextDue);
  // 学習(10・60・300・900)と同じく、△✕の自己採点をstarWeak.js（★弱点レベル）にも記録する
  // （以前は一度も呼んでおらず、音声の自己採点がG-100チェックリスト等の★判定に反映されていなかった）。
  const [selfKindCounts, setSelfKindCounts] = useState({});
  useEffect(() => { loadSelfKindCounts().then(setSelfKindCounts); }, []);
  // 🎵 束の「プレイリスト」（新規#3）。{target, subject}の配列。現在の束が終わったら次へ進む。
  const [playlistQueue, setPlaylistQueue] = useState([]);
  // 🎙️ 声コマンドの言い回しを自分で登録する辞書（新規#7）。[{word, type, kind}]。
  const voiceCommandWords = settings.voiceCommandWords || [];
  const [vcWord, setVcWord] = useState('');
  const [vcKind, setVcKind] = useState('maru');

  // 上部の検索フィルタ（科目名 / ジャンル / キーワード、いずれも未選択OK）
  // ミニプレーヤーの「続きから」「再生履歴」から飛んでくる位置（まだ飛び終えていないぶん）
  const pendingJumpRef = useRef(null);
  const [jumpNonce, setJumpNonce] = useState(0);
  const togglePlayRef = useRef(null);
  // 「選んだらそのまま再生」の予約。以前は setTimeout(300ms) で、その時の描画の togglePlay を
  // 呼んでいたため、①直前に変えたスリープタイマー等が効かない（古い値のまま）②計画の組み直しが
  // 300msに間に合わない（体の場所法の読み込み等）と古い束を再生し、すぐ読み込み直しで止まる、が起きた。
  // 計画をエンジンへ読み込んだ直後に、最新の togglePlay で1回だけ再生する（組み直しが無い時は1.2秒後に再生）。
  const autoPlayReqRef = useRef(0);
  const latestPlanSigRef = useRef(null);
  const requestAutoPlay = () => {
    scrollToPlayer();
    const at = Date.now();
    autoPlayReqRef.current = at;
    // 組み直しが起きない（同じ束をもう一度選んだ）時の受け皿。組み直し中（エンジンの束と
    // 画面の束がまだ違う）なら待ち続け、古い束を再生しない（5秒で諦める）。
    const check = () => {
      if (autoPlayReqRef.current !== at) return;
      const snapNow = engine.getSnapshot();
      if (snapNow.planSig !== latestPlanSigRef.current || !snapNow.hasPlan) {
        if (Date.now() - at < 5000) setTimeout(check, 300); else autoPlayReqRef.current = 0;
        return;
      }
      autoPlayReqRef.current = 0;
      if (!snapNow.playing) togglePlayRef.current?.();
    };
    setTimeout(check, 900);
  };
  const [filterSubject, setFilterSubject] = useState(() => resumeFilters?.subject || '');
  const [filterGenre, setFilterGenre] = useState(() => resumeFilters?.genre || '');
  const [filterKeyword, setFilterKeyword] = useState(() => resumeFilters?.keyword || '');
  const [filterRound, setFilterRound] = useState(() => resumeFilters?.round || '');
  useEffect(() => {
    // resumeFiltersは「前回の続きから」ダイアログのはいを押した時だけ渡される一度だけ消費する
    // 中継stateだが、lastView復元（App.jsxのviewRestored）がこの画面を先に開いてしまっている場合、
    // AudioModeは既にマウント済みのままダイアログのはいが後から押される——その場合、上のuseStateの
    // 遅延初期化（resumeFilters?.subject等、マウント時の1回だけ評価される）はもう効かない。
    // ここを依存配列[resumeFilters]にして、マウント後にresumeFiltersが(null→値)に変わった時にも
    // 同じ内容を効かせる（最初からresumeFilters付きで新規マウントした場合は、遅延初期化と
    // この効果の両方が同じ値を適用するだけで無害）。
    if (!resumeFilters) return;
    // 前回の続きから（はい）：保存した読み方（連結学習モード・読み上げ方・件数）ごと戻し、その問題から再生
    if (resumeFilters.fromProgress) {
      const p = loadAudioProgressSync();
      if (p && p.st && applySavedState(p.st)) {
        resumeAudioRef.current = p;
        resumeFirstLoadRef.current = true;
        requestAutoPlay();
        onConsumeResumeFilters?.();
        return;
      }
    }
    if (resumeFilters.exact && resumeFilters.kind === 'review') {
      applyReviewEntry(resumeFilters, !!resumeFilters.autoPlay);
      onConsumeResumeFilters?.();
      return;
    }
    if (resumeFilters.exact) {
      // 下部ミニプレーヤーの「続きから」「再生履歴」から来た時（2026-11-15）：
      // その履歴と同じ絞り込みにそろえ（空の項目は空へ戻す）、通常の読み上げにしてから、
      // 計画が組み上がったあとで記録の位置へ飛ぶ（下の「履歴の位置へ飛ぶ」効果）。
      const j = {
        subject: resumeFilters.subject || '', genre: resumeFilters.genre || '',
        keyword: resumeFilters.keyword || '', round: resumeFilters.round || '',
        index: Number(resumeFilters.index) || 0, total: Number(resumeFilters.total) || 0,
        autoPlay: !!resumeFilters.autoPlay,
        qid: resumeFilters.qid || '', done: !!resumeFilters.done, at: Date.now(),
        // 💾で保存したもの（pin|…）から来た時は、その行を消す（自動の履歴を取り違えて消さない）
        entryKey: resumeFilters.key || '',
        // 件数しぼり込みの記録がある履歴だけ、その件数と位置へそろえる（無い古い履歴は今の設定のまま）
        target: resumeFilters.target === undefined ? (reviewTarget || null) : (resumeFilters.target || null),
        offset: resumeFilters.target === undefined ? (reviewOffset || 0) : (resumeFilters.offset || 0),
      };
      j.source = j.subject || j.genre || j.keyword || j.round ? 'filter' : 'all';
      const same = mode === 0 && source === j.source && filterSubject === j.subject
        && filterGenre === j.genre && filterKeyword === j.keyword && String(filterRound || '') === j.round
        && (reviewTarget || null) === j.target && (reviewOffset || 0) === j.offset;
      if ((reviewTarget || null) !== j.target) setReviewTarget(j.target);
      if ((reviewOffset || 0) !== j.offset) setReviewOffsetPersist(j.offset);
      if (!same) {
        rebuildStop();
        // 別の束へ移る時は、前の束の自己採点の数を持ち越さない（終わった時の「◯問のうち正答率…」がずれる）
        setSessionGradedCount(0); setSessionWrong([]); setSessionWrongKinds({}); setSessionLatencies([]);
      }
      setMode(0);
      setSource(j.source);
      setFilterSubject(j.subject);
      setFilterGenre(j.genre);
      setFilterKeyword(j.keyword);
      setFilterRound(j.round);
      pendingJumpRef.current = j;
      cameFromResumeRef.current = true;
      setJumpNonce((n) => n + 1);
      onConsumeResumeFilters?.();
      return;
    }
    rebuildStop();
    // 渡された条件どおりにそろえる。以前は渡されなかった項目（ジャンル・キーワード等）と連結学習モードを
    // そのまま残していたため、カレンダーの「同じ条件でもう一度」や前回の続きからで、前に選んでいた
    // 別の絞り込み・読み方のまま始まっていた。
    setMode(0);
    setSource('filter');
    setFilterSubject(resumeFilters.subject || '');
    setFilterGenre(resumeFilters.genre || '');
    setFilterKeyword(resumeFilters.keyword || '');
    setFilterRound(resumeFilters.round || '');
    onConsumeResumeFilters?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeFilters]);
  // 誤答・△✕の履歴（kind:'review'）を開き直す：聞いていた並びのうち、まだ聞いていない問題だけを流す。
  // 再生履歴・前回の続きからダイアログ・閉じて開き直した時の自動復元の3か所から使う（単一の正）。
  function applyReviewEntry(entryIn, autoPlayIt) {
      // 問題集（黄色い丸）の束は、再生履歴・前回の続きから開いた時も、あとから足された問題を後ろへ足す
      // （以前は黄色い丸から開いた時だけで、履歴から開くと足された問題が入らなかった）
      const entry = entryIn && entryIn.sessionKind === SEIRI_BOOK_SESSION_KIND && seiriBookList.length
        ? mergeBookEntry(entryIn, seiriBookList.map((q) => String(q.id)))
        : entryIn;
      // 誤答・△✕の再生履歴から来た時：聞いていた問題の並びそのものを、まだ聞いていない問題だけ流す。
      // 並びは元のまま全部、続きの位置から始める（以前は未聴だけに組み直していて、番号も総数も変わった）
      const { ids: playIds, start: startAt } = reviewResumePlan(entry);
      const restart = !!entry.done;
      // 💾で保存した所（その時点の写し）から開いた時は、同じ題の自動の履歴にある「聞いた印」も合わせる。
      // 以前は写しの古い印だけで聞き直し始め、続けて聞くと自動の履歴が古い印で上書きされ、
      // そのあと聞いた分の印が消えていた（例：黄色い丸の本で500問聞いた印が、50問ぶんに戻る）。
      const playSet = new Set(playIds.map(String));
      const autoSame = entry.pinned
        ? loadAudioHistory().find((h) => !h.pinned && h.key === historyKeyOf({ kind: 'review', title: entry.title }))
        : null;
      const heardIds = new Set((entry.heard || []).map(String));
      if (autoSame && !autoSame.done) (autoSame.heard || []).forEach((id) => { if (playSet.has(String(id))) heardIds.add(String(id)); });
      rebuildStop();
      // 前の束の自己採点の数を持ち越さない（終わった時の正答率・「聞くだけ」の数がずれる）
      setSessionGradedCount(0); setSessionWrong([]); setSessionWrongKinds({}); setSessionLatencies([]);
      setMode(0);
      setFilterSubject(''); setFilterGenre(''); setFilterKeyword(''); setFilterRound('');
      setReviewTarget(null);
      setReviewOffsetPersist(0);
      setSource('review');
      setCustomReviewIds(playIds);
      setFrozenReviewIds(playIds);
      audioSessionKindRef.current = ['maruReview', 'maruFast', SEIRI_BOOK_SESSION_KIND].includes(entry.sessionKind) ? entry.sessionKind : null;
      quickMinuteActiveRef.current = null;
      reviewSessionRef.current = {
        key: historyKeyOf(entry), title: entry.title, sessionKind: entry.sessionKind || '',
        ids: [...(entry.ids || [])], heard: new Set(entry.done || restart ? [] : heardIds), sig: null,
      };
      pendingJumpRef.current = {
        review: true, playIds, key: entry.key || historyKeyOf(entry), autoPlay: !!autoPlayIt,
        done: !!entry.done, heardCount: heardIds.size, startAt, at: Date.now(),
      };
      cameFromResumeRef.current = true;
      setJumpNonce((n) => n + 1);
  }
  // アプリ起動時の「前回の続きから」ダイアログ（App.jsx）で「はい」を選んでこの画面を開いた
  // 場合だけ、プレーヤーの位置まで自動で画面をスクロールする（ユーザー指定・2026-11-11）。
  // resumeFiltersは上の効果で消費されnullに戻るため、初回描画時の値をrefに固定しておく。
  const cameFromResumeRef = useRef(!!resumeFilters);
  // 学習（10・60・300・900）の検索窓にある自由語検索を音声学習にも組み込む（単一の正の移植）。
  const [filterTerm, setFilterTerm] = useState('');
  const [bookmarkOnly, setBookmarkOnly] = useState(false);
  const [minRisk, setMinRisk] = useState(0);
  const [minWrong, setMinWrong] = useState(0);
  const [leechFirst, setLeechFirst] = useState(false); // リーチ（要注意）を優先して読む
  const [recentOnly, setRecentOnly] = useState(''); // ''|'today'|'week'：直近の誤答だけに絞る
  const [recentOnlyFilter, setRecentOnlyFilter] = useState(false); // 🆕 新着だけ（直近14日に追加された問題）
  // 出題形式でしぼる（2026-11-08追加・ユーザー指定）。一問一答＝原問（round設定あり）ではない
  // 派生問題、マルバツ＝type==='ox'。独立したON/OFFで組み合わせられる（両方ONなら「派生かつ○×」
  // だけに絞られる）。音声で科目を再生する時、今まではこの区別が一切無く、原問の4択・派生の
  // 一問一答・○×がすべて混ざったまま読み上げられていた。
  const [derivedOnly, setDerivedOnly] = useState(false); // 一問一答（派生）だけ
  const [oxOnly, setOxOnly] = useState(false); // マルバツ（○×）だけ
  // A1：新規:復習の割合（学習10・60・300・900の「新規と復習の割合」スライダーと同じ考え方）。
  // 既定null＝未指定なら従来どおり（全件読み上げ・検索結果そのまま）。次回開いた時に前回の値を
  // 覚えておく（settings.audioNewPct、学習10・60・300・900のsettings.sessionNewRatio同期と同じ考え方）。
  const [audioNewPct, setAudioNewPct] = useState(null);
  const audioNewPctSyncedRef = useRef(false);
  useEffect(() => {
    if (audioNewPctSyncedRef.current || !loaded) return;
    audioNewPctSyncedRef.current = true;
    if (settings.audioNewPct != null) setAudioNewPct(settings.audioNewPct);
  }, [loaded, settings.audioNewPct]);
  const changeAudioNewPct = (v) => {
    rebuildStop();
    setAudioNewPct(v);
    updateSettings({ audioNewPct: v });
  };
  const [reviewZeroLog, setReviewZeroLog] = useState({});
  useEffect(() => { loadReviewZeroLog().then(setReviewZeroLog); }, []);
  const audioReviewStalledDays = useMemo(() => daysSinceLastZero(reviewZeroLog) || 0, [reviewZeroLog]);
  const uniqJa = (arr) => Array.from(new Set(arr.filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ja'));
  // 上の選択で段階的にしぼり込む（科目→ジャンル→キーワード）
  // 科目名は出題基準の1〜14番順（学習10・60・300・900のsubjectsと同じ並び）。
  // 基準にない科目名（表記ゆれ等）は末尾に追加する。
  const subjectOptions = useMemo(() => {
    const present = getSubjects(questions);
    const ordered = SUBJECT_TAG_NAMES.filter((s) => present.includes(s));
    const extra = present.filter((s) => !SUBJECT_TAG_NAMES.includes(s));
    return [...ordered, ...extra];
  }, [questions]);
  const afterSubject = useMemo(() => {
    // 複数科目を交互に混ぜて読む「科目ローテーション」（2科目以上選ぶと単一の科目選択より優先）。
    if (rotateSubjects.length >= 2) {
      return roundRobinMerge(rotateSubjects.map((s) => questions.filter((q) => q.subject === s)));
    }
    return filterSubject ? questions.filter((q) => q.subject === filterSubject) : questions;
  }, [questions, filterSubject, rotateSubjects]);
  // ジャンル＝出題基準のカテゴリ（q.genre）。キーワード＝細かい語（タグ＋連結キーワード）。
  const genreOptions = useMemo(
    () => uniqJa(afterSubject.flatMap((q) => (q.genre ? [q.genre] : []))),
    [afterSubject]
  );
  const afterGenre = useMemo(
    () => (filterGenre ? afterSubject.filter((q) => q.genre === filterGenre) : afterSubject),
    [afterSubject, filterGenre]
  );
  const kwsOf = (q) => [...(q.tags || []), ...((links[q.id]?.keywords) || [])];
  const keywordOptions = useMemo(
    () => uniqJa(afterGenre.flatMap(kwsOf)),
    [afterGenre, links] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const keywordSections = useMemo(() => buildKanaIndex(keywordOptions), [keywordOptions]);
  const afterKeyword = useMemo(
    () => (filterKeyword ? afterGenre.filter((q) => kwsOf(q).includes(filterKeyword)) : afterGenre),
    [afterGenre, filterKeyword, links] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const roundOptions = useMemo(
    () => Array.from(new Set(afterKeyword.map((q) => roundKey(q.round)).filter((r) => r != null))).sort((a, b) => Number(b) - Number(a)),
    [afterKeyword]
  );
  // 再生中（束を聞いている間）は、絞り込みに使う解答履歴・SRSを再生を始めた時点のまま固定する。
  // 以前は「まだ解いていない問題だけ」（隙間時間の「5分だけ」も同じ）で1問自己採点するたびに
  // その問題が対象から外れて件数が変わり、束が読み込み直されて再生がその場で止まっていた
  // （誤答回数・忘却リスクでしぼっている時も同じ）。止まっている間はいつも最新を使う。
  const engineStartedForFilter = useAudioEngine().started;
  const filterDataRef = useRef({ history, srs });
  if (!engineStartedForFilter) filterDataRef.current = { history, srs };
  const filterHistory = filterDataRef.current.history;
  const filterSrs = filterDataRef.current.srs;
  const recentWrongIds = useMemo(() => {
    if (!recentOnly) return null;
    const now = Date.now();
    const since = recentOnly === 'today' ? now - 24 * 60 * 60 * 1000 : now - 7 * 24 * 60 * 60 * 1000;
    const ids = new Set();
    for (const h of filterHistory) if (!h.correct && h.at >= since) ids.add(h.questionId);
    return ids;
  }, [recentOnly, filterHistory]);
  // まだ一度も解いていない問題かどうかの判定用（#29「まだ解いていない問題だけ」）
  const answeredIds = useMemo(() => new Set(history.map((h) => h.questionId)), [history]);
  const answeredIdsForFilter = useMemo(() => new Set(filterHistory.map((h) => h.questionId)), [filterHistory]);
  const filteredPool = useMemo(() => {
    let pool = filterRound ? afterKeyword.filter((q) => isSameRound(q.round, filterRound)) : afterKeyword;
    if (bookmarkOnly) pool = pool.filter((q) => bookmarks[q.id]);
    if (newOnly) pool = pool.filter((q) => !answeredIdsForFilter.has(q.id));
    if (minWrong > 0) pool = pool.filter((q) => (normalize(filterSrs[q.id]).wrongCount || 0) >= minWrong);
    // 忘却リスクは「しきい値以上」（minRisk）と「リスク上位◯件」（riskTopN）のどちらか一方。
    // riskTopNを選んでいる時はminRiskのしきい値は使わず、リスクの高い順に並べて件数で切る。
    if (riskTopN) {
      pool = [...pool].sort((a, b) => riskOf(b, filterSrs) - riskOf(a, filterSrs)).slice(0, riskTopN);
    } else if (minRisk > 0) {
      pool = pool.filter((q) => Math.round(riskOf(q, filterSrs) * 100) >= minRisk);
    }
    if (recentWrongIds) pool = pool.filter((q) => recentWrongIds.has(q.id));
    if (recentOnlyFilter) pool = pool.filter((q) => recentIds.has(q.id));
    // 出題形式でしぼる：一問一答（派生＝round未設定）／マルバツ（○×）。coverage.jsの
    // 「原問＝round設定あり」と同じ基準を使う（新しい判定ロジックは作らない）。
    if (derivedOnly) pool = pool.filter((q) => !q.round);
    if (oxOnly) pool = pool.filter((q) => q.type === 'ox');
    // 自由語検索（学習(10・60・300・900)のtermと同じ照合先・同じ判定）。科目をまたいで探せる。
    const t = filterTerm.trim().toLowerCase();
    if (t) {
      pool = pool.filter((q) => {
        const hay = [q.question, q.subject, q.round, ...(q.choices || []), q.explanation, ...effectiveTags(q, links)].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(t);
      });
    }
    return pool;
  }, [afterKeyword, filterRound, bookmarkOnly, bookmarks, newOnly, answeredIdsForFilter, minWrong, minRisk, riskTopN, filterSrs, recentWrongIds, recentOnlyFilter, recentIds, derivedOnly, oxOnly, filterTerm, links]);
  const filterActive = !!(filterSubject || filterGenre || filterKeyword || filterRound || filterTerm || bookmarkOnly || newOnly || minWrong > 0 || minRisk > 0 || riskTopN || recentOnly || recentOnlyFilter || derivedOnly || oxOnly || rotateSubjects.length > 0);
  useEffect(() => {
    if (!autoTargetRef.current) return;
    if (filterActive || source !== 'all' || mode !== 0) {
      autoTargetRef.current = false;
      setReviewTarget((cur) => (cur === AUTO_FIRST_TARGET ? null : cur));
    }
  }, [filterActive, source, mode]);
  // ○の見直し・○の高速回転（学習10・60・300・900と同じuseMaruReview/MaruReviewCardをそのまま使う）。
  // 検索の絞り込み（filteredPool）を引き継ぐ。
  const {
    maruExcludeMastered, setMaruExcludeMastered,
    maruStatusAll, maruUncertainCount, maruStatusFiltered, maruPool,
  } = useMaruReview(filteredPool, history, srs);
  const fastSkipAutoRef = useRef(false);
  const startMaruAudio = (pool, fast) => {
    rebuildStop();
    setMode(0);
    setSource('review');
    setCustomReviewIds(pool.map((q) => q.id));
    setReviewOffsetPersist(0);
    setReviewTarget(null);
    setSessionGradedCount(0);
    setSessionWrong([]);
    setSessionWrongKinds({});
    setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    audioSessionKindRef.current = fast ? 'maruFast' : 'maruReview';
    quickMinuteActiveRef.current = null;
    // 高速回転は問題文を省略して読む。自分でオンにしていなかった時は、この束が終わったら元に戻す
    // （以前はオンのまま残り、ふつうの読み上げでも問題文が読まれなくなっていた）。
    if (fast && !skipQuestionText) { setSkipQuestionText(true); fastSkipAutoRef.current = true; }
    onToast?.(fast ? `⚡ ○の高速回転を音声で始めます（${pool.length}問）` : `📝 ○の見直しを音声で始めます（${pool.length}問）`);
    requestAutoPlay();
  };
  // 弱点タグ（学習(10・60・300・900)のweakTagsと同じ単一の正=weakClusters.jsを移植。タップでキーワードしぼり）。
  const weakAudioTags = useMemo(
    () => weakTagClusters(history, questions, links, { minWrong: 2, limit: 8 }),
    [history, questions, links]
  );

  // 連結の工夫（プラン構造を変えるもの＝再構築が必要）
  const [chain, setChain] = useState(false); // #1 関連へ連鎖
  const [summary, setSummary] = useState(true); // #7 まとめ読み
  const [flashcard, setFlashcard] = useState(false); // #8 用語カード
  const [shuffleOn, setShuffleOn] = useState(false);

  // 読み上げの工夫（音声だけ＝再生中でも即反映）
  const [readSubject, setReadSubject] = useState(true); // #2 科目も読む
  const [readHint, setReadHint] = useState(false); // #5 ヒント
  const [reverse, setReverse] = useState(false); // #6 逆向き
  const [readSide, setReadSide] = useState('both'); // 読み上げる面: both | front | back
  // 表で選択肢（四択）も読む。プレーヤーの「選択肢：読む／読まない」で切り替え、次に開いた時も覚えておく
  const [readChoices, setReadChoicesRaw] = useState(() => settings.audioReadChoices === true);
  const setReadChoices = (v) => {
    const next = typeof v === 'function' ? v(readChoices) : v;
    if (next === readChoices) return;
    setReadChoicesRaw(next);
    updateSettings({ audioReadChoices: next });
  };
  // 解説を声で読むか（既定は読む。読まない時は正解だけ読んで次へ。画面の解説はそのまま出す）
  const readExplanation = settings.audioReadExplanation !== false;
  // 1問だけリピート：止めるか切るまで同じ問題を読み直す（この画面にいる間だけ。保存しない）
  const [repeatOne, setRepeatOne] = useState(false);
  // 耳学ガイド（効果・メリット・デメリット）：押した時だけ開いて読み込む
  const [earGuideOpen, setEarGuideOpen] = useState(false);
  const [planGuideOpen, setPlanGuideOpen] = useState(false);
  useEffect(() => { engine.configure({ repeatOne }); }, [repeatOne]);
  useEffect(() => () => engine.configure({ repeatOne: false, repeatRange: null }), []);
  // 範囲をくり返す（A-Bリピート）：問題番号で「◯問目〜◯問目」を選び、その間だけくり返す（この画面にいる間だけ。保存しない）
  const [rangeOpen, setRangeOpen] = useState(false);
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [repeatRange, setRepeatRange] = useState(null); // {a, b, from, to}：a/b＝問題番号、from/to＝束の中の位置
  useEffect(() => { engine.configure({ repeatRange: repeatRange ? { from: repeatRange.from, to: repeatRange.to } : null }); }, [repeatRange]);
  // 答えの種類で考える間を変える（settings.audioGapByAnswer。既定オン）
  const gapByAnswer = settings.audioGapByAnswer !== false;
  const [firstLetterOnly, setFirstLetterOnly] = useState(false); // #3 頭文字法（選択肢の頭文字だけ読む）
  const [storyPauseOn, setStoryPauseOn] = useState(false); // #4 ストーリー法（場面転換の間を長めに）
  // #7〜#13：科目ごとの決まった読み上げ順（型）を、科目を選んだ時に一度だけ案内する
  // （フリーテキストの解説文を機械的に分解すると誤った切り分けをしかねないため、
  // 問題ごとに読み替えるのではなく型そのものを一言伝えるだけに留める）。
  const [readingTemplateOn, setReadingTemplateOn] = useState(false);
  const templateAnnouncedRef = useRef(null);
  useEffect(() => {
    if (!readingTemplateOn || !filterSubject) return;
    if (templateAnnouncedRef.current === filterSubject) return;
    const hint = readingOrderHintFor(filterSubject);
    if (!hint) return;
    templateAnnouncedRef.current = filterSubject;
    onToast?.(`📐 ${hint}`);
    if (!playing && isSpeechSupported()) {
      cancelSpeech();
      speak(hint, { rate, pitch: settings.speechPitch || 1, voice: selectedVoice() }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readingTemplateOn, filterSubject]);
  const [recallMode, setRecallMode] = useState(false); // 記憶定着（想起→答え→反復）
  // 盲目の受験生からの改善提案#2：画面上の二重符号化（キーワードの反転表示）は声には
  // 乗らない。キーワードの前後に読点を入れて一拍おき、声の調子（リズム）だけで
  // 「ここが大事な語」と伝わるようにする（既定オフ。読み方自体が変わるため選べるように）。
  const [keywordEmphasisOn, setKeywordEmphasisOn] = useState(false);
  // #27：倍速にしていても、まだ解いていない新しい問題の問題文だけは等速以下で読む。
  const [newSlowdownOn, setNewSlowdownOn] = useState(false);
  // #14：正解・誤答に関わらず、答えのあとに理解を確認する一言を加える。
  const [whyOnAnswerOn, setWhyOnAnswerOn] = useState(false);
  // #15：「もし〜なら」の逆シナリオ（正常の作用→障害されたときの所見）を読む。
  const [ifThenOn, setIfThenOn] = useState(false);
  // #26：開始時に復習を1問だけ挟む（新しい範囲ばかりに偏らせないため）。
  const [prependReviewOn, setPrependReviewOn] = useState(false);
  // #30：歩行中（モーションセンサーの簡易判定）は速度を少し落とす。既定オフ。
  // 歩行そのものを正確に検知する技術ではなく、体の動きの大きさのばらつきを見る簡易判定
  // （対応していない機種・ブラウザもある。できないことをできるふりに書かない）。
  const [walkingDetectOn, setWalkingDetectOn] = useState(false);
  const motionBufRef = useRef([]);
  const walkingActiveRef = useRef(false);
  useEffect(() => {
    if (!walkingDetectOn || typeof window === 'undefined' || typeof window.DeviceMotionEvent === 'undefined') return;
    let removed = false;
    const handler = (e) => {
      const a = e.accelerationIncludingGravity || e.acceleration;
      if (!a) return;
      const mag = Math.sqrt((a.x || 0) ** 2 + (a.y || 0) ** 2 + (a.z || 0) ** 2);
      const buf = motionBufRef.current;
      buf.push(mag);
      if (buf.length > 20) buf.shift();
      if (buf.length < 10) return;
      const mean = buf.reduce((s, v) => s + v, 0) / buf.length;
      const variance = buf.reduce((s, v) => s + (v - mean) ** 2, 0) / buf.length;
      const walking = variance > 2;
      if (walking !== walkingActiveRef.current) {
        walkingActiveRef.current = walking;
        // 歩き始めてから速度を変えた時も、いまの速度から計算する（以前は検知を始めた時の速度のまま）
        engine.configure({ rate: effectiveRateOf(rateRef.current) });
      }
    };
    // 許可（iPhone）はスイッチを押した時に求めておく（ここ＝描画のあとで求めると、操作の外なので必ず断られていた）
    if (!removed) window.addEventListener('devicemotion', handler);
    return () => {
      removed = true;
      window.removeEventListener('devicemotion', handler);
      walkingActiveRef.current = false;
      engine.configure({ rate: rateRef.current });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walkingDetectOn]);

  const [loop, setLoop] = useState(false);
  const [sleepMin, setSleepMin] = useState(0);

  // 今日の目標（問題数）。0=未設定。聞き終えた問題の数が目標に達したら1回だけ知らせる（声とトースト）。
  const [goal, setGoal] = useState(0);
  const goalNotifiedRef = useRef(false);

  // 今のセッションで △・✕ と自己採点した問題（弱点分析の材料）
  const [sessionWrong, setSessionWrong] = useState([]);
  // sessionWrongは多くの既存呼び出し元が「問題オブジェクトの配列」である前提に依存しているため
  // 構造は変えず、△/✕の種別だけを別の並行state（id→kind）で持つ（学習10・60・300・900の
  // wrongEntriesと同じ区別を音声側でも見せるため）。
  const [sessionWrongKinds, setSessionWrongKinds] = useState({});
  // B3・B4：答えるまでの反応時間（GAPに入ってから自己採点するまでのミリ秒）。
  // forgetting.jsの忘却モデル（保持率の指数減衰）自体は変えず、セッション内の
  // 気づきとして完了時に声で伝えるだけの、安全で小さな追加にとどめる。
  const [sessionLatencies, setSessionLatencies] = useState([]); // [{ms, kind}]
  const gapEnteredAtRef = useRef(null);
  const prevPhaseForLatencyRef = useRef(null);
  // G11・G12：音声版の本番想定モード（午前/午後の配分で連続出題、自己採点のみ・参考スコア）。
  const mockExamStartAtRef = useRef(null);
  const mockExamSessionRef = useRef(null);
  // #64：同じ問題を連続2回外した時、その場で一度だけ別の角度から解説を読み直す
  // （comparisonsForKeywordで紛らわしい対比が見つかればそれも使う）ための読み込みトリガー。
  const [hadWrongStreak, setHadWrongStreak] = useState(false);
  // まぎらわしい対比・数値まとめ（mindmapData.js）は連結モード2/3や弱点分析（3問以上）でしか
  // 使わないため、そのタイミングで遅延読み込みする（起動時バンドルから約14万字ぶんを外すため）。
  const mindmapData = useMindmapData(mode === 2 || mode === 3 || sessionWrong.length >= 3 || hadWrongStreak || !!(settings.audioSpeech && (settings.audioSpeech.compareAfter || settings.audioSpeech.numberFact)));
  const weaknessSummary = useMemo(
    () => buildWeaknessSummary(sessionWrong, links, mindmapData ? mindmapData.COMPARISONS : []),
    [sessionWrong, links, mindmapData]
  );

  // 読み方の手動補正辞書（TTSの誤読を直す）
  const [pfTerm, setPfTerm] = useState('');
  const [pfReading, setPfReading] = useState('');
  // 読み上げ方の工夫（2026-11-23）。誤読の対策（readFix）と図の説明は既定オン、聞きやすさの工夫は既定オフ。
  // 録音学習の型（2026-11-27）。既定オンは読み方の小さな工夫と記録だけ。流れを大きく変えるもの（2周・再登場など）は既定オフ
  const rec = { themeIntro: true, qBeep: true, oxCorrect: true, number3: true, beepCloze: true, compareIppou: true, box: true, weak: true, ...(settings.audioRec || {}) };
  const updateRec = (patch) => updateSettings({ audioRec: { ...(settings.audioRec || {}), ...patch } });
  const [recBox, setRecBox] = useState(() => rs.loadBox());
  const [recWeak, setRecWeak] = useState(() => rs.loadWeak());
  const [recDay, setRecDay] = useState(() => rs.ensureDay(rs.loadDay(), dateKey()));
  // 今の束が「今日の再生リスト」のどの枠か（customReviewIds と同じ配列の時だけ有効）
  const [trackMeta, setTrackMeta] = useState(null);
  const [answerConf, setAnswerConf] = useState('sure');
  const [, setLaterTick] = useState(0); // あとでまとめて印を付けた時に一覧を描き直す
  const [confStats, setConfStats] = useState({ unsure: 0, unsureHit: 0 });
  // 耳で分かる説明（2026-12-01）：意味・作用・場所・色・痛み方・脈・略語などを添える。既定はオン（問題文でも添える・問題ごとに説明する、の2つだけ既定オフ）
  const GLOSS_DEFAULTS = {
    glossMeaning: true, abbrExpand: true, acuLocation: true, acuDaily: true, acuPress: true, muscleAction: true, planeWords: true,
    hearCaution: true, chunkNames: true, unknownWords: true, causeWords: true, shapeWords: true, colorWords: true, painWords: true,
    pulseWords: true, listCount: true, sideWho: true, glossInQuestion: false, glossEveryItem: false,
  };
  const speechStyle = { readFix: true, figureDesc: true, homophoneMeridian: true, homophoneKanji: true, ...GLOSS_DEFAULTS, ...(settings.audioSpeech || {}) };
  const setSpeechStyle = (patch) => updateSettings({ audioSpeech: { ...(settings.audioSpeech || {}), ...patch } });
  const SPEECH_RECOMMENDED = { readFix: true, figureDesc: true, homophoneMeridian: true, homophoneKanji: true, sentencePause: true, kindLabel: true, bodyWords: true, sunNote: true, meridianFlow: true, ...GLOSS_DEFAULTS };
  // 読みの辞書（本人の手動補正 ＞ 経穴カードの読み ＞ よく誤読される言葉 ＞ 経絡・臓腑の読み）
  // 読み上げを整える部品（音声の画面を開いた時に読み込む。読み込み前は本人の手動補正だけで読む）
  const st = useSpeechText(true);
  const readingDict = useMemo(
    () => (st ? st.buildReadingDict({ cards: keiketsuCards || [], termReadings: TERM_READINGS, common: st.SPEECH_READINGS, userFixes: settings.pronunciationFixes || {} }) : []),
    [st, keiketsuCards, settings.pronunciationFixes]
  );
  // 同じ読みの経穴（少海・小海・照海など17組）。経絡・字の説明・場所を添えて聞き分ける（2026-11-24）
  const homophoneInfo = useMemo(
    () => (st && keiketsuCards ? st.buildHomophoneInfo(keiketsuCards, st.HOMOPHONE_KANJI_HINTS) : null),
    [st, keiketsuCards]
  );
  // 音声ファイルを作っている間だけ true（makeTrackRequest が読み上げの手順を作り直す時）。
  // 同じ読みの言葉の区別（2026-12-10・ユーザー指定）は、音声ファイルの中身に必ず入れる。
  const trackModeRef = useRef(false);
  // 1問の中に同じ読みの言葉が2つ以上ある時だけ、読んだあとに区別の言い方を足す（lib/homophoneNotes.js）
  const withTrackHomophones = (text, q, said) => {
    if (!trackModeRef.current || !q || !text) return text;
    const notes = homophoneNotesFor(q, readingDict, (st && st.HOMOPHONE_KANJI_HINTS) || {});
    if (!notes.size) return text;
    // 区別の言い方を添えた言葉には、場所・意味の説明を重ねない（言葉と区別の言い方が離れて、どれの説明か分からなくなる）
    notes.forEach((_, w) => glossSeenRef.current.add(w));
    return appendHomophoneNotes(text, notes, said, readingDict);
  };
  // 添える言葉の一覧（意味・作用・場所など）。種類ごとに設定で切れる
  const glossOpts = ['glossMeaning', 'acuLocation', 'acuDaily', 'acuPress', 'muscleAction', 'planeWords', 'unknownWords', 'shapeWords', 'colorWords', 'painWords', 'pulseWords']
    .map((k) => (speechStyle[k] ? '1' : '0')).join('');
  const glossMap = useMemo(() => {
    if (!st || !st.gloss) return null;
    const opts = {};
    ['glossMeaning', 'acuLocation', 'acuDaily', 'acuPress', 'muscleAction', 'planeWords', 'unknownWords', 'shapeWords', 'colorWords', 'painWords', 'pulseWords']
      .forEach((k, i) => { opts[k] = glossOpts[i] === '1'; });
    return st.gloss.buildMeaningMap({ data: st.glossData, toyoRows: st.toyoRows, glossaryTerms: st.glossaryTerms, cards: keiketsuCards || [], saved: unknownWords, opts });
  }, [st, keiketsuCards, unknownWords, glossOpts]); // eslint-disable-line react-hooks/exhaustive-deps
  // 残した言葉の意味を、アプリの一覧から探す（見つからなければ空＝本人が書き込める）
  const lookupWordMeaning = (term) => (st && st.gloss ? st.gloss.lookupMeaning(term, { data: st.glossData, toyoRows: st.toyoRows, glossaryTerms: st.glossaryTerms, cards: keiketsuCards || [] }) : '');
  // 同じ束で2回目以降は意味を言わない（束を組み直すたびに空にする）
  const glossSeenRef = useRef(new Set());

  // 盲目の受験生からの改善提案#2：キーワードの前後に読点を入れて一拍おくだけの
  // 純粋な文字列変換（audioEngine.js側の読み上げループやpronunciationの仕組みは変えない。
  // どちらも最終的には1本の文字列を読むだけなので、安全に重ねられる）。
  const emphasizeForSpeech = (text, tags) => {
    if (!keywordEmphasisOn || !text || !Array.isArray(tags) || !tags.length) return text;
    const uniq = Array.from(new Set(tags.filter((tg) => tg && tg.length >= 2))).sort((a, b) => b.length - a.length);
    if (!uniq.length) return text;
    // 複数のタグを順番にsplit/joinすると、短いタグが長いタグの一部（例「橈骨神経」の中の
    // 「神経」）に重ねて当たり、前に入れたはずの読点が食われて壊れることがある（実際に発生を
    // 確認した）。1本の正規表現にまとめて1回だけ置換すれば、同じ位置の重複当たりを防げる
    // （長いタグを先に試すよう並べ替え済みなので、同じ開始位置では長い方が優先される）。
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(uniq.map(esc).join('|'), 'g');
    return text.replace(re, (m) => `、${m}、`)
      .replace(/、{2,}/g, '、')
      .replace(/^、/, '')
      .replace(/([。、])、/g, '$1')
      .replace(/、([。、])/g, '$1');
  };
  // ---- 読み上げ文の部品 ----
  const questionText = (q) => {
    if (!q) return '';
    if (q.question) return emphasizeForSpeech(q.question, effectiveTags(q, links));
    if (q.image) return '図を見て答える問題です。画面をご確認ください。';
    return '';
  };
  // 図表が必要そうな文面なのに画像・図が登録されていない設問（QuestionCard.jsxの警告と同じ基準）。
  // 音声だけでは判断できないので、読み上げにも注意を足し、自己採点を誤らせない。
  const needsFigureWarning = (q) => !!q && !q.image && !q.figure && /[図写真]/.test(q.question || '');
  // 既存の誤答理由の型（QuestionCard.jsxのmissType出し分けと同じ考え方）。
  // 知識不足型は解説の前に一言足し、ケアレス型は問題文の前に注意を足す（音声なので文で表す）。
  const explanationLabel = (q) => (latestMissType(missTypes[q.id])?.type === 'chishiki' ? '知識を補強する解説です。' : '');
  const carelessCaution = (q) => (latestMissType(missTypes[q.id])?.type === 'careless' ? '注意。ケアレスミスの多い問題です。選択肢を最後まで読み、引っかけに気をつけましょう。' : '');
  // ○×で答えが✕の時は「誤りの文です。正しくは〜」と、正しい内容まで言う（解説を正しい内容として読む）
  const oxWrongLead = (q) => {
    if (!rec.oxCorrect || q.type !== 'ox' || q.answer !== 1) return '';
    const ex = q.explanation && readExplanation ? emphasizeForSpeech(q.explanation, effectiveTags(q, links)) : '';
    if (!readExplanation) return '誤りの文です。';
    return ex ? `誤りの文です。正しくは、${explanationLabel(q)}${ex}` : '誤りの文です。正しい内容は画面の解説で確かめましょう。';
  };
  const answerText = (q) => {
    // 選択肢を持たない問題でも落ちない・「undefined」と読まないように
    const correct = Array.isArray(q.choices) ? q.choices[q.answer] : null;
    const label = q.type === 'ox' ? '正解は、' : `正解は、${q.answer + 1}番、`;
    let t = correct != null && correct !== '' ? `${label}${correct}。` : '';
    if (oxWrongLead(q)) return `${t}${oxWrongLead(q)}`;
    if (q.explanation && readExplanation) t += ` 解説。${explanationLabel(q)}${emphasizeForSpeech(q.explanation, [...effectiveTags(q, links), correct || ''])}`;
    return t;
  };
  const answerTextFor = (q, choices, answerIdx) => {
    const correct = choices[answerIdx];
    const label = q.type === 'ox' ? '正解は、' : `正解は、${answerIdx + 1}番、`;
    let t = `${label}${correct}。`;
    if (oxWrongLead(q)) return `${t}${oxWrongLead(q)}`;
    if (q.explanation && readExplanation) t += ` 解説。${explanationLabel(q)}${emphasizeForSpeech(q.explanation, [...effectiveTags(q, links), correct || ''])}`;
    return t;
  };
  const shortStem = (q) => {
    const t = questionText(q).replace(/\s+/g, ' ').trim();
    return t.length > 26 ? t.slice(0, 26) + '…' : t;
  };
  // 選択肢の読み方（頭文字法／短く＝かっこの中の補足を外す）
  const choiceSpoken = (c) => (firstLetterOnly ? (c[0] || c) : (st && speechStyle.shortChoices ? st.shortenChoice(c) : c));
  const shortAnswer = (q) => (q.choices ? q.choices[q.answer] || '' : '');
  const flashcardText = (kw, qs) => {
    const notes = qs.map((q) => (links[q.id]?.note || '').trim()).filter(Boolean);
    if (notes.length) return notes.join('。 ');
    const facts = qs.slice(0, 3).map(shortAnswer).filter(Boolean);
    return facts.length ? `要点。${facts.join('。 ')}。` : 'この用語のメモはまだありません。';
  };
  const summaryText = (kw, qs) => {
    const parts = qs.slice(0, 8).map((q) => `${shortStem(q)}は、${shortAnswer(q)}`).filter(Boolean);
    return `キーワード、${kw}のまとめ。${parts.join('。 ')}。`;
  };

  // ---- 再生プラン ----
  const planBase = useMemo(() => {
    const buildKw = (kwOrder) => {
      const items = [];
      kwOrder.forEach((kw) => {
        let qs = clusters.get(kw) || [];
        if (qs.length === 0) return;
        if (shuffleOn) qs = shuffle(qs);
        if (flashcard) {
          items.push({ kind: 'flashcard', keyword: kw, text: flashcardText(kw, qs) });
          return;
        }
        qs.forEach((q, i) => {
          items.push({
            kind: 'question',
            q,
            keyword: kw,
            intro:
              i === 0 ? `キーワード、${kw}。関連する問題を${qs.length}問、続けて確認します。` : '',
            note: (links[q.id]?.note || '').trim(),
          });
        });
        if (summary) items.push({ kind: 'summary', keyword: kw, text: summaryText(kw, qs) });
      });
      return items;
    };

    // 件数しぼり込み（学習の10・60・300・900と同じ考え方）。足りなければ繰り返さずそこで
    // 終わる（周回して埋めない、「すべて復習」モードと同じ方針）。「もう一度（同じ件数で
    // 別の問題を）」はreviewOffsetで対象プールの次の束へローテーションする。
    // 連結学習モード（1〜10）からも使うため、mode>0の分岐より前に定義する。
    const applyTarget = (list) => {
      if (!reviewTarget) return list;
      const n = list.length;
      if (n === 0) return list;
      const off = reviewOffset % n;
      const rotated = off === 0 ? list : [...list.slice(off), ...list.slice(0, off)];
      return rotated.slice(0, reviewTarget);
    };

    // ===== 連結モード（検索の下の1〜10）=====
    if (mode > 0) {
      const pool = filterActive ? filteredPool : questions;
      const poolIds = new Set(pool.map((q) => q.id));
      // pool 内のキーワード → 問題 クラスタ
      const cl = new Map();
      pool.forEach((q) =>
        effectiveTags(q, links).forEach((kw) => {
          if (!cl.has(kw)) cl.set(kw, []);
          cl.get(kw).push(q);
        })
      );
      const poolKw = [...cl.keys()];
      const byCount = poolKw.slice().sort((a, b) => cl.get(b).length - cl.get(a).length);
      const seqQ = (qs) => {
        let b = qs;
        if (shuffleOn) b = shuffle(b);
        return b;
      };
      const readCluster = (order, summaryOnly) => {
        const items = [];
        order.forEach((kw) => {
          let qs = cl.get(kw) || [];
          if (!qs.length) return;
          if (shuffleOn) qs = shuffle(qs);
          if (summaryOnly) {
            items.push({ kind: 'summary', keyword: kw, text: summaryText(kw, qs) });
            return;
          }
          qs.forEach((q, i) =>
            items.push({
              kind: 'question',
              q,
              keyword: kw,
              intro: i === 0 ? `キーワード、${kw}。関連する問題を${qs.length}問、続けて確認します。` : '',
              note: (links[q.id]?.note || '').trim(),
            })
          );
          if (summary) items.push({ kind: 'summary', keyword: kw, text: summaryText(kw, qs) });
        });
        return items;
      };
      const weakSort = (qs) => {
        const rank = new Map(weakRanked.map((w, i) => [w.keyword, i]));
        return qs
          .map((q) => {
            const ks = effectiveTags(q, links);
            const best = ks.length ? Math.min(...ks.map((k) => (rank.has(k) ? rank.get(k) : 9999))) : 9999;
            return { q, best };
          })
          .sort((a, b) => a.best - b.best)
          .map((x) => x.q);
      };
      const poolTerms = new Set(poolKw);
      const relevant = (arr) => {
        if (!filterActive) return arr;
        const f = arr.filter((x) => (x.terms || []).some((t) => poolTerms.has(t)));
        return f.length ? f : arr;
      };
      const fallback = () => seqQ(pool).map((q) => ({ kind: 'question', q }));

      // 件数しぼり込み（10・60・300・900）は連結モードでも同じ考え方で効かせる
      // （以前はmode>0の分岐がapplyTargetより前でreturnしていたため、連結学習では
      // 件数の指定が一切効いていなかった）。
      if (mode === 1) return applyTarget(poolKw.length ? readCluster(chainOrder(byCount[0], relatedMap, poolKw)) : fallback());
      if (mode === 2) return applyTarget(mindmapData ? relevant(mindmapData.COMPARISONS).map((c) => ({ kind: 'compare', comp: c })) : []);
      if (mode === 3) return applyTarget(mindmapData ? relevant(mindmapData.NUMBER_FACTS).map((n) => ({ kind: 'number', num: n })) : []);
      if (mode === 4) return applyTarget(seqQ(pool).map((q) => ({ kind: 'cloze', q })));
      if (mode === 5) return applyTarget(weakSort(pool).map((q) => ({ kind: 'question', q })));
      if (mode === 6) return applyTarget(seqQ(pool).map((q) => ({ kind: 'choices', q })));
      if (mode === 7) {
        const CATS = ['現代の医療と社会', '社会保障制度', '医療倫理', '医療と社会', '医療従事者', '医療・福祉施設', '医療経済', '医療保険のしくみ', '公費負担医療', '介護サービス行政', '医療倫理教育', '施術者としての倫理'];
        const order = CATS.filter((c) => cl.has(c));
        if (order.length) return applyTarget(readCluster(order));
        // 上の一覧は医療概論のカテゴリだけなので、ほかの13科目では章ごとにならず、ただ順に読むだけだった。
        // 出題基準のジャンル（q.genre）ごとにまとめて読む（ジャンルを持たない問題は最後にまとめる）。
        const byGenre = new Map();
        pool.forEach((q) => {
          const g = q.genre || '';
          if (!byGenre.has(g)) byGenre.set(g, []);
          byGenre.get(g).push(q);
        });
        if (byGenre.size <= 1 && byGenre.has('')) return applyTarget(fallback());
        const genres = [...byGenre.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ja'));
        if (byGenre.has('')) genres.push('');
        const items = [];
        genres.forEach((g) => {
          const qs = seqQ(byGenre.get(g));
          qs.forEach((q, i) => items.push({
            kind: 'question', q,
            intro: i === 0 ? `章、${g || 'そのほか'}。${qs.length}問、続けて確認します。` : '',
            note: (links[q.id]?.note || '').trim(),
          }));
        });
        return applyTarget(items);
      }
      if (mode === 8) return applyTarget(poolKw.length ? readCluster(byCount, true) : fallback());
      if (mode === 9) return applyTarget(weakSort(pool).map((q) => ({ kind: 'question', q })));
      if (mode === 10) {
        const dueFirst = reviewPool.filter((q) => poolIds.has(q.id)).map((q) => ({ kind: 'question', q }));
        const seed = dailyKw && cl.has(dailyKw) ? dailyKw : byCount[0];
        const chainItems = seed ? readCluster(chainOrder(seed, relatedMap, poolKw)) : [];
        const seen = new Set();
        return applyTarget([...dueFirst, ...chainItems].filter((it) => {
          if (it.kind !== 'question') return true;
          if (seen.has(it.q.id)) return false;
          seen.add(it.q.id);
          return true;
        }));
      }
      return applyTarget(fallback());
    }
    // 10問ごとに「ここまで◯問、残り◯問」を読み上げる進捗アナウンス項目を差し込む。
    const withProgressAnnounce = (qs) => {
      if (!progressAnnounceOn || qs.length < 10) return qs.map((q) => ({ kind: 'question', q }));
      const items = [];
      qs.forEach((q, i) => {
        items.push({ kind: 'question', q });
        const done = i + 1;
        if (done % 10 === 0 && done < qs.length) items.push({ kind: 'progress', done, remain: qs.length - done });
      });
      return items;
    };

    // #6：紛らわしい名前のペア専用チェックリスト（既存の比較読み上げと同じkind:'compare'構造）。
    if (source === 'confusingPairs') {
      return CONFUSING_PAIRS.map((c) => ({ kind: 'compare', comp: c }));
    }
    // 同じ読みの経穴ドリル（2026-11-24）：組ごとに「いくつある？」→1つずつ「どの字？」
    if (source === 'homophone') {
      return st && homophoneInfo ? st.homophoneDrillItems(homophoneInfo) : [];
    }
    // #1・#2：体の場所法（八会穴等、体の上から下の順で経穴を読む）。
    if (source === 'bodyLocation') {
      const set = BODY_LOCATION_SETS.find((s) => s.id === bodyLocationSetId) || BODY_LOCATION_SETS[0];
      if (!set || !keiketsuCards) return [];
      return set.items.map(({ cardId, bodyPart }) => {
        const card = keiketsuCards.find((k) => k.id === cardId);
        if (!card) return null;
        // I15・I16・M24：keiketsuRecallOnの時だけ「経穴名と経絡は？」の双方向想起を挟む
        // （部位→経穴名・経絡の両方を声に出してから、両方まとめて正解を聞く）。
        if (keiketsuRecallOn) {
          return {
            kind: 'flashcard',
            keyword: card.name,
            recallPrompt: `ここは${bodyPart}です。経穴名と、経絡は？`,
            waitGapSec: 3,
            text: `${card.name}。経絡は、${card.meridian || '（未設定）'}。${card.location || ''}${card.type ? `${card.type}。` : ''}`,
          };
        }
        return {
          kind: 'flashcard',
          keyword: card.name,
          text: `ここは${bodyPart}です。触って確認してください。${card.location || ''}${card.type ? `${card.type}。` : ''}`,
        };
      }).filter(Boolean);
    }
    // #28：宿題リプレイ（「あとで調べる」に登録してから12時間以上経ったものを優先して読み直す）。
    if (source === 'homework') {
      // 以前は問題そのものを並べて返していたため、読み上げの組み立てで item.q が無く画面ごと落ちていた
      const ids = new Set(homeworkIds);
      return withProgressAnnounce(applyTarget(questions.filter((q) => ids.has(q.id))));
    }
    if (source === 'filter') {
      let base = filteredPool;
      // A1：新規:復習の割合（学習10・60・300・900と同じ考え方）。既定null＝未指定なら
      // 従来どおりそのままの検索結果。指定した時だけ比率で混ぜ直す（周回なし・足りない分は
      // そこで終わる＝buildMixedNoRepeatOrderと同じ方針）。
      if (audioNewPct != null && base.length > 0) base = orderedByCustomIds(buildMixedNoRepeatOrder(base, base.length, audioNewPct / 100, srs, caseLinkMap));
      if (shuffleOn) base = shuffle(base);
      if (leechFirst) base = [...base].sort((a, b) => (isLeechState(srs[b.id]) ? 1 : 0) - (isLeechState(srs[a.id]) ? 1 : 0));
      base = adjustCasePairs(base);
      // 件数しぼり込みは「まだ解いていない問題だけ」限定ではなく、検索結果の読み上げ全般に効かせる
      // （reviewTarget/applyTargetは0件時に無反応なので、未指定のままなら従来どおり全件のまま）。
      base = applyTarget(base);
      // #26：新しい問題ばかりに偏らないよう、開始時に復習を1問だけ挟む（既定オフ。
      // 既に復習対象なら重複させない。newOnly時は既存の「まだ解いていない問題だけ」の
      // 専用カードがあるため、そちら以外の普通の検索結果読み上げにも効くようにする）。
      if (prependReviewOn && reviewPool.length > 0 && base.length > 0) {
        const reviewQ = reviewPool.find((q) => !base.some((b) => b.id === q.id));
        if (reviewQ) base = [reviewQ, ...base];
      }
      return withProgressAnnounce(base);
    }
    if (source === 'keyword') {
      if (!hasKeywords) return [];
      let order;
      if (selectedKeyword === ALL_KW || !selectedKeyword) order = kwNames;
      else if (chain) order = chainOrder(selectedKeyword, relatedMap, kwNames);
      else order = [selectedKeyword];
      return buildKw(order);
    }
    if (source === 'daily') {
      if (!hasKeywords || !dailyKw) return [];
      return buildKw(chain ? chainOrder(dailyKw, relatedMap, kwNames) : [dailyKw]);
    }
    if (source === 'weak') {
      if (!hasKeywords) return [];
      return buildKw(weakNames);
    }
    let base;
    if (source === 'review') {
      if (customReviewIds && customReviewIds === frozenReviewIds) {
        return withProgressAnnounce(orderedByCustomIds(customReviewIds));
      }
      base = customReviewIds ? orderedByCustomIds(customReviewIds) : reviewPool;
      // 「誤った問題」モード中でも科目・ジャンル・回でさらに絞り込める
      // （要望：科目選択＋誤った問題の組み合わせ、#24・#25でジャンル・回にも拡張）。
      if (filterSubject) base = base.filter((q) => q.subject === filterSubject);
      if (filterGenre) base = base.filter((q) => q.genre === filterGenre);
      if (filterRound) base = base.filter((q) => isSameRound(q.round, filterRound));
      // 「念のため確認だけ／除外」「先送り中だけ／除外」は、誤答・△✕の一覧（reviewPool）をしぼる設定。
      // 問題を名指しで渡した束（赤い長丸・本番想定・就寝前まとめ・○の見直し・復習画面の「この1問だけ聞く」）
      // にまで効かせると、前に入れたままの設定のせいで問題が消え、0問になることがあった。
      if (!customReviewIds) base = applyNagameAndSnooze(base);
    } else if (source === 'tagged') base = taggedQuestions;
    else base = questions;
    // A1：新規:復習の割合（全件読み上げの時だけ。誤った問題モード・タグ読み上げは対象外）
    if (source !== 'review' && source !== 'tagged' && audioNewPct != null && base.length > 0) {
      base = orderedByCustomIds(buildMixedNoRepeatOrder(base, base.length, audioNewPct / 100, srs, caseLinkMap));
    }
    if (shuffleOn) base = shuffle(base);
    if (leechFirst) base = [...base].sort((a, b) => (isLeechState(srs[b.id]) ? 1 : 0) - (isLeechState(srs[a.id]) ? 1 : 0));
    base = adjustCasePairs(base);
    // 件数しぼり込みは「誤った問題」限定ではなく、タグ読み上げ・全件読み上げにも効かせる
    // （reviewTarget未指定なら従来どおり全件のまま。音声学習×連結学習の要望対応）。
    base = applyTarget(base);
    return withProgressAnnounce(base);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, source, selectedKeyword, chain, summary, flashcard, shuffleOn, clusters, kwNames, relatedMap, weakNames, weakRanked, dailyKw, questions, links, reviewPool, taggedQuestions, hasKeywords, filteredPool, filterActive, customReviewIds, leechFirst, srs, mindmapData, filterSubject, filterGenre, filterRound, reviewTarget, reviewOffset, newOnly, progressAnnounceOn, caseLinkMap, nagameOnly, excludeNagame, snoozedOnly, excludeSnoozed, reviewIdSet, snoozeLogState, audioNewPct, bodyLocationSetId, homeworkIds, prependReviewOn, keiketsuCards, keiketsuRecallOn, frozenReviewIds, homophoneInfo, st]);

  // 録音学習の型：束の頭でテーマと問題数を言う・同じ論点を穴埋めでもう一度・耳用の四択（2割まで）・
  // 箱の段ごとの速さと間・1回の中で2周。並べ方を決める条件なので、ここを通したものを「束」とする。
  const trackActive = trackMeta && customReviewIds && trackMeta.ids === customReviewIds ? trackMeta : null;
  // 同じ過去問から作った別の形式の問題（id の末尾の英字だけ違うもの）。種類（○×／四択）が違うものを優先
  const siblingOf = useMemo(() => {
    const byBase = new Map();
    questions.forEach((q) => { const b = rs.baseIdOf(q.id); if (!byBase.has(b)) byBase.set(b, []); byBase.get(b).push(q); });
    return (q) => {
      const list = (byBase.get(rs.baseIdOf(q.id)) || []).filter((x) => x.id !== q.id);
      return list.find((x) => x.type !== q.type) || list[0] || null;
    };
  }, [questions]);
  const canCloze = (q) => q.type !== 'ox' && Array.isArray(q.choices) && !!q.choices[q.answer] && (q.explanation || '').includes(q.choices[q.answer]);
  const themeTitle = trackActive?.title
    || [filterSubject, filterGenre ? filterGenre.split('｜').pop() : '', filterKeyword].filter(Boolean).join('・')
    || ({ maruReview: '○の見直し', maruFast: '○の高速回転', mockExam: '本番想定', bedtime: '就寝前まとめ', mockDay: '模試の日の誤答・△✕', [SEIRI_BOOK_SESSION_KIND]: SEIRI_BOOK_TITLE })[audioSessionKindRef.current]
    || (quickMinuteActiveRef.current && newOnly && source === 'filter' ? `${quickMinuteActiveRef.current}分だけ・まだ解いていない問題` : '')
    || (newOnly ? 'まだ解いていない問題' : '')
    || (source === 'review' ? '誤答・△✕' : source === 'all' ? '全科目' : source === 'homework' ? 'あとで調べる' : '音声学習');
  // 読み上げる時は記号を言葉にする（「△✕」が「△ばつ」と読まれていた）
  const themeSpoken = themeTitle.replace(/誤答・△✕/g, '間違えた問題').replace(/[◯○]✕/g, 'まるばつ');
  // 1問の読み方：1回で次へ（1）／2回続けて次へ（2）／20問ずつ2回（'block20'、音声学習計画α）
  const blockRepeatOn = settings.audioReadTimes === 'block20';
  const BLOCK_SIZE = 20;
  const plan = useMemo(() => {
    let items = planBase;
    if (!items.length) return items;
    const qn = rs.questionCount(items);
    if (rec.mixFormats) items = rs.mixFormats(items, canCloze, siblingOf);
    if (rec.reappearAll) items = rs.reappearAll(items, 3);
    if (rec.earChoices) items = rs.flagEarChoices(items, isFourChoice);
    if (trackActive?.kind === 'box') items = items.map((it) => (it.q ? { ...it, boxStage: rs.boxStageOf(recBox, it.q.id) } : it));
    // 音声学習計画α：20問ずつ2回（2周とは一緒にしない。どちらも同じ問題をもう一度読むため）
    if (blockRepeatOn) items = rs.blockRepeat(items, BLOCK_SIZE);
    else if (rec.twoPass) items = rs.twoPass(items);
    if (rec.themeIntro && qn > 0) items = [{ kind: 'intro', text: `${themeSpoken}。${qn}問です。答えが聞こえる前に、頭の中で答えてみましょう。` }, ...items];
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planBase, rec.mixFormats, rec.reappearAll, rec.earChoices, rec.twoPass, rec.themeIntro, trackActive, themeTitle, siblingOf, blockRepeatOn]);

  const [rate, setRate] = useState(() => clampSpeechRate(settings.speechRate));
  // 速さを変える入口は1つ（範囲 0.5〜4倍に収め、保存もここで）
  // ブラウザの声が2倍より速く読めずに2倍へ落とした時、その場で知らせる（描き直しを待たない）
  const [rateCapped, setRateCapped] = useState(() => !!browserSpeechRateCapped());
  useEffect(() => {
    const on = () => { setRateCapped(true); onToast?.('この声は2倍より速く読めないため、2倍で読んでいます'); };
    window.addEventListener('shinkyu-speech-rate-capped', on);
    return () => window.removeEventListener('shinkyu-speech-rate-capped', on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const changeRate = (r) => { const v = clampSpeechRate(r); setRate(v); updateSettings({ speechRate: v }); };
  const rateRef = useRef(rate);
  rateRef.current = rate;
  // 歩いている間は少しゆっくり読む（歩行検知）。速度を設定し直す所はすべてこれを通す
  // （以前は速度の変更・▶のたびに歩行中の減速が消えていた）。
  const effectiveRateOf = (r) => (walkingActiveRef.current ? clampSpeechRate(Math.min(r, Math.max(0.7, r * 0.85))) : r);
  const [gap, setGap] = useState(settings.gapSeconds);
  // 解答・解説を読み終えてから次の問題へ進むまでの間（秒）。「規定の時間がたったら次へ」の間隔。
  const [nextGap, setNextGap] = useState(settings.nextGapSeconds ?? 1);
  // 👂 耳の疲労対策（#29）：30分再生で自動的に少し下げる音量（既定100%＝1）。
  const [ttsVolume, setTtsVolume] = useState(1);
  const [voices, setVoices] = useState([]);
  const [tagOpen, setTagOpen] = useState(false);
  const [tagInput, setTagInput] = useState('');

  // 画面を切り替えても途切れないよう、再生はモジュール外のエンジンが担当。
  // ここではエンジンの状態を購読して表示・操作するだけ。
  const snap = useAudioEngine();
  const playing = snap.playing;

  const answerVoiceObj = () => (rec.answerVoiceURI ? voices.find((v) => v.voiceURI === rec.answerVoiceURI) || null : null);
  const selectedVoice = () => {
    if (!settings.voiceURI) return voices[0] || null;
    return voices.find((v) => v.voiceURI === settings.voiceURI) || voices[0] || null;
  };
  // 所要時間の目安などは、実際に読んでいる速さで数える（この声を2倍に抑えている時は2倍）。
  // 声を変えたら抑えは外れる（別の声なら2倍を超えて読めることがある）
  const spokenRate = rateCapped && speechRateCapFor(selectedVoice()) ? Math.min(rate, 2) : rate;
  // 目安の計算も、間を速さに合わせて短くしている時はその分を反映する（audioEngine.js の scaledMs と同じ考え方）
  const gapDiv = settings.audioGapFollowRate && spokenRate > 1 ? Math.min(spokenRate, 4) : 1;
  const estGap = Math.max(Math.min(gap, 0.3), gap / gapDiv);
  const estNextGap = Math.max(Math.min(nextGap, 0.3), nextGap / gapDiv);

  // 声のプリセット（女性3・男性3）を選ぶ。端末の日本語音声＋ピッチ/速度で差をつける。
  const pickVoicePreset = (preset) => {
    const uri = resolveVoiceURI(preset, voices);
    // settings 変更で voice/pitch/rate の各エフェクトが engine を再設定する
    updateSettings({ voicePreset: preset.id, voiceURI: uri, speechPitch: preset.pitch, speechRate: preset.rate });
    setRate(preset.rate);
    // 試聴（今すぐこの声で聞く）
    const voice = uri ? voices.find((v) => v.voiceURI === uri) || null : voices[0] || null;
    cancelSpeech();
    speak('こんにちは。鍼灸国家試験の勉強を、いっしょに始めましょう。', { rate: preset.rate, pitch: preset.pitch, voice }).catch(() => {});
  };

  // 読み方の手動補正辞書（TTSの誤読を直す）。読み上げ直前にだけ置き換える＝表示テキストはそのまま。
  // ctx：{ phase, guard, seen }。phase が無い呼び出し（試し聞きなど）は、正解・解説の段として扱う。
  const applyPronunciation = (text, ctx = {}) => {
    // 問題文の終わりの「。」に読み上げ側の「。」が重なって「どれか。。」になっていたので1つにまとめる
    let t = String(text || '').replace(/([。？！?!])。+/g, '$1');
    if (!st) {
      // 部品の読み込み前：今までどおり本人の手動補正だけをかける
      const fixes = settings.pronunciationFixes || {};
      for (const term of Object.keys(fixes)) if (term) t = t.split(term).join(fixes[term]);
      return t;
    }
    // 耳で分かる説明（2026-12-01）。意味を言うと答えになるものは、正解・解説の段でだけ添える
    const G = st.gloss;
    if (G) {
      const answerish = !ctx.phase || ctx.phase === PHASES.ANSWER || ctx.phase === PHASES.NOTE;
      const D = st.glossData || {};
      if (speechStyle.causeWords && answerish) t = G.causeWords(t);
      if (speechStyle.sideWho) t = G.sideWho(t, D.SIDE_WHO);
      if (speechStyle.abbrExpand) t = G.expandAbbreviations(t, D.ABBREVIATIONS, answerish ? '' : ctx.guard || '');
      if (glossMap && (answerish || speechStyle.glossInQuestion)) t = G.addMeanings(t, glossMap, { seen: ctx.seen || new Set(), cap: 2 });
      if (speechStyle.listCount) t = G.countLists(t);
    }
    // 音声ファイルでは、同じ読みの区別は「1問の中に2つ以上ある時だけ」（withTrackHomophones）に決めたので、
    // それ以外の聞き分けの添え（経穴の字・同じ読みの用語の意味・聞き間違えやすい言葉）は足さない（2026-12-10・ユーザー指定）
    const trackMode = trackModeRef.current;
    if (homophoneInfo && !trackMode) {
      t = st.annotateHomophones(t, homophoneInfo, {
        meridian: !!speechStyle.homophoneMeridian, kanji: !!speechStyle.homophoneKanji, location: !!speechStyle.homophoneLocation,
      });
    }
    // 経穴以外の同じ読みの用語（正気・精気・清気など）にも、聞き分けの意味を添える
    if (!trackMode && rec.glossHomophone !== false && st.annotateGlossHomophones) t = st.annotateGlossHomophones(t, st.TOYO_HOMOPHONE_NOTES);
    if (G && speechStyle.hearCaution && !trackMode) t = G.hearCautions(t, (st.glossData || {}).HEAR_CAUTIONS);
    if (speechStyle.bodyWords) t = st.addBodyWords(t);
    if (G && speechStyle.chunkNames) t = G.chunkLongNames(t);
    // 誤読の対策がオフの時は、今までどおり本人の手動補正だけをかける
    t = speechStyle.readFix ? st.toSpeechText(t, readingDict) : st.applyReadingDict(t, st.buildReadingDict({ userFixes: settings.pronunciationFixes || {} }));
    if (speechStyle.directionPause) t = st.pauseBeforeDirections(t);
    return t;
  };

  // 1項目を「読み上げステップ（phase／読む文／間）」の配列へ変換。
  // 画面OFF・バックグラウンドではOSの仕様で停止する点は従来どおり。
  // 前の項目と同じ科目なら科目名は読まない（科目で絞って聞くと毎問「解剖学。」が入り、
  // 1問ごとに数秒ずつ余計にかかっていた）。科目が変わった所と、束の最初の1問だけ読む。
  // 束の頭（テーマ案内・2周目の案内）の直後は、案内がその科目名を言っていれば重ねて読まない
  const subjectChanged = (q, prev) => {
    if (prev && (prev.kind === 'intro' || prev.kind === 'passNote')) return !(q.subject && themeTitle.includes(q.subject));
    return !(prev && prev.q && prev.q.subject && prev.q.subject === q.subject);
  };
  const buildStepsRaw = (item, prev = null) => {
    const K = PHASES.KEYWORD, Q = PHASES.QUESTION, G = PHASES.GAP, A = PHASES.ANSWER, N = PHASES.NOTE;
    const steps = [];
    if (item.kind === 'progress') {
      // ユーザー指定：10問ごとに「残り◯◯問」とだけ声で知らせる（シンプルに）。
      steps.push({ phase: N, say: `残り${item.remain}問です。` });
      steps.push({ wait: 300 });
      return steps;
    }
    if (item.kind === 'intro') {
      // 録音学習の型：束の頭でテーマと問題数を言う
      steps.push({ phase: N, say: item.text });
      steps.push({ wait: 400 });
      return steps;
    }
    if (item.kind === 'blockNote') {
      // かたまりの変わり目は約6秒＋合図の音（音声学習計画α。最初のかたまりの1回目だけは間を置かない）
      if (!(item.from === 1 && item.round === 1)) steps.push({ wait: 4500 });
      steps.push({ phase: N, tone: 1046 });
      steps.push({ phase: N, say: `${item.from}問目から${item.to}問目、${item.round}回目。${item.round === 2 ? '答えを聞く前に、声に出して答えてみましょう。' : ''}` });
      steps.push({ wait: 400 });
      return steps;
    }
    if (item.kind === 'passNote') {
      steps.push({ phase: N, say: '2周目です。少し速く、考える間を短くします。' });
      steps.push({ wait: 500 });
      return steps;
    }
    if (item.kind === 'flashcard') {
      // I15・I16・M24：体の場所法に想起ステップを重ねる時は、item.recallPrompt／
      // item.waitGapSecで既定の「用語。◯◯。」と間を上書きできる。
      steps.push({ phase: K, say: item.recallPrompt || `用語。${item.keyword}。` });
      steps.push({ phase: G, waitGap: item.waitGapSec != null ? item.waitGapSec : true });
      steps.push({ phase: A, say: item.text });
      if (st && speechStyle.sunNote && st.hasSun(item.text)) steps.push({ phase: N, say: st.SUN_NOTE });
      steps.push({ waitNextGap: true });
      return steps;
    }
    if (item.kind === 'summary') {
      steps.push({ phase: N, say: item.text });
      steps.push({ waitNextGap: true });
      return steps;
    }
    if (item.kind === 'compare') {
      // #5：対比録音の定番テンプレート「くらべます。〜」「ちがいは、〜」を接続語として必ず入れる
      // （ユーザー提供の音声学習ガイドの対比ペア法そのもの。中身は既存のCOMPARISONSデータのまま）。
      const c = item.comp;
      steps.push({ phase: K, say: `くらべます。${c.title}。` });
      // J19：想起練習がオンの時だけ、答えを聞く前に一拍「思い出してみよう」を挟む。
      if (recallMode) steps.push({ phase: G, say: '……どちらがどちらか、思い出してみよう。' });
      steps.push({ phase: G, waitGap: 'cap2' });
      steps.push({ phase: A, say: `${(c.members || []).join(rec.compareIppou ? '。一方、' : '。 ')}。` });
      steps.push({ phase: A, say: c.note ? `ちがいは、${c.note}` : 'ちがいは、それぞれの説明のとおりです。' });
      steps.push({ waitNextGap: true });
      return steps;
    }
    if (item.kind === 'number') {
      const n = item.num;
      steps.push({ phase: K, say: `数字。${n.topic}。` });
      // J18：想起練習がオンの時だけ、数値を聞く前に一拍「数字は？」を挟む。
      if (recallMode) steps.push({ phase: G, say: '……数字は？思い出してみよう。' });
      steps.push({ phase: G, waitGap: 'cap2' });
      if (rec.number3) {
        // 数値は3回：数字→繰り返し→説明のあとにもう一度
        // 数値は3回：数字→読み方→（説明）→もう一度
        const yomiN = rs.numbersReading(n.value, numberToKana);
        steps.push({ phase: A, say: `${n.value}。` });
        steps.push({ wait: 300 });
        steps.push({ phase: A, say: yomiN ? `読み方は、${yomiN}。${n.note || ''}` : `繰り返します。${n.value}。${n.note || ''}` });
        steps.push({ phase: A, say: `もう一度、${n.value}。` });
      } else {
        steps.push({ phase: A, say: `${n.value}。${n.note || ''}` });
      }
      steps.push({ waitNextGap: true });
      return steps;
    }
    if (item.kind === 'cloze') {
      const cq = item.q;
      // 選択肢を持たない問題で落ちない。○×問題は「○」「×」を伏せても穴埋めにならないので普通に問う。
      const ans = cq.type !== 'ox' && Array.isArray(cq.choices) ? cq.choices[cq.answer] : null;
      const base = cq.explanation || questionText(cq);
      if (ans && base.includes(ans)) {
        if (rec.beepCloze) {
          // 「○○（ピー）」と読まず、伏せた所で本物の短い音を鳴らす
          const parts = base.split(ans);
          steps.push({ phase: Q, say: item.mixed ? '同じ所を穴埋めで。' : '穴埋め。' });
          parts.forEach((part, i) => {
            if (part.trim()) steps.push({ phase: Q, say: part });
            if (i < parts.length - 1) steps.push({ phase: Q, tone: true });
          });
          steps.push({ phase: Q, say: '音の所に入る言葉は何でしょう。' });
        } else {
          steps.push({ phase: Q, say: `${item.mixed ? '同じ所を穴埋めで。' : '穴埋め。'}${base.split(ans).join('○○（ピー）')}。○○に入るのは何でしょう。` });
        }
        steps.push({ phase: G, waitGap: true });
        steps.push({ phase: A, say: `答えは、${ans}。` });
      } else {
        // 伏せる所が見つからない時に、伏せていない文を読んで「○○に入るのは」と聞いていた
        steps.push({ phase: Q, say: `問題。${questionText(cq)}。${cq.type === 'ox' ? '正しいか、誤りか。' : '答えは何でしょう。'}` });
        steps.push({ phase: G, waitGap: true });
        steps.push({ phase: A, say: answerText(cq) || '答えは画面でご確認ください。' });
      }
      steps.push({ waitNextGap: true });
      return steps;
    }
    if (item.kind === 'choices') {
      const cq = item.q;
      const subj2 = readSubject && cq.subject && subjectChanged(cq, prev) ? `${cq.subject}。` : '';
      const sc2 = shuffledChoicesFor(cq);
      let t = `${subj2}${st && speechStyle.kindLabel ? st.questionKindText(cq) : ''}問題。${questionText(cq)}。`;
      if (st && speechStyle.figureDesc && st.figureDescription(cq)) t += st.figureDescription(cq);
      else if (needsFigureWarning(cq)) t = `注意。この問題は図を確認しないと判断できません。${t}`;
      if (carelessCaution(cq)) t = `${carelessCaution(cq)}${t}`;
      if (cq.type !== 'ox') sc2.choices.forEach((c, i) => { t += `${i + 1}番、${choiceSpoken(c)}。`; });
      else t += '正しいか、誤りか。';
      steps.push({ phase: Q, say: withTrackHomophones(t, cq, new Set()) });
      steps.push({ phase: G, waitGap: (gapByAnswer && answerGapSec(cq)) || true });
      steps.push({ phase: A, say: withTrackHomophones(answerTextFor(cq, sc2.choices, sc2.answerIdx), cq, new Set()) });
      steps.push({ waitNextGap: true });
      return steps;
    }
    // ⚡ 問題文を省略し、正解と一言解説だけを素早く読む（ケアレスミス向け）。
    // 「わかっているのに間違えた」場合は問題文の読み直しが不要なため。
    if (skipQuestionText) {
      const sq = item.q;
      // 選択肢を持たない問題（図だけの問題など）で「正解は、undefined」と読まないように
      const correct = Array.isArray(sq.choices) ? sq.choices[sq.answer] : null;
      const label = sq.type === 'ox' ? '正解は、' : `正解は、${sq.answer + 1}番、`;
      let t = correct != null && correct !== '' ? `${label}${correct}。` : answerText(sq);
      if (needsFigureWarning(sq)) t = `注意。この問題は図が必要です。${t}`;
      const firstSentence = sq.explanation && readExplanation ? sq.explanation.split('。')[0] : '';
      if (firstSentence) t += ` ${firstSentence}。`;
      steps.push({ phase: A, say: t });
      steps.push({ waitNextGap: true });
      return steps;
    }
    // 通常の問題（暗記カード：表＝問題〈4択の選択肢も任意〉／裏＝答え）
    const q = item.q;
    // 表（問題）
    const front = [];
    if (item.reappear) { front.push({ phase: K, say: 'もう一度出ます。' }); front.push({ wait: 300 }); }
    if (item.mixed) { front.push({ phase: K, say: '同じ所を別の形で。' }); front.push({ wait: 300 }); }
    if (item.intro) {
      front.push({ phase: K, say: item.intro });
      // #4：ストーリー法向けに、キーワード（場面）が変わる所の間を長めに取る（既定オフ）。
      front.push({ wait: storyPauseOn ? 1200 : 300 });
    }
    const subj = readSubject && q.subject && subjectChanged(q, prev) ? `${q.subject}。` : '';
    // ○×問題は文がそのまま「〜である。」と読まれ、耳だけだと問われていると分からなかった。
    // 問題の種類を読む設定がオフでも、○×だけは「まるばつ問題。」と短く伝える。
    const kindText = st && speechStyle.kindLabel ? st.questionKindText(q) : '';
    let frontText = `${subj}${kindText}${q.type === 'ox' && !kindText ? 'まるばつ問題' : '問題'}。${questionText(q)}。`;
    // 図の説明（図に描かれている内容だけを言葉にしたもの）。説明が無い図は今までどおり注意だけ。
    if (st && speechStyle.figureDesc && st.figureDescription(q)) frontText += st.figureDescription(q);
    else if (needsFigureWarning(q)) frontText = `注意。この問題は図を確認しないと判断できません。${frontText}`;
    if (carelessCaution(q)) frontText = `${carelessCaution(q)}${frontText}`;
    // A1：完全想起モードは選択肢を一切読まない（readChoicesがONでも上書きする）。
    const scFront = ((readChoices || item.earChoices) && !pureRecallOn) ? shuffledChoicesFor(q) : null;
    if (scFront && q.type !== 'ox' && Array.isArray(q.choices)) {
      scFront.choices.forEach((c, i) => { frontText += `${i + 1}番、${choiceSpoken(c)}。`; });
      // 耳用の四択：選択肢を2回読む（四択のうち5問に1問だけ）
      if (item.earChoices) {
        frontText += 'もう一度、選択肢です。';
        scFront.choices.forEach((c, i) => { frontText += `${i + 1}番、${choiceSpoken(c)}。`; });
      }
    }
    // 盲目の受験生からの改善提案#27：倍速にしていても、まだ解いたことが無い新しい問題の
    // 問題文だけは等速以下に戻す（既定オフ。audioEngine.jsのstep.rateで1ステップだけ上書き）。
    // 音声ファイル：同じ読みの言葉が2つ以上ある問題は、読んだあとに区別の言い方（問題の段でも言う）
    frontText = withTrackHomophones(frontText, q, new Set());
    front.push({ phase: Q, say: frontText, rate: (newSlowdownOn && !answeredIds.has(q.id)) ? Math.min(1, rate) : undefined });
    // 裏（答え）
    const back = [];
    // 対策案29：まだ解いたことの無い問題は、問題文だけでなく解答・解説もゆっくり読む
    const slowNew = newSlowdownOn && !answeredIds.has(q.id) ? Math.min(1, rate) : undefined;
    back.push({ phase: A, say: withTrackHomophones((scFront ? answerTextFor(q, scFront.choices, scFront.answerIdx) : answerText(q)) || '答えは画面でご確認ください。', q, new Set()), rate: slowNew });
    // 一問一答は答えを2回（数字が入る答えは3回）。記憶定着モードは自分で「もう一度」を読むので重ねない
    {
      const sa = q.type !== 'ox' ? shortAnswer(q) : '';
      const hasNum = !!sa && /[0-9０-９]/.test(sa);
      if (sa && !(recallMode || pureRecallOn) && (rec.answerTwice || (rec.number3 && hasNum))) {
        // 一問一答は答えを2回。数字が入る答えは「数字→読み方→もう一度」の3回（答えを2回がオフでも数字は3回）
        const yomiA = hasNum && rec.number3 ? rs.numbersReading(sa, numberToKana) : '';
        back.push({ phase: A, say: yomiA ? `数字の読み方は、${yomiA}。` : `もう一度。${sa}。`, rate: slowNew });
        if (rec.number3 && hasNum) back.push({ phase: A, say: `もう一度、${sa}。`, rate: slowNew });
      }
    }
    {
      const tags = effectiveTags(q, links);
      const allText = `${q.question || ''}${q.explanation || ''}${Array.isArray(q.choices) ? q.choices[q.answer] || '' : ''}`;
      // 対策案22：似ているものとのちがい（まぎらわしい対比のデータがある時だけ）
      if (speechStyle.compareAfter && mindmapData) {
        const comp = tags.map((tg) => mindmapData.comparisonsForKeyword(tg)[0]).find(Boolean);
        if (comp) back.push({ phase: N, say: `似ているものとのちがい。${comp.title}。${comp.note || ''}` });
      }
      // 対策案23：数字の要点（数値まとめのデータがある時だけ）
      if (speechStyle.numberFact && mindmapData) {
        const num = tags.map((tg) => mindmapData.numbersForKeyword(tg)[0]).find(Boolean);
        if (num) back.push({ phase: N, say: `数字の要点。${num.topic}は、${num.value}。${num.note || ''}` });
      }
      // 対策案20：寸の目安
      if (st && speechStyle.sunNote && st.hasSun(allText)) back.push({ phase: N, say: st.SUN_NOTE });
      // 対策案28：経絡の流れ
      if (st && speechStyle.meridianFlow) {
        const flow = st.meridianFlowText(`${allText}${tags.join(' ')}`);
        if (flow) back.push({ phase: N, say: flow });
      }
    }
    if (item.note) back.push({ phase: N, say: `つながり。${item.note}` });
    // 語呂合わせノート（kwMeta）に登録済みの語呂合わせがあれば、答えのあとに読む。
    const mnemonicTag = effectiveTags(q, links)[0];
    const mnemonicText = mnemonicTag && kwMeta[mnemonicTag]?.mnemonic;
    if (mnemonicText) back.push({ phase: N, say: `語呂合わせ。${mnemonicText}` });
    // #14：正解時にも理解を確認する一言を加える（既定オフ。誤答時の自己説明ステップとは別に、
    // 正解・誤答に関わらず毎回添える）。
    if (whyOnAnswerOn) back.push({ phase: N, say: 'なぜこの答えか、自分の言葉でもう一度言ってみましょう。' });
    if (rec.workLink) back.push({ phase: N, say: 'この内容を、施術や仕事のどの場面で使うか、思い浮かべてみましょう。' });
    // #15：「もし〜なら」の逆シナリオ（既定オフ。curTagsと同じeffectiveTagsから検索）。
    if (ifThenOn) {
      const scenario = findIfThenScenario(effectiveTags(q, links));
      if (scenario) back.push({ phase: N, say: scenario.text });
    }

    if (readSide === 'front') {
      steps.push(...front);
      steps.push({ waitNextGap: true });
      return steps;
    }
    if (readSide === 'back') {
      steps.push(...back);
      steps.push({ waitNextGap: true });
      return steps;
    }
    // 表面・裏面（両方）
    steps.push(...front);
    // 記憶定着：想起をうながし、追加の間をとる（アクティブリコール）。A1：完全想起モードは
    // recallModeを兼ね、間をさらに長めにとる。
    const effectiveRecall = recallMode || pureRecallOn;
    // ヒントは考える前に言う。以前は考える間（間）のあとに読んでいたため、ヒントを聞いた直後に
    // 正解が流れ、ヒントを使って思い出す時間が無かった。
    if (readHint) {
      const hint = item.keyword || effectiveTags(q, links)[0] || '';
      if (hint) { steps.push({ say: `ヒント。キーワードは、${hint}。` }); steps.push({ wait: 300 }); }
    }
    if (effectiveRecall) steps.push({ phase: G, say: '……答えは？ 思い出してみよう。' });
    // A2：無音の長さを固定（settings.gapSeconds）ではなく、個人の解答ペースから計算し直す
    // （正確な「忘却までの秒数」ではなく、過去の解答テンポに合わせた目安であることを明記）。
    if (adaptiveGapOn) {
      const estSec = estimatedAnswerSeconds(history, q.subject);
      const gapSec = Math.min(8, Math.max(1.5, estSec / 6));
      steps.push({ phase: G, waitGap: gapSec });
    } else if (gapByAnswer && answerGapSec(q)) {
      // 答えの種類で考える間を変える（単語3秒・1文6秒・3つ以上の列挙10秒・○×2秒。既定オン）
      steps.push({ phase: G, waitGap: answerGapSec(q) });
    } else if (isFourChoice(q)) {
      // 四択は、問題を読んだあと3秒止まってから解答・解説へ進む（ユーザー指定。選択肢は画面に出し、読まない）
      steps.push({ phase: G, waitGap: FOUR_CHOICE_GAP_SEC });
    } else {
      steps.push({ phase: G, waitGap: true });
    }
    if (effectiveRecall) steps.push({ wait: pureRecallOn ? 2500 : 1600 });
    steps.push(...back);
    // 記憶定着：答えの核心をもう一度（反復で刷り込む）
    if (effectiveRecall) {
      const key = shortAnswer(q) || '';
      if (key) { steps.push({ wait: 400 }); steps.push({ phase: A, say: `大事なところをもう一度。${key}。` }); }
    }
    // ○×問題は「答えは、○」から問題を思い出せないので、逆向き確認は四択・一問一答だけにする
    if (reverse && q.type !== 'ox' && shortAnswer(q)) {
      steps.push({ phase: Q, say: `逆に確認。答えは、${shortAnswer(q)}。これは何を問う問題だったか思い出しましょう。` });
      steps.push({ waitGap: true });
      steps.push({ say: `問題は、${questionText(q)}` });
    }
    steps.push({ waitNextGap: true });
    return steps;
  };
  // 読み上げ文にだけ手動補正辞書を適用（画面表示のテキストには影響しない）。
  // アウトプットモード（outputModeOn）の時は、問題→正解の「間」（waitGap）を
  // 自動タイマーではなく手動操作（waitManual）に置き換える——1箇所で変換するので
  // 項目の種類（通常問題／クローズ／選択肢／比較／数字／暗記カード）ごとに個別対応しなくてよい。
  // 2周（1周目＝間5秒・等速まで、2周目＝間2.5秒・1.25倍）と箱の段（段ごとの速さ・間）を、
  // 読む手順に後からかける（問題の種類ごとに書き分けなくてよいように1か所で）
  const paceOf = (item) => {
    if (item.boxStage != null) { const b = rs.BOX_STAGES[item.boxStage]; return { rate: b.rate, gap: b.gap }; }
    if (!rec.twoPass || !item.q) return null;
    const base = Math.min(rate, 1);
    return item.pass === 2 ? { rate: Math.min(MAX_SPEECH_RATE, base * 1.25), gap: 2.5 } : { rate: base, gap: 5 };
  };
  const withPace = (steps, item) => {
    const p = paceOf(item);
    if (!p) return steps;
    return steps.map((st0) => {
      let x = st0;
      if (x.say && x.rate == null) x = { ...x, rate: p.rate };
      if (x.waitGap && x.phase === PHASES.GAP) x = { ...x, waitGap: p.gap };
      return x;
    });
  };
  // 問題の前の効果音（録音学習の型：効果音→問題→無音→答え）。問題を読む種類の項目だけ
  const withQBeep = (steps, item) => (rec.qBeep && item && item.q && ['question', 'choices', 'cloze'].includes(item.kind) && !skipQuestionText
    ? [{ phase: PHASES.QUESTION, tone: 880 }, ...steps] : steps);
  // 20問ずつ2回の時は、問題と解答の間を1回目も2回目も3秒に（音声学習計画α。自分で答える時の手動の待ちはそのまま）
  const withBlockGap = (steps, item) => (blockRepeatOn && item && item.q
    ? steps.map((x) => (x.waitGap && x.phase === PHASES.GAP ? { ...x, waitGap: 3 } : x)) : steps);
  const buildSteps = (item, prev = null) => withBlockGap(withPace(withQBeep(buildStepsRaw(item, prev), item), item), item).flatMap((s0) => fastSplit(s0)).flatMap((s) => {
    // 対策案16・17：長い解答・解説は文ごとに区切り、間を入れる
    if (st && speechStyle.sentencePause && s.say && (s.phase === PHASES.ANSWER || s.phase === PHASES.NOTE)) {
      const parts = st.splitSentences(s.say);
      if (parts.length > 1) {
        return parts.flatMap((part, i) => {
          const one = toStep({ ...s, say: part }, item);
          return i < parts.length - 1 ? [one, { wait: 500 }] : [one];
        });
      }
    }
    return [toStep(s, item)];
  });
  // 速く聞く時の聞き取りやすさ（2倍より速い時だけ）。
  // ①正解（「正解は、◯番、◯◯。」）だけは2倍で読み、解説は設定の速さのまま（いちばん聞き逃したくない所だけ落とす）。
  // ②文の終わりごとに短い一拍（0.15秒）を入れる。速い読み上げは文の切れ目が詰まって、どこで1つの話が終わったか分からなくなるため。
  // どちらも既定オン（settings.audioFastAnswerSlow／audioFastSentencePause を false にすると切れる）。
  const FAST_ANSWER_RATE = 2;
  const FAST_SENTENCE_PAUSE_MS = 150;
  const fastSplit = (s) => {
    const r = s.rate ?? rate;
    if (!s.say || !(r > FAST_ANSWER_RATE)) return [s];
    let out = [s];
    if (settings.audioFastAnswerSlow !== false && s.phase === PHASES.ANSWER && s.rate == null && s.say.startsWith('正解は')) {
      const cut = [s.say.indexOf(' 解説。'), s.say.indexOf('誤りの文です')].filter((i) => i > 0).sort((a, b) => a - b)[0];
      const head = cut ? s.say.slice(0, cut) : s.say;
      const tail = cut ? s.say.slice(cut).trim() : '';
      out = [{ ...s, say: head, rate: FAST_ANSWER_RATE }];
      if (tail) out.push({ ...s, say: tail });
    }
    if (settings.audioFastSentencePause !== false && !speechStyle.sentencePause) {
      out = out.flatMap((x) => {
        if (!x.say) return [x];
        // 後読みの正規表現は使わない（古いSafariで読み込みごと落ちる）
        const parts = (x.say.match(/[^。！？!?]+[。！？!?]*/g) || []).map((t) => t.trim()).filter(Boolean);
        if (parts.length < 2) return [x];
        return parts.flatMap((part, i) => (i < parts.length - 1 ? [{ ...x, say: part }, { wait: FAST_SENTENCE_PAUSE_MS }] : [{ ...x, say: part }]));
      });
    }
    return out;
  };
  const toStep = (s, item) => {
    // 問題文・選択肢の段では、選択肢と答えに書いてあることを添えない（答えになるため）
    const guard = item && item.q ? [...(item.q.choices || []), item.q.answerText || ''].join('、') : '';
    let step = s.say ? { ...s, say: applyPronunciation(s.say, { phase: s.phase, guard, seen: glossSeenRef.current }) } : s;
    // 問題の声と答えの声を分ける（声B）。同じ声しか無い時は高さを変えて聞き分けられるようにする
    if (rec.answerVoice && item && item.q && step.say && (step.phase === PHASES.ANSWER || step.phase === PHASES.NOTE)) {
      const vb = answerVoiceObj();
      const main = selectedVoice();
      const basePitch = settings.speechPitch || 1;
      step = { ...step, voice: vb || main, pitch: !vb || (main && vb.voiceURI === main.voiceURI) ? Math.min(2, basePitch + 0.35) : basePitch };
    }
    // C5：声で解答モードも、答える前に自動タイマーで進まず待つ必要があるため、
    // アウトプットモードと同じwaitManualの仕組みに相乗りする（item.kind==='question'だけ
    // ――比較・数値・用語カード等は「声で何を答えるか」が定義できないため対象外）。
    const manualize = outputModeOn || (voiceAnswerOn && item.kind === 'question');
    // 手動で待つのは「考え中」の間だけ。逆向き確認（逆に確認→間→問題は）の間まで手動にすると、
    // 「解答を見る」ボタンが出ない段で止まったままになっていた（声で解答も同じく聞き取りが始まらない）。
    if (manualize && step.waitGap && step.phase === PHASES.GAP) {
      const { waitGap, ...rest } = step;
      step = { ...rest, waitManual: true };
    }
    return step;
  };

  // 1回で次へ／2回続けて次へ（settings.audioReadTimes。既定は1）。
  // 2回の時は、1問を最後まで読んだあと「2回目。」と言って（「もう一度」は数字を3回読む所と重なるので使わない）同じ問題をもう一度読み、それから次へ進む。
  // 2回目は：考える間を短く（最大2秒）・「思い出してみよう」の一言は省く・自分で答える／声で解答の待ちは
  // 置かない（1回目で答えたので、2回目は聞いて確かめるだけ）・問題の前の合図音は鳴らさない。
  // 案内（残り◯問・テーマ・2周目）は1回だけ。
  const readTimes = settings.audioReadTimes === 2 ? 2 : 1;
  // 問題番号を声で読む（「3問目。」。録音学習の型：番号があると詰まった問題を探しやすい。既定オン）
  const readQNo = settings.audioReadQNo !== false;
  const QNO_KINDS = ['question', 'choices', 'cloze'];
  const withQNo = (steps, item, no) => {
    if (!readQNo || !no || !item || !QNO_KINDS.includes(item.kind)) return steps;
    const say = { phase: PHASES.QUESTION, say: `${no}問目。`, qno: true };
    const at = steps.length && typeof steps[0].tone === 'number' ? 1 : 0;
    return [...steps.slice(0, at), say, ...steps.slice(at)];
  };
  const REPEAT_SKIP_KINDS = ['progress', 'intro', 'passNote', 'blockNote'];
  const withRepeat = (steps, item) => {
    if (readTimes !== 2 || !item || REPEAT_SKIP_KINDS.includes(item.kind)) return steps;
    const hasSay = steps.some((x) => x.say);
    if (!hasSay) return steps;
    const first = [];
    let cut = false;
    for (const x of steps) {
      if (x.waitNextGap) { cut = true; continue; } // 次の問題までの間は2回目のあとに回す
      first.push(x);
    }
    const second = [{ phase: PHASES.QUESTION, pass: 2, say: '2回目。' }];
    for (const x of steps) {
      if (x.waitNextGap) continue;
      if (x.phase === PHASES.GAP && x.say) continue; // 「思い出してみよう」等の一言
      if (typeof x.tone === 'number') continue; // 問題の前の合図音
      if (x.qno) continue; // 問題番号は1回目だけ
      let y = { ...x, pass: 2 };
      if (y.waitManual) { const { waitManual, ...rest } = y; y = { ...rest, waitGap: 'cap2' }; }
      if (y.waitGap) y = { ...y, waitGap: 'cap2' };
      second.push(y);
    }
    return [...first, { wait: 600 }, ...second, ...(cut ? [{ waitNextGap: true }] : [{ wait: 300 }])];
  };

  // 再生計画（steps＝読み上げ手順, display＝画面表示用にそのままの item）
  const buildPlanSteps = () => {
      glossSeenRef.current = new Set();
      let qn = 0;
      let seenNo = new Map();
      return plan.map((item, i) => {
        if (speechStyle.glossEveryItem) glossSeenRef.current = new Set();
        // 問題番号：問題を持つ項目だけを数える（テーマの案内・残り◯問の知らせは数えない）。
        // 画面・問題番号バー・声で同じ数字を使うため、表示用の項目に持たせる。
        // 2周目は1から数え直し、再登場（△✕を3問あとにもう一度など）は元の番号のまま（番号が増えないように）。
        if (item && item.kind === 'passNote') { qn = 0; seenNo = new Map(); }
        let no = null;
        if (item && item.q) {
          if ((item.reappear || item.block2) && seenNo.has(item.q.id)) no = seenNo.get(item.q.id);
          else { qn += 1; no = qn; if (!seenNo.has(item.q.id)) seenNo.set(item.q.id, no); }
        }
        const display = no ? { ...item, qNo: no } : item;
        return { steps: withRepeat(withQNo(buildSteps(item, i > 0 ? plan[i - 1] : null), item, no), item), display };
      });
  };
  const builtPlan = useMemo(
    () => buildPlanSteps(),
    [plan, readSubject, readHint, reverse, readSide, readChoices, recallMode, skipQuestionText, shuffleChoicesOn, kwMeta, links, settings.pronunciationFixes, outputModeOn, keywordEmphasisOn, newSlowdownOn, answeredIds, rate, settings.audioRec, voices, settings.voiceURI, settings.speechPitch, firstLetterOnly, storyPauseOn, whyOnAnswerOn, ifThenOn, voiceAnswerOn, pureRecallOn, adaptiveGapOn, keiketsuRecallOn, gap, settings.audioSpeech, readingDict, mindmapData, st, homophoneInfo, settings.audioFastAnswerSlow, settings.audioFastSentencePause, readTimes, readExplanation, glossMap, readQNo, gapByAnswer] // eslint-disable-line react-hooks/exhaustive-deps
  );
  // 構成が同じなら（画面を離れて戻ってきた等）再生位置を保つための署名。
  // 署名には「どの問題をどの順で読むか」を決める条件だけを入れる。読み方だけの設定（聞くだけ／自分で答える・
  // 選択肢も読む・記憶定着・問題文の省略・科目名・ヒント・逆向き・読む面）を入れていたため、
  // 再生の途中で切り替えると束が読み込み直され、1問目に戻っていた（実際のバグ）。読み方だけの変化は
  // エンジン側で中身だけ差し替える（audioEngine.js の load。次の問題から新しい読み方になる）。
  const planSigParts = [
    source, mode, selectedKeyword, chain, summary, flashcard, shuffleOn,
    filterSubject, filterGenre, filterKeyword, filterRound,
    reviewTarget, reviewOffset, newOnly, progressAnnounceOn,
    questions.length, plan.length,
    // 間違えた問題などの「id配列で渡された束」は、件数が同じでも中身が違えば別の計画として扱う
    // （以前は件数しか見ておらず、同じ件数の別の束へ切り替えても前の束のまま読み続けていた）。
    source === 'review' && customReviewIds ? idsSignature(customReviewIds) : '',
    customReviewIds && customReviewIds === frozenReviewIds ? 'frozen' : '',
  ];
  const PLAN_LEN_AT = 16; // planSigParts の中の plan.length の位置（planSigBase で使う）
  const planSig = useMemo(
    () => JSON.stringify(planSigParts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, mode, selectedKeyword, chain, summary, flashcard, shuffleOn, filterSubject, filterGenre, filterKeyword, filterRound, reviewTarget, reviewOffset, newOnly, progressAnnounceOn, questions.length, plan.length, customReviewIds, frozenReviewIds]
  );
  // 「選んだらそのまま再生」（requestAutoPlay）の受け皿が、今の束をエンジンが読み込んだかを見るための値。
  // 以前は一度も入れておらず、束が先に組み上がっている時（同じ束を選び直した・少し待ってから頼んだ）は再生されなかった。
  latestPlanSigRef.current = planSig;
  // 以前の形の署名（読み方の設定も含んでいた）。この版へ上がる前に保存した「続きから」の位置を
  // 1回目だけは引き継げるように、読み込み時の照合にだけ使う。
  const legacyPlanSig = useMemo(
    () => JSON.stringify([
      source, mode, selectedKeyword, chain, summary, flashcard, shuffleOn,
      readSubject, readHint, reverse, readSide, readChoices, recallMode, filterSubject, filterGenre, filterKeyword, filterRound,
      reviewTarget, reviewOffset, newOnly, progressAnnounceOn, skipQuestionText, outputModeOn,
      questions.length, plan.length,
      source === 'review' && customReviewIds ? idsSignature(customReviewIds) : '',
      customReviewIds && customReviewIds === frozenReviewIds ? 'frozen' : '',
    ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [planSig, readSubject, readHint, reverse, readSide, readChoices, recallMode, skipQuestionText, outputModeOn]
  );
  const sigMatches = (saved) => saved === planSig || saved === legacyPlanSig;

  // 件数（plan.length）以外の条件だけの署名（件数だけ変わったかを見分ける）
  const loadedBaseRef = useRef('');
  const planSigBase = (sig) => { try { const a = JSON.parse(sig); a[PLAN_LEN_AT] = null; return JSON.stringify(a); } catch { return sig; } };
  // 収録数・件数を除いた署名（問題が追加されても「同じ読み方」と見なす）
  const looseSig = (sig) => { try { const a = JSON.parse(sig); a[PLAN_LEN_AT] = null; a[PLAN_LEN_AT - 1] = null; return JSON.stringify(a); } catch { return sig; } };
  // 保存済みの再生位置（続きから）。マウント時に一度だけ読み込む。
  const [audioReady, setAudioReady] = useState(false);
  const resumeAudioRef = useRef(null);
  // 別の画面から問題を渡されて開いたか（下の reviewPreset の効果で立てる。自動の復元より優先）
  const handoffRef = useRef(!!reviewPreset);
  // 開き直した最初の1回だけ、番号ではなく「同じ問題」を探して続きにする（並び替え・問題の追加で番号がずれても）
  const resumeFirstLoadRef = useRef(true);
  // 保存した読み方を戻す（2026-11-27）。以前は科目などの絞り込みしか戻さず、連結学習モード・
  // 「すべて読む」・まず60問の自動の件数・10問ごとの知らせを使っていると、開き直すたびに署名が
  // 合わず1問目に戻っていた。戻せない種類（体の場所法・宿題など）は false を返して何もしない。
  const applySavedState = (st) => {
    if (!st || !RESTORABLE_SOURCES.includes(st.source)) return false;
    const m = Number(st.mode);
    setSource(st.source);
    setMode(Number.isFinite(m) && m >= 0 && m <= 10 ? m : 0);
    setSelectedKeyword(typeof st.selectedKeyword === 'string' ? st.selectedKeyword : '');
    if (typeof st.chain === 'boolean') setChain(st.chain);
    if (typeof st.summary === 'boolean') setSummary(st.summary);
    if (typeof st.flashcard === 'boolean') setFlashcard(st.flashcard);
    if (typeof st.shuffleOn === 'boolean') setShuffleOn(st.shuffleOn);
    if (typeof st.newOnly === 'boolean') setNewOnly(st.newOnly);
    if (typeof st.progressAnnounceOn === 'boolean') setProgressAnnounceOn(st.progressAnnounceOn);
    setFilterSubject(st.subject || '');
    setFilterGenre(st.genre || '');
    setFilterKeyword(st.keyword || '');
    setFilterRound(st.round || '');
    const t = Number(st.reviewTarget);
    setReviewTarget(Number.isFinite(t) && t > 0 ? t : null);
    const o = Number(st.reviewOffset);
    setReviewOffset(Number.isFinite(o) && o > 0 ? o : 0);
    return true;
  };
  useEffect(() => {
    let alive = true;
    storage.loadAudioProgress().then((idbP) => {
      if (!alive) return;
      const p = newerProgress(idbP, loadAudioProgressSync());
      resumeAudioRef.current = p && typeof p.index === 'number' ? p : null;
      // 画面を切り替えて戻った・バックグラウンドから復帰した（Androidがタブを回収した等で
      // 実際にはページが再読み込みされた）場合、「前回の続きから」ダイアログ（resumeFilters）を
      // 経由しない通常の再訪問でも、直前に読んでいた科目・ジャンル・キーワード・回の絞り込みを
      // 自動で引き継ぐ（ユーザー指定・2026-11-14「さっきまで再生した音声の記憶が残るように」）。
      // すでにresumeFiltersで復元済みの時は上書きしない（cameFromResumeRefと同じ判定）。
      // 誤答・△✕を聞いていた時は、その束（まだ聞いていない問題だけ）へ静かに戻す（勝手に再生はしない）
      // 復習画面などから「この問題を聞く」で渡されて開いた時（reviewPreset）は、その指定を優先し、
      // 前回の束・絞り込みで上書きしない（以前は読み込みが後から届いて、渡された問題が消えていた）。
      const handedOff = handoffRef.current;
      const revEntry = !handedOff && !resumeFilters && !pendingJumpRef.current && p && p.reviewKey
        ? loadAudioHistory().find((h) => h.key === p.reviewKey && !h.done) : null;
      if (revEntry) {
        applyReviewEntry(revEntry, false);
        cameFromResumeRef.current = false;
      } else if (!handedOff && !resumeFilters && !pendingJumpRef.current && p && p.st && applySavedState(p.st)) {
        // 連結学習モード・読み上げ方・件数まで、前回と同じに戻す（勝手に再生はしない）
      } else if (!handedOff && !resumeFilters && !pendingJumpRef.current && p && (p.subject || p.genre || p.keyword || p.round)) {
        setSource('filter');
        if (p.subject) setFilterSubject(p.subject);
        if (p.genre) setFilterGenre(p.genre);
        if (p.keyword) setFilterKeyword(p.keyword);
        if (p.round) setFilterRound(p.round);
      }
      setAudioReady(true);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 計画をエンジンへ（同じ署名なら位置を保持。保存位置があれば続きから）
  useEffect(() => {
    if (!audioReady) return;
    const saved = resumeAudioRef.current;
    let startIndex = saved && sigMatches(saved.sig) ? saved.index : 0;
    // 開き直した最初の読み込みだけ：問題が追加された（署名の件数だけ違う）・並びが変わった時も、
    // 保存した「聞いていた問題」を探してそこから続ける（以前は番号で合わせるか、1問目に戻っていた）
    if (saved && resumeFirstLoadRef.current && saved.itemKey && builtPlan.length > 0
      && (sigMatches(saved.sig) || looseSig(saved.sig) === looseSig(planSig))) {
      const here = builtPlan[Math.min(startIndex, builtPlan.length - 1)];
      if (engine.itemKey(here) !== saved.itemKey) {
        const at = builtPlan.findIndex((it) => engine.itemKey(it) === saved.itemKey);
        if (at >= 0) startIndex = at;
        else if (!sigMatches(saved.sig)) startIndex = Math.min(saved.index || 0, builtPlan.length - 1);
      }
    }
    if (builtPlan.length > 0) resumeFirstLoadRef.current = false;
    // 間違えた問題（△✕）を聞いている最中に自己採点すると、マスターした問題が復習対象から外れる・
    // 念のため確認が増える等で「件数だけ」が変わる。以前はこれで計画が読み込み直され、
    // 再生が途中で止まっていた（実際のバグ）。条件は同じで件数だけ変わった時は、聞いている束をそのまま続ける。
    const base = planSigBase(planSig);
    const snapNow = engine.getSnapshot();
    if (snapNow.started && source === 'review' && mode === 0 && loadedBaseRef.current === base && snapNow.planSig !== planSig) {
      return;
    }
    loadedBaseRef.current = base;
    // 別の束を読み込んだ時だけ、60問区切りの印を数え直す（件数だけ変わって読み込み直さない時は
    // 戻さない——戻すと61問目を自己採点した瞬間に同じ区切りでもう一度休憩に入っていた）
    if (snapNow.planSig !== planSig) breakNotifiedRef.current = -1;
    engine.load(builtPlan, { sig: planSig, startIndex });
  }, [builtPlan, planSig, audioReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // ○の高速回転で自動的に入れた「問題文を省略」を、その束を聞き終えた・閉じた時に元へ戻す
  const prevStartedRef = useRef(false);
  useEffect(() => {
    if (prevStartedRef.current && !snap.started && fastSkipAutoRef.current) {
      fastSkipAutoRef.current = false;
      setSkipQuestionText(false);
    }
    prevStartedRef.current = snap.started;
  }, [snap.started]);

  // 「選んだらそのまま再生」（requestAutoPlay）を、計画を読み込んだ直後に1回だけ実行する
  useEffect(() => {
    if (!autoPlayReqRef.current || !audioReady || builtPlan.length === 0) return;
    const t = setTimeout(() => {
      if (!autoPlayReqRef.current) return;
      autoPlayReqRef.current = 0;
      if (!engine.getSnapshot().playing) togglePlayRef.current?.();
    }, 60);
    return () => clearTimeout(t);
  }, [builtPlan, planSig, audioReady]);

  // 履歴から開いた時の再生（止まっている時だけ押す。少し待つのは、位置を移した直後の読み込みを待つため）
  const playWhenReadyRef = useRef(0);
  const playWhenReady = () => {
    const token = ++playWhenReadyRef.current;
    setTimeout(() => {
      if (token !== playWhenReadyRef.current || engine.getSnapshot().playing) return;
      togglePlayRef.current?.();
    }, 250);
  };
  // 履歴の位置へ飛ぶ：絞り込みが履歴と同じになり、計画が読み込まれてから一度だけ（上の効果の後に走る）
  useEffect(() => {
    const j = pendingJumpRef.current;
    if (!j || !audioReady) return;
    if (j.review) {
      // 誤答・△✕：束（id配列）が入れ替わり、計画が組み上がってから最初の問題へ
      const ready = mode === 0 && source === 'review' && customReviewIds === j.playIds && frozenReviewIds === j.playIds;
      if (!ready) {
        if (Date.now() - j.at > 4000) pendingJumpRef.current = null;
        return;
      }
      pendingJumpRef.current = null;
      if (builtPlan.length === 0) {
        reviewSessionRef.current = null;
        setFrozenReviewIds(null);
        setCustomReviewIds(null);
        // 履歴は消さない（問題データの読み込みが遅れた時などに、勝手に消えてしまわないように）
        onToast?.('⚠️ この履歴の問題が、今は見つかりませんでした（履歴はそのまま残しています）。');
        return;
      }
      if (reviewSessionRef.current) reviewSessionRef.current.sig = planSig;
      // 束の中の位置（テーマの案内などを挟む時はずれるので、問題のidで探す）
      const wantId = j.playIds[j.startAt || 0];
      const at = builtPlan.findIndex((it) => it.display?.q?.id != null && String(it.display.q.id) === String(wantId));
      const pos = at >= 0 ? at : 0;
      engine.seekTo(pos);
      const qn = builtPlan[pos]?.display?.qNo || (pos + 1);
      const qt = builtPlan.reduce((m, b) => Math.max(m, b.display?.qNo || 0), 0) || builtPlan.length;
      if (j.done) onToast?.(`前回は最後まで聞き終えていたので、最初から（全${qt}問）流します`);
      else if (j.heardCount > 0) onToast?.(`▶ 続きの${qn}問目から再生します（全${qt}問・聞いた${j.heardCount}問）`);
      if (j.autoPlay) playWhenReady();
      return;
    }
    const matched = mode === 0 && source === j.source && filterSubject === j.subject && filterGenre === j.genre
      && filterKeyword === j.keyword && String(filterRound || '') === j.round
      && (reviewTarget || null) === (j.target ?? null) && (reviewOffset || 0) === (j.offset || 0);
    if (!matched) {
      // 絞り込みがそろわないまま時間が経った飛び先は捨てる（残しておくと、あとで本人が同じ科目を
      // 選んだ時に急に飛ぶ・再生履歴の記録が止まったままになる）
      if (Date.now() - j.at > 4000) pendingJumpRef.current = null;
      return;
    }
    if (builtPlan.length === 0) {
      pendingJumpRef.current = null;
      // 0問のまま絞り込みを残さない（画面の選択欄と中身が食い違う）。飛べない履歴も消す。
      setSource('all');
      setFilterSubject(''); setFilterGenre(''); setFilterKeyword(''); setFilterRound('');
      onToast?.('⚠️ この履歴の条件に合う問題が、今は見つかりませんでした（履歴はそのまま残しています）。');
      return;
    }
    pendingJumpRef.current = null;
    const { index: target, moved } = resolveJumpIndex(j, builtPlan.map((it) => it.display?.q?.id ?? null));
    engine.seekTo(target);
    if (moved) {
      onToast?.(`問題の並びが前回と変わっているため、近い位置（${target + 1} / ${builtPlan.length}）から始めます`);
    }
    if (j.autoPlay) {
      // seekToは再生中ならそのまま続きを読む。止まっていた時だけ、ここで再生を始める
      playWhenReady();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpNonce, audioReady, builtPlan, planSig, mode, source, filterSubject, filterGenre, filterKeyword, filterRound, customReviewIds, frozenReviewIds]);

  // 再生履歴（下部ミニプレーヤー用）：実際に再生している間だけ、どこまで聞いたかを残す。
  // 残すのは通常の読み上げ（科目などを選んで読む／すべて読む）だけ——連結学習モードや
  // 間違えた問題は同じ並びを再現できないので、押しても飛べない履歴を作らない。
  useEffect(() => {
    // 取り残された飛び先（4秒たっても絞り込みがそろわなかったもの）は、ここで捨てる
    if (pendingJumpRef.current && Date.now() - pendingJumpRef.current.at > 4000) pendingJumpRef.current = null;
    // 一時停止中でも、聞き始めた束の中で位置を動かした（⏭・バー・区切り）時は残す（以前は再生中だけで、
    // 止めたまま移動すると下部バーの「続きから」が古い位置のままだった）。束を選び直しただけ（started=false）では残さない。
    if (!audioReady || !(snap.playing || snap.started) || pendingJumpRef.current) return;
    if (mode !== 0 || (source !== 'filter' && source !== 'all') || builtPlan.length === 0) return;
    // エンジンがまだ前の束を持っている間（科目などを選び直した直後の描画）は書かない。以前はここで、
    // 聞いてもいない新しい科目の履歴が、前の科目の問題文・位置のまま作られていた（2026-12-06に再現）。
    // エンジンは同じ描画の中で新しい束を読み込んで止まっている（started=false）ので、今の値で見る。
    const live = engine.getSnapshot();
    if (!(live.playing || live.started) || planSigBase(live.planSig) !== planSigBase(planSig)) return;
    const d = live.display;
    const q = d?.q;
    recordAudioHistory({
      subject: source === 'filter' ? filterSubject : '', genre: source === 'filter' ? filterGenre : '',
      keyword: source === 'filter' ? filterKeyword : '', round: source === 'filter' ? filterRound : '',
      index: live.index || 0, total: builtPlan.length,
      qNo: d?.qNo || 0, qTotal: builtPlan.reduce((m, b) => Math.max(m, b.display?.qNo || 0), 0),
      label: (q && q.subject) || '',
      text: (q && q.question) || d?.keyword || '',
      qid: q?.id ?? '',
      target: reviewTarget || null, offset: reviewOffset || 0,
      at: Date.now(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.index, snap.playing, snap.started, audioReady, builtPlan.length, mode, source, filterSubject, filterGenre, filterKeyword, filterRound]);
  // 最後まで聞き終えたら、その履歴に「聞き終えた」印を付ける（次は最初から始める）
  useEffect(() => {
    if (!snap.finished || !audioReady || pendingJumpRef.current) return;
    if (mode !== 0 || (source !== 'filter' && source !== 'all') || builtPlan.length === 0) return;
    recordAudioHistory({
      subject: source === 'filter' ? filterSubject : '', genre: source === 'filter' ? filterGenre : '',
      keyword: source === 'filter' ? filterKeyword : '', round: source === 'filter' ? filterRound : '',
      index: 0, total: builtPlan.length, qTotal: builtPlan.reduce((m, b) => Math.max(m, b.display?.qNo || 0), 0), label: '', text: '', done: true,
      target: reviewTarget || null, offset: reviewOffset || 0, at: Date.now(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.finished]);

  // 誤答・△✕などの束（source==='review'）の再生履歴（2026-11-15・ユーザー指定）。
  // 並びそのもの（ids）と、解答まで聞き終えた問題（heard）を1問ごとにその場で残す
  // （localStorageへ同期で書くので、閉じる直前の1問も取りこぼさない）。
  const REVIEW_TITLE_PREFIX = { maruReview: '○の見直し', maruFast: '○の高速回転', mockExam: '本番想定', bedtime: '就寝前まとめ', mockDay: '模試の日の誤答・△✕', [SEIRI_BOOK_SESSION_KIND]: SEIRI_BOOK_TITLE };
  const lastReviewWriteRef = useRef('');
  const lastCompletedSeqRef = useRef(0);
  const writeReviewHistory = (sess, extra = {}) => {
    if (!sess) return;
    const d = snap.display;
    const q = d?.q;
    recordAudioHistory({
      kind: 'review', title: sess.title, sessionKind: sess.sessionKind,
      ids: sess.ids, heard: [...sess.heard],
      index: 0, total: sess.ids.length,
      label: (q && q.subject) || '', text: (q && q.question) || '',
      qid: q?.id ?? '', at: Date.now(), ...extra,
    });
    // 「前回の続きから」の残り◯問も、聞いた印に合わせてその場で直す（同期の控えだけ書き換える）
    const p = loadAudioProgressSync();
    if (p && p.reviewKey === sess.key) {
      saveAudioProgressSync({ ...p, reviewRemaining: Math.max(0, sess.ids.length - sess.heard.size), at: Date.now() });
    }
  };
  useEffect(() => {
    if (!audioReady || pendingJumpRef.current) return;
    if (mode !== 0 || source !== 'review' || builtPlan.length === 0) return;
    if (!snap.playing && !snap.started) return;
    // 別の束を選び直した直後（エンジンは新しい束を読み込んで止まっている）は書かない（上の通常の読み上げと同じ）
    const liveSnap = engine.getSnapshot();
    if (!(liveSnap.playing || liveSnap.started) || planSigBase(liveSnap.planSig) !== planSigBase(planSig)) return;
    // 2周・再登場などで同じ問題が2回入っても、束の問題は1回ずつ数える（以前は残り◯問が多く出ていた）
    const ids = [...new Set(builtPlan.map((it) => it.display?.q?.id).filter((id) => id != null).map(String))];
    if (ids.length === 0) return;
    let sess = reviewSessionRef.current;
    // 同じ束の一部（まだ聞いていない問題だけ流している・条件で絞った等）へ組み直しただけなら、
    // 元の並びと聞いた印はそのまま持ち続ける（新しい束として作り直すと、聞いた印が消える）
    if (sess && sess.sig && sess.sig !== planSig) {
      const all = new Set(sess.ids);
      if (ids.every((id) => all.has(id))) sess.sig = planSig;
    }
    if (!sess || (sess.sig && sess.sig !== planSig)) {
      // 新しい束。題は「誤答・△✕ 解剖学」のように、束の中の科目から作る
      const subjects = [...new Set(builtPlan.map((it) => it.display?.q?.subject).filter(Boolean))];
      const subjLabel = subjects.length === 0 ? '' : subjects.length <= 2 ? subjects.join('・') : `${subjects.length}科目`;
      const kind = audioSessionKindRef.current || '';
      // 今日の再生リストのトラックなら、トラックの題（箱の復習・苦手・新しい問題のテーマなど）を使う
      const title = trackActive?.title
        ? `${trackActive.title}${subjLabel && !trackActive.title.includes(subjLabel) ? ` ${subjLabel}` : ''}`
        : kind === SEIRI_BOOK_SESSION_KIND
        ? SEIRI_BOOK_TITLE // 黄色い丸の束は、科目名を足さず本の名前だけ（いつも同じ題＝同じ続きになる）
        : `${REVIEW_TITLE_PREFIX[kind] || '誤答・△✕'}${subjLabel ? ` ${subjLabel}` : ''}`;
      const key = historyKeyOf({ kind: 'review', title });
      // 同じ題の束が組み直されただけ（自己採点で復習対象から外れた等）なら、聞いた印を引き継ぐ
      // （閉じて開き直した直後に同じボタンから始め直した時も、12時間以内の同じ題の記録なら引き継ぐ）
      const prevSame = sess && sess.key === key ? sess
        : loadAudioHistory().find((h) => h.key === key && !h.done && Date.now() - (h.at || 0) < 12 * 3600 * 1000);
      const prevHeard = prevSame ? new Set([...(prevSame.heard || [])]) : new Set();
      sess = { key, title, sessionKind: kind, ids, heard: new Set(ids.filter((id) => prevHeard.has(id))), sig: planSig };
      reviewSessionRef.current = sess;
    } else if (!sess.sig) sess.sig = planSig;
    // 一時停止中でも、⏭・バー・区切りで位置を動かしたら「どこにいるか」だけは残す（聞いた印は付けない）。
    // 以前は再生中だけ書いていたため、止めたまま200問目へ移って閉じると、続きが前の位置に戻っていた。
    const curId = snap.display?.q?.id;
    if (!snap.playing) {
      const pmark = `${sess.key}|${curId}|${sess.heard.size}|${sess.ids.length}`;
      if (curId == null || lastReviewWriteRef.current === pmark) return;
      lastReviewWriteRef.current = pmark;
      writeReviewHistory(sess);
      return;
    }
    // 今の問題の解答（または解説）まで読み進んだら「聞いた」に入れる
    if (curId != null && (snap.phase === PHASES.ANSWER || snap.phase === PHASES.NOTE)) sess.heard.add(String(curId));
    // 表面だけ・裏面だけの読み上げには解答の段が無いので、1件を最後まで読み終えた知らせでも数える
    if (snap.completedId != null && snap.completedSeq !== lastCompletedSeqRef.current) {
      lastCompletedSeqRef.current = snap.completedSeq;
      if (sess.ids.includes(String(snap.completedId))) sess.heard.add(String(snap.completedId));
    }
    // 変わった時だけ書く（読み上げの段が切り替わるたびに大きな履歴を書き直さない）
    const mark = `${sess.key}|${curId}|${sess.heard.size}|${sess.ids.length}`;
    if (lastReviewWriteRef.current === mark) return;
    lastReviewWriteRef.current = mark;
    writeReviewHistory(sess);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.index, snap.playing, snap.phase, snap.completedSeq, audioReady, builtPlan, planSig, mode, source]);
  // 実際に聞いた1問あたりの秒数を覚える（所要時間の目安・「◯分だけ」・3分の2バッファ術の問題数に使う）。
  // 自分で答える・声で答える時は、考えている時間が入るので数えない。続けて読み終えた2問の間だけを測る。
  const [audioPace, setAudioPace] = useState(() => loadAudioPace());
  const paceMarkRef = useRef({ seq: null, at: 0, index: -1 });
  useEffect(() => {
    if (snap.completedId == null || snap.completedSeq == null) return;
    const m = paceMarkRef.current;
    if (m.seq === snap.completedSeq) return;
    const now = Date.now();
    const consecutive = m.seq != null && snap.completedSeq === m.seq + 1 && snap.index === m.index + 1;
    // 2周・箱の段・新しい問題を等速で読む時は、設定の速さと実際の速さが違うので数えない
    const overridden = rec.twoPass || newSlowdownOn || trackActive?.kind === 'box';
    if (consecutive && snap.playing && !outputModeOn && !voiceAnswerOn && !overridden) {
      const next = nextAudioPace(audioPace, (now - m.at) / 1000 / readTimes, (spokenRate < rate ? Math.min(effectiveRateOf(rate), 2) : effectiveRateOf(rate)));
      if (next && next !== audioPace) { setAudioPace(next); saveAudioPace(next); }
    }
    paceMarkRef.current = { seq: snap.completedSeq, at: now, index: snap.index };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.completedSeq]);
  // 下部バーの「💾 ここを保存」用：いま聞いているところを、再生履歴の1件の形で渡す。
  // 通常の読み上げ（科目などを選んで読む／すべて読む）と、誤答・△✕などの束だけが保存できる。
  useEffect(() => {
    setCurrentAudioContext(() => {
      const q = engine.getSnapshot().display?.q;
      const idx = engine.getSnapshot().index || 0;
      if (mode !== 0 || builtPlan.length === 0) return null;
      if (source === 'review') {
        const sess = reviewSessionRef.current;
        if (!sess) return null;
        return {
          kind: 'review', title: sess.title, sessionKind: sess.sessionKind, ids: sess.ids, heard: [...sess.heard],
          index: 0, total: sess.ids.length, label: q?.subject || '', text: q?.question || '', qid: q?.id ?? '',
        };
      }
      if (source !== 'filter' && source !== 'all') return null;
      return {
        subject: source === 'filter' ? filterSubject : '', genre: source === 'filter' ? filterGenre : '',
        keyword: source === 'filter' ? filterKeyword : '', round: source === 'filter' ? filterRound : '',
        index: idx, total: builtPlan.length, label: q?.subject || '', text: q?.question || '', qid: q?.id ?? '',
        // 画面・声と同じ問題番号で保存する（以前は位置で出していて「2 / 124」と、同じ所が1つずれて見えた）
        qNo: engine.getSnapshot().display?.qNo || 0,
        qTotal: builtPlan.reduce((m, b) => Math.max(m, b.display?.qNo || 0), 0),
        target: reviewTarget || null, offset: reviewOffset || 0,
      };
    });
  });
  useEffect(() => () => setCurrentAudioContext(null), []);
  // 束を音声ファイルにする時の中身（端末の読み上げで1つのファイルに書き出す）。
  // いま組まれている束（builtPlan）をそのまま使う＝画面で聞くのと同じ順・同じ読み方・同じ間。
  // 「自分で答える」の待ちはファイルには置けないので、考える間（秒）に置き換える。
  // 音声ファイルの「問題」の数。問題番号を持たない読み方（数値まとめ・比較など）は、案内以外の項目を1つずつ数える
  const trackNoOf = (b, i, useItems) => (useItems ? (TRACK_INFO_KINDS.has(b.display?.kind) ? null : i) : (b.display?.qNo || null));
  const trackCount = (() => {
    const q = builtPlan.reduce((m, b) => Math.max(m, b.display?.qNo || 0), 0);
    return q > 0 ? q : builtPlan.filter((b) => !TRACK_INFO_KINDS.has(b.display?.kind)).length;
  })();
  const makeTrackRequest = () => {
    // 音声ファイル用に読み上げの手順を作り直す（同じ読みの言葉の区別を入れるため。画面で聞く時の手順は変えない）
    let trackPlan;
    trackModeRef.current = true;
    try { trackPlan = buildPlanSteps(); } finally { trackModeRef.current = false; }
    const useItems = !trackPlan.some((b) => b.display?.qNo);
    const qTotal = trackCount;
    if (trackPlan.length === 0 || qTotal === 0) return { error: '読み上げる問題がありません' };
    const segments = [];
    let markers = 0;
    let itemNo = 0;
    trackPlan.forEach((b) => {
      const steps = (b.steps || []).map((st) => (st && st.waitManual ? { ...st, waitManual: undefined, waitGap: st.waitGap || true } : st));
      if (useItems && !TRACK_INFO_KINDS.has(b.display?.kind)) itemNo += 1;
      const no = trackNoOf(b, itemNo, useItems);
      if (no) { segments.push({ m: no }); markers += 1; }
      const { ops, owner } = engine.stepsToBatchOps(steps);
      const info = TRACK_INFO_KINDS.has(b.display?.kind);
      expandBatchOps(ops).forEach((op) => {
        const own = owner[op.src] || {};
        if (op.silenceMs != null) {
          // 考える間は3秒に固定（音声ファイルでは長い無音を作らない）。ほかの短い間はそのまま
          const ms = own.kind === 'gap' ? TRACK_GAP_MS : Math.round(op.silenceMs);
          if (ms > 0) segments.push({ s: Math.min(ms, 120000) });
          return;
        }
        const t = String(op.say || '').trim();
        if (!t) return;
        const seg = { t, r: Number(op.rate) || 1, p: Number(op.pitch) || 1 };
        // 問題番号・案内は単独で作る（束ごとに変わるので、問題の中身と混ぜると使い回せない）
        if (info || steps[own.si]?.qno) seg.solo = true;
        segments.push(seg);
      });
    });
    const d = new Date();
    const theme = source === 'review'
      ? (reviewSessionRef.current?.title || '誤答・△✕')
      : mode > 0
        ? (MODES.find((m) => m.id === mode)?.title || `連結モード${mode}`)
        : (source === 'filter' ? (filterSubject || filterKeyword || filterGenre || '検索の結果') : 'すべて');
    const title = `${d.getMonth() + 1}月${d.getDate()}日_${theme}_${qTotal}問`;
    return { title, segments, total: markers, questions: qTotal };
  };
  // 誤答・△✕の束を最後まで聞き終えた
  useEffect(() => {
    if (!snap.finished || source !== 'review' || mode !== 0) return;
    const sess = reviewSessionRef.current;
    if (!sess) return;
    // 最後の1件の「読み終えた」知らせは、終わりの知らせと同じ描画で届くので、ここで拾う
    if (snap.completedId != null && sess.ids.includes(String(snap.completedId))) sess.heard.add(String(snap.completedId));
    lastCompletedSeqRef.current = snap.completedSeq;
    // 声の「全部できた」で終えた時だけ、残りも聞いたことにする。自然に最後まで来た時は、
    // ⏭で飛ばした問題を「聞いた」にしない（次に開いた時、飛ばした問題だけ流す）。
    if (snap.finishedBy === 'now') sess.ids.forEach((id) => sess.heard.add(id));
    writeReviewHistory(sess, { qid: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.finished]);
  // 並びをそのまま流している間に、本人が科目・件数・並べ方などの条件を変えたら、その条件を効かせる
  // （固定したままだと、選んだ科目や件数チップが何も効かないように見える）。
  const frozenCtxRef = useRef('');
  const reviewCtx = JSON.stringify([filterSubject, filterGenre, filterRound, nagameOnly, excludeNagame, snoozedOnly, excludeSnoozed, shuffleOn, leechFirst, reviewTarget, reviewOffset]);
  useEffect(() => {
    if (!frozenReviewIds) { frozenCtxRef.current = ''; return; }
    if (!frozenCtxRef.current) { frozenCtxRef.current = reviewCtx; return; }
    if (frozenCtxRef.current !== reviewCtx) { frozenCtxRef.current = ''; setFrozenReviewIds(null); }
  }, [reviewCtx, frozenReviewIds]);
  // 誤答・△✕から離れたら、束の記録はそこで区切る（履歴そのものは残る）
  // ※「誤答・△✕だった状態から離れた」時だけ。初回の描画（履歴から開いた直後はまだsourceが
  //   'filter'のまま）で消すと、履歴から組み直した束の記録がその場で消えてしまう。
  const wasReviewRef = useRef(false);
  useEffect(() => {
    const isReview = source === 'review' && mode === 0;
    if (wasReviewRef.current && !isReview) reviewSessionRef.current = null;
    wasReviewRef.current = isReview;
  }, [source, mode]);

  // 「はい」で開いた時だけ、検索カード等を飛ばしてプレーヤーまで自動スクロールする。
  // 保存済みの続きから位置の反映（上の効果）を待ってから行う（1回だけ）。
  // 画面上部の固定ヘッダー（.app-header、position:sticky）の高さぶんは必ず差し引く——
  // 素の scrollIntoView(block:'start') だとヘッダーの裏に隠れてプレーヤー上段
  // （問題番号・今日の目標の行）が見えなくなることを実機で確認したため。
  const playerRef = useRef(null);
  // プレーヤー（またはセレクタで指した要素）まで、固定ヘッダーの下に出るようにスクロールする。
  // 「間違えた問題を読み上げる」などを押しても画面が先頭のままで、▶まで自分で探す必要があった。
  function scrollToEl(el) {
    if (!el) return;
    const headerH = document.querySelector('.app-header')?.getBoundingClientRect().height || 0;
    const top = el.getBoundingClientRect().top + window.scrollY - headerH - 8;
    window.scrollTo({ top: Math.max(0, top), behavior: scrollBehavior() });
  }
  function scrollToPlayer() {
    setTimeout(() => scrollToEl(playerRef.current), 250);
  }
  // #11：プレーヤー領域のスワイプ操作（左へスワイプ＝次へ・右へスワイプ＝前へ）。
  // 縦方向の移動（ページスクロール）の方が大きい時は無視し、画面スクロールの邪魔をしない。
  const swipeStartRef = useRef(null);
  const onPlayerTouchStart = (e) => {
    if (!swipeNavOn) return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    // 問題番号バー・ボタンの上で指を動かした時はスワイプにしない（バーを横へドラッグすると
    // 「スワイプで次へ」まで同時に起きて、飛んだ先からさらに1問ずれていた）
    if (e.target && e.target.closest && e.target.closest('.player-seek-wrap, .player-controls, input, button')) {
      swipeStartRef.current = null;
      return;
    }
    swipeStartRef.current = { x: t.clientX, y: t.clientY };
  };
  const onPlayerTouchEnd = (e) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!swipeNavOn) return;
    const t = e.changedTouches && e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    // 派生#11：スワイプ後に「◯問目に移動しました」と一言トースト（移動したこと自体のフィードバック）。
    if (dx < 0) {
      if (index < total - 1) { skip(1); onToast?.(`${posLabel(index + 2)}へ移動しました`); }
    } else if (index > 0) {
      skip(-1);
      onToast?.(`${posLabel(index)}へ移動しました`);
    }
  };
  useEffect(() => {
    if (!cameFromResumeRef.current || !audioReady || builtPlan.length === 0) return;
    cameFromResumeRef.current = false;
    const t = setTimeout(() => {
      const el = playerRef.current;
      if (!el) return;
      const headerH = document.querySelector('.app-header')?.getBoundingClientRect().height || 0;
      const top = el.getBoundingClientRect().top + window.scrollY - headerH - 8;
      window.scrollTo({ top: Math.max(0, top), behavior: scrollBehavior() });
    }, 50);
    return () => clearTimeout(t);
  }, [audioReady, builtPlan.length, jumpNonce]);

  // 再生位置を1問ごとに保存（続きから用）。読み込み完了後のみ。
  // 二重記録防止の対象id（gradedIdsRef）も一緒に保存する——保存しないと、閉じて「続きから」
  // 再開した時にガードが空に戻り、閉じる前に自己採点済みだった問題を二重記録できてしまう
  // （Session.jsxのsession.recordedIdsはセッション自体に保存されるため、この問題が無い）。
  useEffect(() => {
    if (!audioReady || !planSig) return;
    const prog = {
      sig: planSig,
      index: snap.index || 0,
      at: Date.now(),
      graded: [...gradedIdsRef.current],
      total: builtPlan.length,
      // アプリ起動時の「前回の続きから」ダイアログ（App.jsx）向け：科目/ジャンル/キーワード/回の
      // 検索結果読み上げ（source==='filter'）の時だけ、同じ絞り込みを再現できるように持つ。
      // 連結学習モード・間違えた問題・キーワード単位の読み上げ等は対象外（再現が複雑になるため）。
      subject: source === 'filter' ? (filterSubject || null) : null,
      genre: source === 'filter' ? (filterGenre || null) : null,
      keyword: source === 'filter' ? (filterKeyword || null) : null,
      round: source === 'filter' ? (filterRound || null) : null,
      // 聞いていた問題（並びが変わっても同じ問題から続けるため）と、読み方の全部（2026-11-27）
      itemKey: engine.itemKey(builtPlan[snap.index || 0]) || '',
      ...(RESTORABLE_SOURCES.includes(source) && !customReviewIds ? {
        st: {
          source, mode, selectedKeyword, chain, summary, flashcard, shuffleOn, newOnly, progressAnnounceOn,
          subject: filterSubject || '', genre: filterGenre || '', keyword: filterKeyword || '', round: filterRound || '',
          reviewTarget: reviewTarget || null, reviewOffset: reviewOffset || 0,
          modeLabel: mode > 0 ? (MODES.find((x) => x.id === mode)?.title || '') : '',
          selectedKeywordLabel: source === 'keyword' ? (selectedKeyword || '') : '',
        },
      } : {}),
      // 誤答・△✕の束：閉じて開き直した時・前回の続きからダイアログで同じ束へ戻るための目印
      ...(source === 'review' && mode === 0 && reviewSessionRef.current ? {
        reviewKey: reviewSessionRef.current.key,
        reviewTitle: reviewSessionRef.current.title,
        reviewRemaining: Math.max(0, reviewSessionRef.current.ids.length - reviewSessionRef.current.heard.size),
      } : {}),
    };
    saveAudioProgressSync(prog); // 閉じる直前でも残るよう、同期で先に書く
    storage.saveAudioProgress(prog);
    // 自己採点した直後にも書く（以前は次の問題へ進むまで書かず、採点してすぐ閉じると二重記録防止が消えていた）
  }, [snap.index, planSig, audioReady, builtPlan.length, source, filterSubject, filterGenre, filterKeyword, filterRound, sessionGradedCount, mode, selectedKeyword, chain, summary, flashcard, shuffleOn, newOnly, progressAnnounceOn, reviewTarget, reviewOffset]);

  // 設定画面で変えた速度・間をこの画面にも反映する。再生中は画面を閉じても残るので、
  // 以前は設定画面で変えても、ここで▶を押した瞬間に古い値で設定を書き戻していた。
  useEffect(() => { const v = clampSpeechRate(settings.speechRate); if (v && v !== rateRef.current) setRate(v); }, [settings.speechRate]);
  useEffect(() => { if (Number.isFinite(settings.gapSeconds)) setGap(settings.gapSeconds); }, [settings.gapSeconds]);
  useEffect(() => { if (Number.isFinite(settings.nextGapSeconds)) setNextGap(settings.nextGapSeconds); }, [settings.nextGapSeconds]);
  // 再生設定をエンジンへ反映（再生中でも即時）
  useEffect(() => { engine.configure({ rate: effectiveRateOf(rate) }); }, [rate]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { engine.configure({ gapSeconds: gap }); }, [gap]);
  useEffect(() => { engine.configure({ nextGapSeconds: nextGap }); }, [nextGap]);
  useEffect(() => { engine.configure({ loop }); }, [loop]);
  useEffect(() => { engine.configure({ gapFollowRate: !!settings.audioGapFollowRate }); }, [settings.audioGapFollowRate]);
  // 👂 耳の疲労対策（#29）：30分再生したら音量を少し下げる提案に使う音量（既定100%）。
  useEffect(() => { engine.configure({ volume: ttsVolume }); }, [ttsVolume]);
  // 🔋 Wake Lock（画面点灯の維持）をオフにできる設定（バッテリーを気にする人向け）
  useEffect(() => { engine.configure({ wakeLockEnabled: settings.audioWakeLockOff !== true }); }, [settings.audioWakeLockOff]);
  useEffect(() => { engine.configure({ voice: selectedVoice(), pitch: settings.speechPitch || 1 }); }, [voices, settings.voiceURI, settings.speechPitch]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    engine.configure({ cloneVoice: cloneActive ? { apiKey: voiceCloneApiKey, voiceId: voiceClone.voiceId } : null });
  }, [cloneActive, voiceCloneApiKey, voiceClone.voiceId]);

  useEffect(() => {
    loadVoices().then((vs) => setVoices(vs.filter((v) => v.lang && v.lang.startsWith('ja'))));
    // ※ 画面を離れても再生を続けるため、アンマウント時に停止しない（エンジンが保持）。
  }, []);

  // 「間違えた問題」から音声で復習：復習セットに切り替える（「今日のおすすめ」バナーからも使う）
  const startReviewSource = () => {
    engine.stop('switch');
    setFilterSubject('');
    setFilterGenre('');
    setFilterKeyword('');
    // 回も外す（以前は外し忘れていて、前に選んだ回だけが残り、誤答・△✕がその回の分しか流れなかった）
    setFilterRound('');
    setMode(0);
    setSource('review');
    setCustomReviewIds(null);
    setReviewOffsetPersist(0);
    requeuedRef.current = false;
    setSessionGradedCount(0);
    setSessionWrong([]);
    setSessionWrongKinds({});
    setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    audioSessionKindRef.current = null;
    quickMinuteActiveRef.current = null;
    scrollToPlayer();
  };
  useEffect(() => {
    if (!reviewPreset) return;
    handoffRef.current = true;
    startReviewSource();
    if (typeof reviewPreset === 'object' && reviewPreset.mockDay) {
      onConsumePreset?.();
      startMockDayAudio(reviewPreset.mockDay);
      return;
    }
    const ids = typeof reviewPreset === 'object' && reviewPreset.ids ? reviewPreset.ids : null;
    if (ids) setCustomReviewIds(ids);
    onConsumePreset?.();
  }, [reviewPreset]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = snap.total || builtPlan.length;
  const index = snap.index;
  // 別の束を読み込んだら「1問だけリピート」は切る（新しい束の1問目をくり返し続けないように）
  const repeatSigRef = useRef(snap.planSig);
  useEffect(() => {
    if (repeatSigRef.current === snap.planSig) return;
    repeatSigRef.current = snap.planSig;
    if (repeatOne) { setRepeatOne(false); onToast?.('別の問題の束に切り替えたので、1問だけリピートを切りました'); }
    if (repeatRange) { setRepeatRange(null); onToast?.('別の問題の束に切り替えたので、範囲のくり返しを切りました'); }
  }, [snap.planSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const phase = snap.phase;
  const currentItem = snap.display || builtPlan[index]?.display || builtPlan[0]?.display || null;
  const current = currentItem?.q;
  // 自信の度合いは問題ごとに選び直す（答えを選ばずに解答を見た時、「勘」が次の問題に残っていた）
  const currentIdForConf = current?.id;
  useEffect(() => { setAnswerConf('sure'); }, [currentIdForConf]);
  // 「今日の調子」がしんどい日は目標を自動で軽くする（Review.jsxと同じ考え方）
  const effectiveGoal = goal > 0 && mood === 'tired' ? Math.max(5, Math.round(goal * 0.5)) : goal;
  const curTags = current ? effectiveTags(current, links) : [];
  // 画面に出す四択の選択肢（声と同じ順）。通常の問題と「選択肢読み上げ→解答」だけ（穴埋めは答えが見えるので出さない）。
  // 並べ替えるのは、声でも並べ替えて読んでいる時だけ（読まない時は収録どおりの番号で「正解は◯番」と読むため）。
  const shownChoices = (() => {
    if (!isFourChoice(current) || !currentItem) return null;
    if (currentItem.kind === 'choices') return shuffledChoicesFor(current);
    if (currentItem.kind !== 'question') return null;
    // 問題文を省略する高速読みは収録どおりの番号で読む（buildStepsRaw の skipQuestionText と同じ条件）
    if (readChoices && !pureRecallOn && !skipQuestionText) return shuffledChoicesFor(current);
    return { choices: current.choices, answerIdx: current.answer };
  })();
  // A10：問題が切り替わったら、前の問題の「誤答理由をその場で選ぶ」チップを消す
  useEffect(() => { setJustGradedWrongId(null); }, [current?.id]);

  // 今日の目標（問題数）に達したら1回だけ知らせる
  // 以前は「いま何番目にいるか」で数えていたため、問題番号バーで後ろへ飛ぶ・続きから再開するだけで
  // 聞いていないのに「達成」になり、また「声で知らせる」と書いてあるのにトーストだけだった。
  // 最後まで読み終えた問題の数（このセッション内・同じ問題は1回）で数え、達成したら声でも知らせる。
  // 最後まで読み終えた問題（自己採点を前の問題へ付ける判定に使う）
  const lastCompletedRef = useRef(null);
  useEffect(() => {
    if (snap.completedId == null) return;
    lastCompletedRef.current = { id: snap.completedId, at: Date.now() };
  }, [snap.completedSeq]); // eslint-disable-line react-hooks/exhaustive-deps
  const goalHeardRef = useRef({ sig: null, seq: null, ids: new Set() });
  const [goalHeardCount, setGoalHeardCount] = useState(0);
  useEffect(() => {
    const g = goalHeardRef.current;
    if (g.sig !== snap.planSig) {
      goalHeardRef.current = { sig: snap.planSig, seq: snap.completedSeq, ids: new Set() };
      setGoalHeardCount(0);
      return;
    }
    if (snap.completedId == null || snap.completedSeq === g.seq) return;
    g.seq = snap.completedSeq;
    if (!g.ids.has(snap.completedId)) { g.ids.add(snap.completedId); setGoalHeardCount(g.ids.size); }
  }, [snap.completedSeq, snap.planSig]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!effectiveGoal) { goalNotifiedRef.current = false; return; }
    if (goalHeardCount >= effectiveGoal) {
      if (!goalNotifiedRef.current) {
        goalNotifiedRef.current = true;
        const msg = `今日の目標、${effectiveGoal}問を達成しました。`;
        onToast?.(`🎯 今日の目標（${effectiveGoal}問）を達成しました！`);
        speak(msg, { rate, pitch: settings.speechPitch || 1, voice: selectedVoice() }).catch(() => {});
      }
    } else {
      goalNotifiedRef.current = false;
    }
  }, [goalHeardCount, effectiveGoal]); // eslint-disable-line react-hooks/exhaustive-deps

  // 件数チップ・まだ解いていない問題チップが対象にしている「束」の件数（なければnull＝すべて）
  const batchTarget = (source === 'review' || (source === 'filter' && newOnly)) ? reviewTarget : null;
  // マスター到達件数の読み上げ（新規）：セッション開始時点のマスター済み累計を覚えておく
  const masteredAtStartRef = useRef(null);
  // A5：周回速度ログ（音声版）の所要時間計測の開始時刻
  const audioSessionStartRef = useRef(null);
  const togglePlay = () => {
    if (!playing) {
      // 🎧 イヤホン接続時だけ自動再生する設定がONの時、確認できていなければ止める
      // 改善案i3：確認済みはその日のうちだけ覚えておく（毎回チェックしなくてよいように）。
      if (headphoneOnly && headphoneHint !== true && settings.audioHeadphoneConfirmedDate !== dateKey()) {
        onToast?.('🎧 イヤホンの接続を確認できませんでした。イヤホンをつないでから、下の「イヤホンを付けています」にチェックしてください。');
        return;
      }
      // 何も選ばずに▶を押すと、全収録問題（3000問超・セット1/56）を収録順に読み始めていた。
      // 最初の1回としては多すぎるので、まず60問（1セット）にする。「すべて」を自分で選んだ時はそのまま。
      if (!snap.started && mode === 0 && source === 'all' && !filterActive && reviewTarget == null
        && !explicitAllRef.current && total > AUTO_FIRST_TARGET) {
        setReviewOffsetPersist(0);
        setReviewTarget(AUTO_FIRST_TARGET);
        autoTargetRef.current = true;
        onToast?.(`まず${AUTO_FIRST_TARGET}問から始めます（全部は件数の「すべて」で）`);
        requestAutoPlay();
        return;
      }
      updateSettings({ speechRate: rate, gapSeconds: gap, nextGapSeconds: nextGap });
      engine.configure({ rate: effectiveRateOf(rate), gapSeconds: gap, nextGapSeconds: nextGap, loop, voice: selectedVoice(), pitch: settings.speechPitch || 1 });
      engine.setSleep(sleepMin);
      // ※ ここで60問区切りの印（breakNotifiedRef）を戻さない。戻すと、休憩バナーの「すぐ続ける」で
      //   再生した瞬間に同じ位置でもう一度休憩に入り、何を押しても続きが流れなかった（実際のバグ）。
      // A5：周回速度ログ（音声版）の所要時間計測用。最初の再生の時刻を覚える
      // （一時停止・再開を挟んでも、最初に再生した時刻からの経過時間として記録する＝
      //   学習10・60・300・900のsession.startedAtと同じ考え方）。
      if (!snap.started) audioSessionStartRef.current = Date.now();
      // 実施ログ（#19）：件数チップを使っている束の、最初の再生だけを「開始」として記録する
      if (!snap.started && (source === 'review' || (source === 'filter' && newOnly)) && total > 0) {
        masteredAtStartRef.current = masteredCount;
        recordAudioReviewStart({
          target: batchTarget, subject: filterSubject || null,
          genre: filterGenre || null, round: filterRound || null, n: engine.getPlanDisplays().filter((d) => d?.q).length || total,
        }).then(setAudioLog);
      }
    }
    engine.toggle();
  };
  togglePlayRef.current = togglePlay;
  const skip = (delta) => engine.skip(delta);
  // 問題番号バー（スクラバー）：ドラッグ中は見た目だけ動かし（音声の飛び先を連打しない）、
  // 指を離した/クリックが確定した時だけ実際にジャンプする（engine.seekTo）。
  const [seekPreview, setSeekPreview] = useState(null);
  // 指を離した時に pointerup・mouseup・touchend が続けて来るので、最新の値を ref で持ち、
  // 1回だけ飛ぶ（state の値だと同じ描画の中で2回目にも古い値が見え、2回飛び直していた）
  const seekPreviewRef = useRef(null);
  const previewSeek = (v) => { seekPreviewRef.current = v; setSeekPreview(v); };
  const commitSeek = () => {
    const v = seekPreviewRef.current;
    seekPreviewRef.current = null;
    setSeekPreview(null);
    if (v == null) return;
    if (v - 1 !== engine.getSnapshot().index) engine.seekTo(v - 1);
  };
  // 問題番号バーの6等分の区切り（赤い点）。両端（1問目・最後）は点を描かないが、◀▶の行き先には含める。
  const seekMarks = useMemo(() => {
    const t = snap.total || builtPlan.length;
    if (!(t > 2)) return [];
    const seen = new Set([1, t]);
    const out = [];
    for (let k = 1; k <= 5; k++) {
      const n = 1 + Math.round(((t - 1) * k) / 6);
      if (seen.has(n)) continue;
      seen.add(n);
      out.push({ n, ratio: (n - 1) / (t - 1) });
    }
    return out;
  }, [snap.total, builtPlan.length]);
  // 問題番号（声の「◯問目」と同じ数字）。位置は1始まり。テーマの案内などの項目は番号を持たない。
  // エンジンが実際に読んでいる束から引く（△✕の再登場などで画面の束と並びが違う時があるため）
  const qNoAt = (pos) => { const d = engine.getPlanDisplays()[pos - 1]; return d && d.qNo ? d.qNo : null; };
  const qTotal = builtPlan.reduce((m, b) => Math.max(m, b.display?.qNo || 0), 0);
  // トーストなどで使う「◯問目」（番号を持たない案内の項目は位置で）
  // 問題番号 a〜b を、束の中の位置（from〜to）に直す。2周などで同じ番号が2回出る時は、
  // 今いる周（今の位置から前へたどって最初に a が出る所）を使う。見つからなければ最初の a。
  const rangeToPositions = (a, b) => {
    const ds = engine.getPlanDisplays();
    const starts = [];
    ds.forEach((d, i) => { if (d?.qNo === a) starts.push(i); });
    if (!starts.length) return null;
    const cur = engine.getSnapshot().index;
    let from = starts[0];
    for (const st of starts) if (st <= cur) from = st;
    let to = from;
    for (let i = from + 1; i < ds.length; i++) {
      const n = ds[i]?.qNo;
      if (n == null) continue; // 案内の項目は範囲の中に含めてよい
      if (n < a || n > b) break; // 次の周へ入った・範囲を過ぎた
      to = i;
    }
    return { from, to };
  };
  const startRangeRepeat = () => {
    const a = Math.floor(Number(rangeFrom)); const b = Math.floor(Number(rangeTo));
    if (!(a >= 1) || !(b >= 1) || a > qTotal || b > qTotal) { onToast?.(`問題番号は1〜${qTotal}で選んでください`); return; }
    if (a > b) { onToast?.('「から」の番号は「まで」の番号以下にしてください'); return; }
    const pos = rangeToPositions(a, b);
    if (!pos) { onToast?.(`${a}問目が見つかりませんでした`); return; }
    setRepeatOne(false);
    setRepeatRange({ a, b, ...pos });
    const cur = engine.getSnapshot().index;
    if (cur < pos.from || cur > pos.to) engine.seekTo(pos.from);
    onToast?.(`🔁 ${a}問目〜${b}問目を、切るまでくり返します`);
  };
  const stopRangeRepeat = () => { setRepeatRange(null); onToast?.('範囲のくり返しを切りました。ふつうに次へ進みます'); };
  const posLabel = (pos) => (qNoAt(pos) ? `${qNoAt(pos)}問目` : `${pos} / ${snap.total || builtPlan.length} `);
  // ◀▶の行き先（1始まりの問題番号）。今いる問題より前／後ろの区切りのうち、いちばん近いもの
  const markTarget = (dir) => {
    const t = snap.total || builtPlan.length;
    if (!(t > 1)) return null;
    const cur = (snap.index || 0) + 1;
    const pts = [1, ...seekMarks.map((m) => m.n), t];
    if (dir < 0) { const c = pts.filter((p) => p < cur); return c.length ? c[c.length - 1] : null; }
    const c = pts.filter((p) => p > cur); return c.length ? c[0] : null;
  };
  const jumpMark = (dir) => {
    const n = markTarget(dir);
    if (n == null) return;
    engine.seekTo(n - 1);
    onToast?.(`${dir < 0 ? '◀' : '▶'} ${qNoAt(n) ? `${qNoAt(n)}問目` : `${n} / ${snap.total || builtPlan.length}`}へ移動しました`);
  };
  const resetToStart = () => {
    engine.resetToStart();
    storage.clearAudioProgress();
    clearAudioProgressSync();
    // 誤答・△✕の束を最初からにした時は「聞いた」印も外す（外さないと、次に開いた時に
    // まだ聞いていない問題だけ流され、最初からにならなかった）
    if (source === 'review' && reviewSessionRef.current) {
      reviewSessionRef.current.heard = new Set();
      writeReviewHistory(reviewSessionRef.current);
    }
    resumeAudioRef.current = null;
    gradedIdsRef.current = new Set();
    setConfirmAudioReset(false);
  };
  // プラン構造を変える操作は停止（署名が変わればエンジンが先頭から読み直す）
  const rebuildStop = () => engine.stop('switch');

  // 再生スタイル（聞くだけ／自分で答える）の切り替え。聞いている位置は保つ（署名に入れていない）。
  // 今読んでいる問題は前の読み方のまま進むので、次の問題から切り替わることを伝える。
  // 「自分で答える」で答えを待っている最中に「聞くだけ」へ戻した時は、待ちを解いて正解へ進める
  // （解答を見るボタンが消えて、止まったままになるのを防ぐ）。
  const changeOutputMode = (on) => {
    if (on === outputModeOn) return;
    setOutputModeOn(on);
    const sn = engine.getSnapshot();
    if (!on && sn.waitingManual) engine.resumeManual();
    if (sn.started) onToast?.(on ? '✋ 次の問題から、自分で答えてから正解を聞く形になります' : '📻 次の問題から、聞くだけ（自動で正解へ進む）になります');
  };

  // 60問区切りで自動的にひと休み（Session.jsxの60問区切りの休憩と同じ考え方、#12）。
  // 件数チップを使っていない「すべて」でも、長時間になりがちなので同じく60問ごとに休憩を挟む
  // （改善案i5。以前は件数チップを使っている時だけだった）。
  const BREAK_EVERY = 60;
  useEffect(() => {
    if (!playing) return;
    if (!(source === 'review' || (source === 'filter' && newOnly))) return;
    // 60問を「聞き終えた」ところ（61問目に入った瞬間）で休む。以前は60問目に入った瞬間に止めていて、
    // 60問目そのものが読まれないまま休憩になっていた。同じ区切りでは1回しか休まない。
    // 数えるのは問題だけ（「残り◯問です」の知らせを挟んでいると、以前は54問で休憩に入っていた）
    const displays = engine.getPlanDisplays();
    if (!displays[index] || ['progress', 'intro', 'passNote', 'blockNote'].includes(displays[index].kind)) return;
    const isItem = (d) => d && !d.block2 && !['progress', 'intro', 'passNote', 'blockNote'].includes(d.kind);
    const qTotal = displays.filter(isItem).length;
    const qDone = displays.slice(0, index).filter(isItem).length;
    // 60問の区切りで止めるのは、自分で「60問ごとに休む」を選んだ時だけ（2026-12-08から既定は止めない）。
    // 画面を消して長く聞いていると、区切りの休憩が「途中で止まった」としか分からなかった（300問で4回止まっていた）。
    if (settings.audioBreakEvery60 !== true) return;
    if (qTotal > BREAK_EVERY && qDone > 0 && qDone % BREAK_EVERY === 0 && breakNotifiedRef.current !== index) {
      breakNotifiedRef.current = index;
      engine.stop('break60');
      setBreakReason('count');
      setBreakPending(true);
    }
  }, [index, playing, total, source, newOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  // 盲目の受験生からの改善提案#25・#29：実際に再生していた累積時間（一時停止・休憩中は
  // 数えない）を1つのrefで持ち、「5分ごとに休憩を提案」「30分で耳を休める提案」の
  // 両方の判定に使う（新しい時計の仕組みを増やさず、既存のbreakPendingバナーに相乗りする）。
  const playingAccumRef = useRef(0);
  const playingSinceRef = useRef(null);
  const [timeBreakOn, setTimeBreakOn] = useState(false); // #25 既定オフ（5分ごと）
  const [earRestOn, setEarRestOn] = useState(false); // #29 既定オフ（30分で耳を休める）
  const timeBreakNotifiedAtRef = useRef(0);
  const earRestNotifiedRef = useRef(false);
  useEffect(() => {
    if (playing) playingSinceRef.current = Date.now();
    else if (playingSinceRef.current) {
      playingAccumRef.current += Date.now() - playingSinceRef.current;
      playingSinceRef.current = null;
    }
  }, [playing]);
  useEffect(() => {
    if (!playing || breakPending) return;
    if (!timeBreakOn && !earRestOn) return;
    const id = setInterval(() => {
      const elapsed = playingAccumRef.current + (playingSinceRef.current ? Date.now() - playingSinceRef.current : 0);
      if (timeBreakOn && elapsed - timeBreakNotifiedAtRef.current >= 5 * 60 * 1000) {
        timeBreakNotifiedAtRef.current = elapsed;
        engine.stop('break5');
        setBreakReason('time');
        setBreakPending(true);
        return;
      }
      if (earRestOn && !earRestNotifiedRef.current && elapsed >= 30 * 60 * 1000) {
        earRestNotifiedRef.current = true;
        engine.stop('ear');
        setBreakReason('ear');
        setBreakPending(true);
      }
    }, 5000);
    return () => clearInterval(id);
  }, [playing, breakPending, timeBreakOn, earRestOn]);
  // #43：次のセットまでの小休止を選べる（続ける／1分／5分／ここで終了する）。
  // delayMinが無ければ即座に続け、あればその分だけ待ってから自動で再生を再開する。
  // 休憩で止めた時は声でも知らせる。以前は画面の案内だけで、画面を消して聞いていると
  // 「途中で止まった」としか分からなかった。
  const breakSpokenRef = useRef(false);
  useEffect(() => {
    if (!breakPending) { breakSpokenRef.current = false; return; }
    if (breakSpokenRef.current) return;
    breakSpokenRef.current = true;
    const head = breakReason === 'time' ? '5分たちました。'
      : breakReason === 'ear' ? '30分聞きました。耳を休めましょう。'
        : `${BREAK_EVERY}問聞きました。`;
    speak(`${head}ここでひと休みします。続けるときは、再生を押してください。`, { rate, voice: selectedVoice() }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [breakPending]);
  const resumeFromBreak = (delayMin) => {
    setBreakPending(false);
    if (breakTimerRef.current) { clearTimeout(breakTimerRef.current); breakTimerRef.current = null; }
    // 派生#43：予約していた自動再開（まだ鳴っていない分）があれば、ここで必ず見張りフラグを下ろす
    // （すぐ続ける／ここで終了する、のどちらでも「待っていない」状態に戻すため）。
    clearBreakResumePending().catch(() => {});
    if (!delayMin) { togglePlay(); return; }
    onToast?.(`✋ ${delayMin}分後に自動で再生を再開します`);
    setBreakResumePending(delayMin).catch(() => {});
    breakTimerRef.current = setTimeout(() => {
      breakTimerRef.current = null;
      clearBreakResumePending().catch(() => {});
      // 待っている間にユーザーが自分で▶を押して先に再開しているかもしれない。
      // ここで無条件にtogglePlay()を呼ぶと、そのtogglePlay自身は「予約した時点」の
      // 古いplaying値（false）を閉じ込めたクロージャのため、実際にはもう再生中なのに
      // 「止まっている」と誤認してengine.toggle()を呼び、結果として逆に止めてしまう
      // （実装時に気づいて修正）。実際のエンジンの今の状態を直接見て、まだ本当に
      // 止まっている時だけ再開する。
      if (!engine.getSnapshot().playing) togglePlay();
    }, delayMin * 60000);
  };
  // 休憩中に自分で▶（本体・下部バー・イヤホン）を押して再開した時は、休憩の案内と自動再開の予約を片付ける。
  // 以前は案内が出たまま残り、そのあいだ「5分ごとの休憩」の見張りも止まったままだった。
  // また予約が残ると、あとで自分で止めた時に予約の時刻が来て勝手に再生が始まっていた。
  useEffect(() => {
    // 実際のエンジンの状態で見る（同じ描画で60問区切りの休憩が止めた直後に、案内を消してしまわないように）
    if (!playing || !engine.getSnapshot().playing) return;
    if (breakPending) setBreakPending(false);
    if (breakTimerRef.current) {
      clearTimeout(breakTimerRef.current);
      breakTimerRef.current = null;
      clearBreakResumePending().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  // 派生#43：予約した自動再開が実際に発火する前にアプリが閉じられた／再読み込みされた場合
  // （非ジェスチャー文脈からの自動再開が本当に鳴ったかは分からないため）、次に開いた時に
  // 黙らず一言添える。正常に発火した時は上のclearBreakResumePending()で必ず消えるので、
  // ここで見つかるのは「発火しなかった（かもしれない）」場合だけ。
  useEffect(() => {
    loadBreakResumePending().then((p) => {
      if (!p) return;
      clearBreakResumePending().catch(() => {});
      onToast?.('⏸ 前回、休憩後の自動再開が完了しなかったかもしれません。必要なら▶を押して再生を続けてください');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // B3・B4：GAPに入った時刻を覚える（答えるまでの反応時間の計測開始点）。
  useEffect(() => {
    // 2回目の考える間では測り直さない（答えるまでの時間は1回目で測る）
    if (phase === PHASES.GAP && prevPhaseForLatencyRef.current !== PHASES.GAP && (snap.pass || 1) !== 2) gapEnteredAtRef.current = Date.now();
    prevPhaseForLatencyRef.current = phase;
  }, [phase]);
  // 🔔 考える時間（間）の前後に短い合図音（#8）
  const prevPhaseForBeepRef = useRef(null);
  useEffect(() => {
    if (beepOn) {
      if (phase === PHASES.GAP && prevPhaseForBeepRef.current !== PHASES.GAP) beep(1, 660, 55);
      if (phase === PHASES.ANSWER && prevPhaseForBeepRef.current === PHASES.GAP) beep(1, 990, 55);
    }
    prevPhaseForBeepRef.current = phase;
  }, [phase, beepOn]);

  // 📳 次の問題に進むたびに軽く振動（#21。Android系のブラウザのみ対応）
  useEffect(() => {
    if (vibrateTickOn && playing) vibrate([35]);
  }, [index, vibrateTickOn, playing]);

  // 🎙️ 声で自己採点・操作（#9・#22）。正解・解説の読み上げが終わったタイミングで一度だけ聞き取る。
  // 「全部できた」（新規#9）は残りをまとめて○にしてそこで終える。
  useEffect(() => {
    if (!voiceControlOn || !current || phase !== PHASES.ANSWER) return;
    // 2回続けて読む時は、2回目の答えのあとに1度だけ聞く（1回目でも聞くと同じ問題で2回聞き取りが始まる）
    if (readTimes === 2 && currentItem && !REPEAT_SKIP_KINDS.includes(currentItem.kind) && (snap.pass || 1) !== 2) return;
    // 盲目の受験生からの改善提案#4：既存の合図音（beepOn、フェーズ切り替え用）とは別に、
    // 「今、聞いている最中」であることをはっきり伝える専用の合図音（高い二連音）を鳴らす。
    // 声コマンド自体が明示的なオプトインの機能なので、この合図はbeepOnの設定に関わらず鳴らす。
    beep(2, 1320, 60);
    const handle = listenOnce({
      onResult: (text) => {
        const cmd = parseVoiceCommand(text, voiceCommandWords);
        if (!cmd) return;
        if (cmd.type === 'grade') gradeCurrent(cmd.kind);
        else if (cmd.type === 'nav' && cmd.kind === 'next') skip(1);
        else if (cmd.type === 'nav' && cmd.kind === 'prev') skip(-1);
        else if (cmd.type === 'nav' && cmd.kind === 'stop') engine.stop('voice');
        else if (cmd.type === 'nav' && cmd.kind === 'allDone') gradeRestAsMaru();
        // 盲目の受験生からの改善提案#9：声で詳細設定アコーディオンを開く。
        else if (cmd.type === 'nav' && cmd.kind === 'openSettings') { setDetailSettingsOpen(true); onToast?.('🔧 詳細設定を開きました'); }
        // 盲目の受験生からの改善提案#7：「◯問目へ」で問題番号バーと同じ絶対位置ジャンプ。
        // 範囲外の番号（例：全123問で「500問目へ」）は最後へ寄せ、実際に移った番号を知らせる
        else if (cmd.type === 'seek') {
          // 「残り◯問です」の知らせの項目は数えない（以前は知らせを挟んでいると、その数だけ手前の問題へ着いていた）
          // 画面・声の「◯問目」（問題番号）と同じ数字で移る。2周目を聞いている時は2周目の中で探し、
          // 再登場（同じ問題をもう一度）の項目には着かない
          const ds = engine.getPlanDisplays();
          const maxNo = ds.reduce((m, d) => Math.max(m, (d && d.qNo) || 0), 0);
          if (maxNo) {
            const n = Math.max(1, Math.min(maxNo, cmd.n));
            const curPass = ds[engine.getSnapshot().index]?.pass || 1;
            let at = ds.findIndex((d) => d && d.qNo === n && !d.reappear && (d.pass || 1) === curPass && !!d.block2 === !!ds[engine.getSnapshot().index]?.block2);
            if (at < 0) at = ds.findIndex((d) => d && d.qNo === n);
            engine.seekTo(at);
            onToast?.(n !== cmd.n ? `${cmd.n}問目はないため、${n}問目（全${maxNo}問）へ移動しました` : `${n}問目（全${maxNo}問）へ移動しました`);
          } else {
            const qIdx = ds.map((d, i) => (d && !d.block2 && !['progress', 'intro', 'passNote', 'blockNote'].includes(d.kind) ? i : -1)).filter((i) => i >= 0);
            const qt = qIdx.length || total;
            const n = Math.max(1, Math.min(qt, cmd.n));
            engine.seekTo(qIdx.length ? qIdx[n - 1] : n - 1);
            onToast?.(n !== cmd.n ? `${cmd.n}問目はないため、${n} / ${qt}問目へ移動しました` : `${n} / ${qt}問目へ移動しました`);
          }
        }
        // M25：「もう一度言う」。skip(0)は現在位置を変えずに止めて読み直すだけなので、
        // 新しい読み直しの仕組みは作らずそのまま再利用する。
        else if (cmd.type === 'nav' && cmd.kind === 'replay') { skip(0); onToast?.('🔁 もう一度読み上げます'); }
      },
      onError: (e) => noteNoSpeech(e),
    });
    return () => handle?.stop?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, voiceControlOn, current?.id, snap.pass, readTimes]);

  // C5〜C7：声で解答モード。GAP（考え中）に入った瞬間に一度だけ聞き取り、正解語と突き合わせる。
  // 一致した時だけ自動で○（かつ一言「正解です」と読む）。聞き取れない・一致しない時は
  // 自動で✕にはせず、黙って通常の答え合わせ（waitManualの解除＝resumeManual）へ進める
  // （false negativeの誤判定による不公平な自動✕を避けるための、意図的な非対称設計）。
  useEffect(() => {
    if (!voiceAnswerOn || !current || phase !== PHASES.GAP || currentItem?.kind !== 'question') return;
    if ((snap.pass || 1) === 2) return; // 2回目は聞いて確かめるだけ
    // エンジンが実際に答えを待ち始めてから聞く（「答えは？思い出してみよう」を読んでいる間に聞き始めると、
    // 自分の読み上げを拾ったり、待ち始める前に結果が出て解除が空振りし止まったままになっていた）
    if (!snap.waitingManual) return;
    // 音声認識に対応していない端末・ブラウザでは、聞き取りを待ち続けて止まってしまわないよう
    // すぐに通常の答え合わせへ進める（行き止まりにしない）。
    if (!isVoiceCommandSupported()) { engine.resumeManual(); return; }
    let stopped = false;
    let activeHandle = null;
    const q = current;
    const isOx = q.type === 'ox';
    // ○×問題は「まる／ばつ」で答える。以前は正解語の代わりにキーワードと突き合わせていたため、
    // 正しく「まる」と言っても必ず不一致になり、「あとで調べる」にまで登録されていた。
    const oxAnswer = (heard) => {
      const t = (heard || '').replace(/\s/g, '');
      if (/^(まる|マル|丸|○|〇|正しい|ただしい|はい|せいかい|正解)/.test(t)) return 0;
      if (/^(ばつ|バツ|罰|✕|×|x|X|ペケ|ぺけ|誤り|あやまり|間違い|まちがい|いいえ)/.test(t)) return 1;
      return null;
    };
    const target = !isOx && Array.isArray(q.choices) ? q.choices[q.answer] : (effectiveTags(q, links)[0] || '');
    const finishTurn = () => { if (!stopped) engine.resumeManual(); };
    const doListen = (isRetry) => {
      beep(1, isRetry ? 740 : 880, 70);
      activeHandle = listenOnce({
        onResult: (text) => {
          if (stopped) return;
          const heard = (text || '').trim();
          let level;
          if (isOx) {
            const said = oxAnswer(heard);
            if (said == null) {
              // まる・ばつのどちらとも聞き取れない時は判定しない（誤りとして記録しない）
              setVoiceAnswerHeard({ questionId: q.id, heard, matched: false });
              finishTurn();
              return;
            }
            level = said === q.answer ? 'match' : 'none';
          } else {
            level = heard && target ? voiceMatchLevel(heard, target) : 'none';
          }
          if (level === 'match') {
            setVoiceAnswerHeard({ questionId: q.id, heard, matched: true });
            setVoiceAnswerStats((s) => ({ attempts: s.attempts + 1, matched: s.matched + 1 }));
            if (!gradedIdsRef.current.has(q.id)) {
              speak('正解です。よく言えました。', { rate, pitch: settings.speechPitch || 1, voice: selectedVoice() }).catch(() => {});
              gradeCurrent('maru');
            }
            finishTurn();
            return;
          }
          if (level === 'close' && !isRetry && !isOx) {
            // C7：完全一致ではないが近い（惜しい）時だけ、もう一度だけ言い直すチャンスを与える。
            speak('惜しいです。もう一度言ってみましょう。', { rate, pitch: settings.speechPitch || 1, voice: selectedVoice() }).catch(() => {});
            setTimeout(() => { if (!stopped) doListen(true); }, 1200);
            return;
          }
          setVoiceAnswerHeard({ questionId: q.id, heard, matched: false });
          setVoiceAnswerStats((s) => ({ attempts: s.attempts + 1, matched: s.matched }));
          // M27・M29：間違えた（一致しなかった）時だけ記録し、既存の「あとで調べる」へも
          // ソフトに登録する（SRS/採点には一切触れない。自動で✕にする実害の大きい方法は避ける）。
          if (heard) {
            const kw = effectiveTags(q, links)[0] || null;
            addLaterLookup({ keyword: kw, subject: q.subject || null, questionId: q.id }).then(setLaterLookup).catch(() => {});
            recordVoiceAnswerMiss({ questionId: q.id, heard, target }).catch(() => {});
          }
          finishTurn();
        },
        onError: (e) => {
          if (stopped) return;
          noteNoSpeech(e);
          setVoiceAnswerHeard({ questionId: q.id, heard: '', matched: false });
          finishTurn();
        },
      });
    };
    doListen(false);
    return () => { stopped = true; try { activeHandle?.stop?.(); } catch (e) { /* noop */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, voiceAnswerOn, current?.id, snap.waitingManual, snap.pass]);
  // 考え中に「声で解答」を切った時は、解答待ちで止まったままにしない（そのまま答え合わせへ進める）
  useEffect(() => {
    if (!voiceAnswerOn && !outputModeOn) engine.resumeManual();
  }, [voiceAnswerOn, outputModeOn]);

  // 他のアプリへ切り替える等でタブが非表示になり、ブラウザ側の都合で読み上げが
  // 止まってしまった時（audioEngine.jsの`recoverFromBackground`）、黙って止まったままに
  // せず、一度だけトーストで知らせる（2026-11-12）。実際に音を鳴らす再開はユーザーが
  // ▶を押した時（本物のユーザー操作）に任せ、ここでは声での自動再生は行わない
  // ——非ジェスチャー文脈からの自動再開は音が出ないまま静かに失敗する可能性があるため。
  const prevBackgroundStoppedRef = useRef(false);
  useEffect(() => {
    const justStopped = snap.backgroundStopped && !prevBackgroundStoppedRef.current;
    prevBackgroundStoppedRef.current = snap.backgroundStopped;
    if (!justStopped) return;
    onToast?.('⏸ バックグラウンドの影響で読み上げが止まりました。▶を押すと続きから再生します');
    engine.clearBackgroundStopped();
  }, [snap.backgroundStopped]); // eslint-disable-line react-hooks/exhaustive-deps

  // 件数チップで区切った束を最後まで読み終えたら、声で知らせ・実施ログに記録し、
  // 「間違えた問題だけもう一度」がONなら自動でもう一度だけ回す（#14・#15・#17・#19・#20）。
  // 前回との正答率比較（新規#1）・誤答理由（型）別の件数（新規#2）・プレイリストの次の束への
  // 自動進行（新規#3）もここでまとめて行う。
  // 聞き終えた時のまとめ（.sess-done）は画面の先頭近くに出るのに、聞いている人はずっと下の
  // プレーヤーにいるので目に入らなかった。聞き終えたらまとめまで移す（続けて次の束が始まる時は移さない）。
  useEffect(() => {
    if (!snap.finished) return undefined;
    const t = setTimeout(() => {
      if (!engine.getSnapshot().finished) return;
      const el = document.querySelector('.sess-done');
      if (el && el.offsetParent) scrollToEl(el);
    }, 700);
    return () => clearTimeout(t);
  }, [snap.finished]); // eslint-disable-line react-hooks/exhaustive-deps
  const prevFinishedRef = useRef(false);
  useEffect(() => {
    const justFinished = snap.finished && !prevFinishedRef.current;
    prevFinishedRef.current = snap.finished;
    if (!justFinished) return;
    // 何も選ばずに▶で始めた「まず60問」は、聞き終えても止めずに次の60問へ進む。
    // 以前はここで黙って終わっていて、長く聞いていると「60問で止まった」としか分からなかった。
    if (autoTargetRef.current && reviewTarget === AUTO_FIRST_TARGET && source === 'all' && mode === 0) {
      const n = questions.length;
      const next = (reviewOffset || 0) + AUTO_FIRST_TARGET;
      if (next < n) {
        cancelSpeech();
        speak(`${AUTO_FIRST_TARGET}問聞きました。続けて次の${AUTO_FIRST_TARGET}問へ進みます。`, { rate, pitch: settings.speechPitch || 1, voice: selectedVoice() }).catch(() => {});
        setReviewOffsetPersist(next);
        engine.markStopAsContinued(); // 止まった記録の「聞き終えた」を「続けた」に（記録が埋まらないように）
        // アプリ版：束の終わりで止めた裏で動き続けるためのサービスを、次の束が始まるまでつなぐ
        // （止まったままの数秒で、画面を消している端末にアプリを凍結されないように）
        nativeKeepAliveSet('next', { title: '音声学習', body: `次の${AUTO_FIRST_TARGET}問へ進みます` });
        // 知らせを読み終えてから再生する（すぐ始めると知らせが切れる）
        setTimeout(() => requestAutoPlay(), 2500);
        setTimeout(() => nativeKeepAliveClear('next'), 12000);
        return;
      }
    }
    if (!(source === 'review' || (source === 'filter' && newOnly))) {
      // ユーザー指定：科目の音声を再生していく（インプット）等、間違えた問題／まだ解いていない
      // 問題だけモード以外で一周（最後まで）聞き終えたら、短くそれだけ声で知らせる
      // （こちらは詳しい正答率等の読み上げは行わない＝情報量の多いreview向けの読み上げと役割を分ける）。
      if (total > 0) {
        cancelSpeech();
        speak('一周終了です、お疲れ様でした。', { rate, pitch: settings.speechPitch || 1, voice: selectedVoice() }).catch(() => {});
      }
      return;
    }
    // 問題の数だけを数える（「残り◯問です」の知らせを挟んでいると、以前はその分まで「◯問終わりました」
    // 「◯問は聞くだけで…」に足していた）
    const n = rs.uniqueQuestionCount(engine.getPlanDisplays()) || total;
    if (n === 0) return;
    const gradedN = sessionGradedCount;
    const wrongN = sessionWrong.length;
    const accuracyPct = gradedN > 0 ? Math.round(((gradedN - wrongN) / gradedN) * 100) : null;
    const subj = filterSubject || null;
    const gen = filterGenre || null;
    const rnd = filterRound || null;
    // 新規#1：同じ件数・同じ科目（第2弾改善：ジャンル・回も一致した時だけ）の直前の完了実績と比較する
    // （記録前のログを見る）。
    const prev = previousFinish(audioLog, { target: batchTarget, subject: subj, genre: gen, round: rnd });
    let accuracyLine = '';
    if (accuracyPct != null) {
      accuracyLine = `自己採点した${gradedN}問のうち、正答率はおよそ${accuracyPct}パーセントです。`;
      if (prev) {
        const diff = accuracyPct - prev.accuracyPct;
        if (diff > 0) accuracyLine += `前回よりおよそ${diff}ポイント上がりました。`;
        else if (diff < 0) accuracyLine += `前回よりおよそ${Math.abs(diff)}ポイント下がりました。`;
        else accuracyLine += '前回と同じくらいです。';
      }
    }
    // 新規#2：誤答理由（型）の内訳（Review.jsx等で過去に分類済みのものだけを集計。ここで新しく分類はしない）。
    const typeCounts = new Map();
    sessionWrong.forEach((q) => {
      const t = latestMissType(missTypes[q.id])?.type;
      if (t) typeCounts.set(t, (typeCounts.get(t) || 0) + 1);
    });
    let typeLine = '';
    if (typeCounts.size > 0) {
      typeLine = [...typeCounts.entries()].map(([t, c]) => `${missTypeLabel(t)}が${c}問`).join('、') + 'でした。';
    }
    // 要注意（リーチ）だった問題が今回何問含まれていたか
    const leechWrongCount = sessionWrong.filter((q) => isLeechState(srs[q.id])).length;
    const leechLine = leechWrongCount > 0 ? `このうち要注意だった問題は${leechWrongCount}問でした。` : '';
    // マスター到達件数（セッション開始時点との差）
    const masteredDelta = masteredAtStartRef.current != null ? Math.max(0, masteredCount - masteredAtStartRef.current) : 0;
    const masteredLine = masteredDelta > 0 ? `このセッションで${masteredDelta}問がマスター済みになりました。` : '';
    masteredAtStartRef.current = null;
    // 聞き流しただけ（一度も自己採点していない）件数
    const ungradedCount = Math.max(0, n - gradedN);
    const ungradedLine = ungradedCount > 0 ? `${ungradedCount}問は聞くだけで、○△✕を付けていません。付けると記録に残ります。` : '';
    // #20：集計（ジャンル・タグ）だけでなく、具体的にまちがえた問題名まで声で要約する
    // （「今日：胃経15問、正解12問、まちがい：足三里、豊隆、内庭」のように声でメモする記憶術）。
    const wrongNames = sessionWrong.slice(0, 5).map((q) => effectiveTags(q, links)[0] || shortStem(q)).filter(Boolean);
    const wrongNamesLine = wrongNames.length > 0 ? `まちがいは、${wrongNames.join('、')}でした。` : '';
    // B3・B4：答えるまでの反応時間の気づき（forgetting.jsの忘却モデルは変えず、声での気づきのみ）。
    let latencyLine = '';
    if (sessionLatencies.length >= 3) {
      const avgMs = sessionLatencies.reduce((s, l) => s + l.ms, 0) / sessionLatencies.length;
      latencyLine = `答えるまでの平均時間はおよそ${Math.round(avgMs / 1000)}秒でした。`;
      const hesitantCount = sessionLatencies.filter((l) => l.kind === 'maru' && l.ms > Math.max(6000, avgMs * 1.5)).length;
      if (hesitantCount > 0) latencyLine += `正解と答えた問題のうち${hesitantCount}問は、答えるまで時間がかかっていました。忘れかけているかもしれません。`;
    }
    // M30：声で解答モード（voiceAnswerOn）の結果を完了時の要約に統合する。
    const voiceAnswerLine = voiceAnswerStats.attempts > 0
      ? `声で答える練習は${voiceAnswerStats.attempts}回行い、${voiceAnswerStats.matched}回正解できました。`
      : '';
    // G12：音声版の本番想定モードだけ、合格ライン60%との比較・所要時間を読む（参考スコア）。
    let mockExamLine = '';
    const wasMockExam = audioSessionKindRef.current === 'mockExam';
    if (wasMockExam) {
      const bpForLine = mockExamSessionRef.current === 'pm' ? EXAM_BLUEPRINT_PM : EXAM_BLUEPRINT_AM;
      const elapsedMin = mockExamStartAtRef.current ? Math.round((Date.now() - mockExamStartAtRef.current) / 60000) : null;
      const passLine = accuracyPct != null
        ? (accuracyPct >= 60 ? '合格ラインの目安60%に達しています。' : '合格ラインの目安60%には届いていません。')
        : '';
      mockExamLine = `本番想定モードの結果です（配分は確認中の参考値です）。${passLine}`
        + (elapsedMin != null ? `所要時間はおよそ${elapsedMin}分でした（本番の目安は${bpForLine.minutes}分です）。` : '');
    }
    cancelSpeech();
    const msg = `おつかれさまでした。${n}問、終わりました。${mockExamLine}${accuracyLine}${typeLine}${wrongNamesLine}${leechLine}${masteredLine}${ungradedLine}${latencyLine}${voiceAnswerLine}`;
    speak(msg, { rate, pitch: settings.speechPitch || 1, voice: selectedVoice() }).catch(() => {});
    recordAudioReviewFinish({ target: batchTarget, subject: subj, genre: gen, round: rnd, n, graded: gradedN, wrong: wrongN }).then(setAudioLog);
    // バックグラウンド時のローカル通知（既定オフのオプトイン。タブが生きている間だけ）。
    if (notifyOn && typeof document !== 'undefined' && document.hidden && isNativeApp()) {
      nativeNotifyDone({ title: '音声学習', body: `${n}問、終わりました。${accuracyPct != null ? `正答率約${accuracyPct}%` : ''}` });
    } else if (notifyOn && typeof document !== 'undefined' && document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try { new Notification('音声学習', { body: `${n}問、終わりました。${accuracyPct != null ? `正答率約${accuracyPct}%` : ''}` }); } catch (e) { /* noop */ }
    }
    if (autoRequeueWrongOn && wrongN > 0 && !requeuedRef.current && source === 'review') {
      requeuedRef.current = true;
      const ids = sessionWrong.map((q) => q.id);
      setSessionWrong([]);
      setSessionWrongKinds({});
      setSessionLatencies([]);
      setVoiceAnswerStats({ attempts: 0, matched: 0 });
      setTimeout(() => {
        setCustomReviewIds(ids);
        setReviewTarget(null);
        onToast?.(`🔁 △・✕にした${ids.length}問を、もう一度だけ読み上げます`);
        // 以前は束を差し替えるだけで再生が始まらず、「もう一度読み上げます」と言ったまま黙っていた
        requestAutoPlay();
      }, 400);
      return;
    }
    // 新規#3：プレイリストに次の束が積まれていれば、休憩を挟まず自動で次へ進む。
    if (playlistQueue.length > 0) {
      const [nextItem, ...rest] = playlistQueue;
      setTimeout(() => {
        setPlaylistQueue(rest);
        setCustomReviewIds(null);
        setFilterSubject(nextItem.subject || '');
        // 積んだ時のジャンル・回もそろえる（以前は科目しか覚えておらず、今のジャンル・回のまま別の問題を流していた）
        setFilterGenre(nextItem.genre || '');
        setFilterRound(nextItem.round || '');
        setReviewOffsetPersist(0);
        setReviewTarget(nextItem.target);
        setSessionGradedCount(0);
        setSessionWrong([]);
        setSessionWrongKinds({});
        setSessionLatencies([]);
        setVoiceAnswerStats({ attempts: 0, matched: 0 });
        audioSessionKindRef.current = null;
        quickMinuteActiveRef.current = null;
        requeuedRef.current = false;
        onToast?.(`▶ 次の束へ進みます（${nextItem.subject || '全科目'}×${nextItem.target ?? 'すべて'}）`);
        requestAutoPlay();
      }, 600);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.finished]);

  // A4・A5：周回速度ログ（音声版）＋完了画面のジャンル別正答率。学習10・60・300・900と同じ
  //   roundLog.jsのストレージを使うが、音声の所要時間・問題数はテキスト学習と単純比較できないため、
  //   Review.jsxのtoReviewRoundTarget（10000+）と同じ考え方でtoAudioRoundTarget（20000+）に
  //   名前空間を分ける（前回比較・通算回数がテキスト学習と混ざらないようにするため）。
  // keyword/daily/weakはキーワード単位の読み上げで「問題」の集計に馴染まないため対象外
  // （「🎯このセッションの設定」カードの件数しぼり込みと同じ除外範囲）。
  const audioRoundFinishedRef = useRef(false);
  const [audioLastRoundInfo, setAudioLastRoundInfo] = useState(null);
  const [audioGenreBreakdown, setAudioGenreBreakdown] = useState(null);
  const [showAllAudioGenres, setShowAllAudioGenres] = useState(false);
  // A3：3分の2バッファ術（学習10・60・300・900と同じ仕組み）。音声で「基礎タスク」分だけ
  //   聞いたらマネージャービューで振り返り、ご褒美復習／積み残し消化のどちらかへ続ける。
  const [audioBufferPlan, setAudioBufferPlan] = useState(null);
  const [audioBufferAwaitingReview, setAudioBufferAwaitingReview] = useState(false);
  const [audioBufferUsage, setAudioBufferUsage] = useState(null);
  const startAudioBufferPlan = (bufferPlan) => {
    rebuildStop();
    setAudioBufferPlan(bufferPlan);
    setAudioBufferUsage(null);
    setAudioBufferAwaitingReview(false);
    setMode(0);
    if (source !== 'filter' && source !== 'all') setSource('filter');
    setCustomReviewIds(null);
    setReviewOffsetPersist(0);
    setReviewTarget(bufferPlan.baseTaskQuestionCount);
    setSessionGradedCount(0);
    setSessionWrong([]);
    setSessionWrongKinds({});
    setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    audioSessionKindRef.current = null;
    quickMinuteActiveRef.current = null;
    onToast?.(`🧩 基礎タスク（約${bufferPlan.baseTaskMinutes}分・${bufferPlan.baseTaskQuestionCount}問）を音声で始めます`);
    requestAutoPlay();
  };
  // A6：明日の最初の1タスク（学習10・60・300・900の完了画面と同じ仕組み・同じ保存先）。
  const [audioNextTaskInput, setAudioNextTaskInput] = useState('');
  const [audioNextTaskSavedAt, setAudioNextTaskSavedAt] = useState(0);
  useEffect(() => { loadNextTask().then((t) => { if (t && t.text) setAudioNextTaskInput(t.text); }); }, []);
  const saveAudioNextTaskDraft = () => {
    const text = audioNextTaskInput.trim();
    if (!text) return;
    saveNextTask(text);
    setAudioNextTaskSavedAt(Date.now());
    onToast?.('📌 明日の最初の1タスクを保存しました');
  };
  useEffect(() => {
    const justFinished = snap.finished && !audioRoundFinishedRef.current;
    audioRoundFinishedRef.current = snap.finished;
    if (!justFinished) return;
    // A3：基礎タスクが終わったら、普段の完了画面より先にマネージャービュー（振り返り）を出す。
    if (audioBufferPlan && !audioBufferUsage) setAudioBufferAwaitingReview(true);
    if (source === 'keyword' || source === 'daily' || source === 'weak') return;
    if (total === 0 || !audioSessionStartRef.current) return;
    const qCount = engine.getPlanDisplays().filter((d) => d?.q).length || total;
    const target = toAudioRoundTarget(reviewTarget || qCount);
    const ms = Date.now() - audioSessionStartRef.current;
    const graded = sessionGradedCount;
    const wrong = sessionWrong.length;
    const subjectForLog = filterSubject || undefined;
    loadRoundLog().then((log) => {
      const prev = previousForTarget(log, target, audioSessionStartRef.current);
      const roundNo = countForTarget(log, target) + 1;
      setAudioLastRoundInfo({ target, count: qCount, ms, prev, roundNo });
      appendRoundLog({ target, count: qCount, ms, at: audioSessionStartRef.current, graded, wrong, subject: subjectForLog });
    });
    // ジャンル別正答率（苦手順）。実際に自己採点した問題だけを対象にする。
    const wrongIds = new Set(sessionWrong.map((q) => q.id));
    const pairs = [...gradedIdsRef.current].map((id) => questionsById.get(id)).filter(Boolean).map((q) => ({ genre: q.genre, correct: !wrongIds.has(q.id) }));
    setAudioGenreBreakdown(pairs.length > 0 ? buildGenreBreakdown(pairs) : null);
    audioSessionStartRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.finished]);

  const changeSource = (s) => {
    rebuildStop();
    // 6つのボタンを選んだら検索フィルタは解除（どちらか一方のモード）
    setFilterSubject('');
    setFilterGenre('');
    setFilterKeyword('');
    setFilterRound(''); // 回も外す（外し忘れて、前に選んだ回のまま誤答・△✕がしぼられていた）
    setSource(s);
    audioSessionKindRef.current = null;
    quickMinuteActiveRef.current = null;
    if (s === 'keyword' && !selectedKeyword && hasKeywords) setSelectedKeyword(kwNames[0]);
  };

  // 連結モードの切り替え（同じものを再タップで通常へ戻す）
  const changeMode = (m) => {
    rebuildStop();
    setMode((cur) => (cur === m ? 0 : m));
    // バグ修正（再確認で発見）：ここでquickMinuteActiveRefを戻さないと、「5分だけ」完了直後に
    // 連結学習モードへ切り替えてそちらを最後まで聞き終えた時、無関係な完了画面にも
    // 「もう5分だけ続ける」ボタンが残ってしまう（audioSessionKindRefと同じ場所で戻すべきだった）。
    quickMinuteActiveRef.current = null;
    if (m > 0) {
      const usage = { ...(settings.audioModeUsage || {}) };
      usage[m] = (usage[m] || 0) + 1;
      updateSettings({ audioModeUsage: usage });
    }
  };

  // 検索フィルタの変更（科目→ジャンル→キーワードの順に段階的にしぼる）
  const applyFilter = (patch) => {
    rebuildStop();
    const ns = { subject: filterSubject, genre: filterGenre, keyword: filterKeyword, round: filterRound, ...patch };
    if ('subject' in patch) { ns.genre = ''; ns.keyword = ''; ns.round = ''; } // 上位が変わったら下位をリセット
    if ('genre' in patch) { ns.keyword = ''; ns.round = ''; }
    if ('keyword' in patch) { ns.round = ''; }
    setFilterSubject(ns.subject);
    setFilterGenre(ns.genre);
    setFilterKeyword(ns.keyword);
    setFilterRound(ns.round);
    // 「誤った問題」モード中に科目・ジャンル・回を選んだ／変えた場合は、そのモードを維持
    // したまま絞り込む（#24・#25。キーワードまで選んだ時だけ、従来通り通常の検索モードへ
    // 切り替える＝キーワードはスコープ外のまま）。
    if (source === 'review' && !ns.keyword) return;
    setSource(ns.subject || ns.genre || ns.keyword || ns.round || bookmarkOnly || newOnly || minRisk > 0 || riskTopN || minWrong > 0 || recentOnly ? 'filter' : 'all');
  };
  const clearFilter = () => {
    rebuildStop();
    audioSessionKindRef.current = null;
    quickMinuteActiveRef.current = null;
    setFilterSubject('');
    setFilterGenre('');
    setFilterKeyword('');
    setFilterRound('');
    setFilterTerm('');
    setBookmarkOnly(false);
    setNewOnly(false);
    setMinRisk(0);
    setRiskTopN(null);
    setMinWrong(0);
    setRecentOnly('');
    setRecentOnlyFilter(false);
    setDerivedOnly(false);
    setOxOnly(false);
    setRotateSubjects([]);
    setNagameOnly(false);
    setExcludeNagame(false);
    setSnoozedOnly(false);
    setExcludeSnoozed(false);
    setReviewTarget(null);
    // 覚えている件数も外す（外さないと、次に開いた時に消したはずの件数しぼり込みが戻っていた）
    updateSettings({ lastAudioReviewTarget: null });
    setReviewOffsetPersist(0);
    setSource('all');
    changeAudioNewPct(null);
  };
  const toggleRecentOnlyFilter = () => {
    rebuildStop();
    const next = !recentOnlyFilter;
    setRecentOnlyFilter(next);
    setSource(next || filterSubject || filterGenre || filterKeyword || filterRound || bookmarkOnly || newOnly ? 'filter' : 'all');
  };
  const toggleRotateSubject = (s) => {
    rebuildStop();
    setRotateSubjects((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
    setSource('filter');
  };
  const toggleNagameOnly = () => {
    rebuildStop();
    setNagameOnly((v) => { if (!v) setExcludeNagame(false); return !v; });
  };
  const toggleExcludeNagame = () => {
    rebuildStop();
    setExcludeNagame((v) => { if (!v) setNagameOnly(false); return !v; });
  };
  const toggleSnoozedOnly = () => {
    rebuildStop();
    setSnoozedOnly((v) => { if (!v) setExcludeSnoozed(false); return !v; });
  };
  const toggleExcludeSnoozed = () => {
    rebuildStop();
    setExcludeSnoozed((v) => { if (!v) setSnoozedOnly(false); return !v; });
  };
  // 自由語検索（学習(10・60・300・900)と同じく、キーワード選択と同様に「誤った問題」モードを解除する）
  const changeFilterTerm = (v) => {
    rebuildStop();
    setFilterTerm(v);
    if (source === 'review' && !v) return;
    setSource(v || filterSubject || filterGenre || filterKeyword || filterRound || bookmarkOnly || newOnly ? 'filter' : 'all');
  };
  const changeRecentOnly = (v) => {
    rebuildStop();
    const next = recentOnly === v ? '' : v;
    setRecentOnly(next);
    setSource(next || filterSubject || filterGenre || filterKeyword || filterRound || bookmarkOnly || newOnly ? 'filter' : 'all');
  };
  const toggleBookmarkOnly = () => {
    rebuildStop();
    const next = !bookmarkOnly;
    setBookmarkOnly(next);
    setSource(next || filterSubject || filterGenre || filterKeyword || filterRound || newOnly ? 'filter' : 'all');
  };
  // 出題形式でしぼる：一問一答（派生）だけ／マルバツ（○×）だけ。独立にON/OFFできる
  // （両方ONなら「派生かつ○×」だけに絞られる）。
  const toggleDerivedOnly = () => {
    rebuildStop();
    const next = !derivedOnly;
    setDerivedOnly(next);
    setSource(next || filterSubject || filterGenre || filterKeyword || filterRound || bookmarkOnly || newOnly ? 'filter' : 'all');
  };
  const toggleOxOnly = () => {
    rebuildStop();
    const next = !oxOnly;
    setOxOnly(next);
    setSource(next || filterSubject || filterGenre || filterKeyword || filterRound || bookmarkOnly || newOnly ? 'filter' : 'all');
  };
  // 🆕 まだ解いていない問題だけ（#29。復習と同じ件数チップのUIを使い回す）
  const toggleNewOnly = () => {
    rebuildStop();
    const next = !newOnly;
    setNewOnly(next);
    setReviewOffsetPersist(0);
    setSource(next || filterSubject || filterGenre || filterKeyword || filterRound || bookmarkOnly ? 'filter' : 'all');
  };
  // 忘却リスクの選び方：しきい値（minRisk）と上位◯件（riskTopN）は同時に使わない
  const changeMinRisk = (v) => { rebuildStop(); setMinRisk(v); if (v > 0) setRiskTopN(null); };
  const changeRiskTopN = (n) => {
    rebuildStop();
    setRiskTopN((cur) => (cur === n ? null : n));
    if (n) setMinRisk(0);
  };
  // 「間違えた問題を読み上げる」の件数しぼり込み（同じ値を再タップで「すべて」に戻す）。
  // 選んだ件数は次回も覚えておく（#1）。件数を変えたら「もう一度」のローテーションも0に戻す。
  const changeReviewTarget = (t) => {
    autoTargetRef.current = false;
    rebuildStop();
    setReviewOffsetPersist(0);
    const next = reviewTarget === t ? null : t;
    setReviewTarget(next);
    updateSettings({ lastAudioReviewTarget: next });
  };
  // #41：通勤・隙間時間向けの「◯分だけ」ミニセッション。既存の「時間から選ぶ」チップと
  //   同じ逆算式を使い、まだ解いていない問題だけから即座に始める（検索・設定を一切経由しない）。
  const startQuickMinute = (min) => {
    rebuildStop();
    const perItem = (readTimes * audioSecPerItem({ rate: spokenRate, gapSeconds: estGap, nextGapSeconds: estNextGap, pace: audioPace }));
    const count = Math.max(1, Math.round((min * 60) / perItem));
    setMode(0);
    setSource('filter');
    setNewOnly(true);
    setCustomReviewIds(null);
    setReviewOffsetPersist(0);
    setReviewTarget(count);
    updateSettings({ lastAudioReviewTarget: count });
    setSessionGradedCount(0);
    setSessionWrong([]);
    setSessionWrongKinds({});
    setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    audioSessionKindRef.current = null;
    quickMinuteActiveRef.current = min;
    onToast?.(`🚃 約${min}分・${count}問のミニセッションを始めます`);
    requestAutoPlay();
  };
  // 盲目の受験生からの改善提案：体の場所法・紛らわしいペア・宿題リプレイのような
  // 「検索条件を経由しない、単発の読み上げモード」をまとめて始めるための共通ヘルパー。
  const startSimpleSource = (sourceVal, toastMsg) => {
    rebuildStop();
    setMode(0);
    setCustomReviewIds(null);
    setFilterSubject(''); setFilterGenre(''); setFilterKeyword(''); setFilterRound('');
    setReviewTarget(null);
    setReviewOffsetPersist(0);
    setSource(sourceVal);
    setSessionGradedCount(0);
    setSessionWrong([]);
    setSessionWrongKinds({});
    setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    audioSessionKindRef.current = null;
    quickMinuteActiveRef.current = null;
    if (toastMsg) onToast?.(toastMsg);
    requestAutoPlay();
  };
  // #17・#18：就寝前まとめ復習。その日に解いた問題だけをまとめて読み直し、
  // 15〜30分の自動終了タイマー（既存のスリープタイマーをそのまま使う）を既定でセットする。
  const startBedtimeReview = (min) => {
    const todayKey = dateKey();
    const ids = [...new Set(
      history.filter((h) => dateKey(new Date(h.at)) === todayKey).map((h) => h.questionId)
    )];
    if (ids.length === 0) { onToast?.('今日はまだ解いた問題がありません'); return; }
    rebuildStop();
    setMode(0);
    setSource('review');
    setCustomReviewIds(ids);
    setFilterSubject(''); setFilterGenre(''); setFilterKeyword(''); setFilterRound('');
    setReviewTarget(null);
    setReviewOffsetPersist(0);
    setSleepMin(min);
    setSessionGradedCount(0);
    setSessionWrong([]);
    setSessionWrongKinds({});
    setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    audioSessionKindRef.current = 'bedtime'; // 再生履歴の題（就寝前まとめ）に使う
    quickMinuteActiveRef.current = null;
    onToast?.(`🌙 今日解いた${ids.length}問をまとめて復習します（${min}分で自動終了）`);
    requestAutoPlay();
  };
  // 模試の日の誤答・△✕（2026-12-11・ユーザー指定）。その日の模試で間違えた・答えなかった問題と、
  // その日に解いて不正解・△・✕だった問題を集めて聞く（lib/mockDayAudio.js が単一の正）。
  // アプリ版では、下の「この束を音声ファイルにする」でそのまま音声ファイルにできる。
  const mockDayList = useMemo(() => mockDays(store.examResults || []), [store.examResults]);
  const [mockDayPick, setMockDayPick] = useState('');
  const mockDaySel = mockDayPick && mockDayList.some((d) => d.day === mockDayPick) ? mockDayPick : (mockDayList[0]?.day || '');
  // ダウンロード用の音声（GitHub Actions の VOICEVOX）に渡す問題id。コピーできない端末（アプリ版など）では文字を出して長押しで選べるようにする
  const [mockIdsText, setMockIdsText] = useState('');
  const copyMockDayIds = async () => {
    const text = mockDayIds.join(',');
    try {
      await navigator.clipboard.writeText(text);
      setMockIdsText('');
      onToast?.(`📋 ${mockDayIds.length}問の問題idをコピーしました`);
    } catch {
      setMockIdsText(text);
      onToast?.('コピーできなかったので、下の欄を長押しして選んでください');
    }
  };
  const mockDayIds = useMemo(
    () => (mockDaySel ? mockDayWrongIds(mockDaySel, { examResults: store.examResults, history, questions }) : []),
    [mockDaySel, store.examResults, history, questions]
  );
  const startMockDayAudio = (day) => {
    const ids = mockDayWrongIds(day, { examResults: store.examResults, history, questions });
    setMockDayPick(day);
    if (ids.length === 0) { onToast?.(`${mockDayLabel(day)}は、間違えた・△・✕の問題がありません`); return; }
    rebuildStop();
    setMode(0);
    setSource('review');
    setCustomReviewIds(ids);
    setFilterSubject(''); setFilterGenre(''); setFilterKeyword(''); setFilterRound('');
    setReviewTarget(null);
    setReviewOffsetPersist(0);
    setSessionGradedCount(0);
    setSessionWrong([]);
    setSessionWrongKinds({});
    setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    audioSessionKindRef.current = 'mockDay'; // 再生履歴の題（模試の日の誤答・△✕）に使う
    quickMinuteActiveRef.current = null;
    onToast?.(`📝 ${mockDayLabel(day)}の模試の日の誤答・△✕ ${ids.length}問を読み上げます`);
    requestAutoPlay();
  };
  // 聞き終えたあと、今回△✕にした問題だけをもう一度聞く（聞き終えた時のまとめから押す）
  const replayWrongOnly = () => {
    const ids = sessionWrong.map((q) => q.id);
    if (!ids.length) return;
    rebuildStop();
    setMode(0);
    setFilterSubject(''); setFilterGenre(''); setFilterKeyword(''); setFilterRound('');
    setSource('review');
    setCustomReviewIds(ids);
    setReviewTarget(null);
    setReviewOffsetPersist(0);
    setSessionGradedCount(0);
    setSessionWrong([]);
    setSessionWrongKinds({});
    setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    audioSessionKindRef.current = null;
    quickMinuteActiveRef.current = null;
    onToast?.(`🔁 △✕にした${ids.length}問をもう一度聞きます`);
    requestAutoPlay();
  };
  // 同じ束を最初からもう一度。2周目として○△✕を付け直せるように、この束の記録済みの印と集計を空にする
  const replayFromStart = () => {
    gradedIdsRef.current = new Set();
    setSessionGradedCount(0);
    setSessionWrong([]);
    setSessionWrongKinds({});
    setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    togglePlay();
    scrollToPlayer();
  };
  // 一番上の黄色い丸「◯✕生理学問題集 第5版」（2026-12-05・ユーザー指定）。lib/seiriBook.js が単一の正。
  // 前回の続き（再生履歴の束）があれば、まだ聞いていない問題から。あとから足された問題は後ろへ足す。
  const seiriBookList = useMemo(() => seiriBookQuestions(questions), [questions]);
  const startSeiriBook = () => {
    const ids = seiriBookList.map((q) => String(q.id));
    if (ids.length === 0) return;
    if (pillCourseRef.current) endPillCourse(false);
    const key = historyKeyOf({ kind: 'review', title: SEIRI_BOOK_TITLE });
    const prev = loadAudioHistory().find((h) => h.key === key);
    const entry = prev
      ? mergeBookEntry(prev, ids)
      : { kind: 'review', title: SEIRI_BOOK_TITLE, sessionKind: SEIRI_BOOK_SESSION_KIND, ids, heard: [], total: ids.length };
    entry.sessionKind = SEIRI_BOOK_SESSION_KIND;
    // 続きの時は、飛んだ先で「▶ 続きの◯問目から再生します」を出す（ここで二重に出さない）
    if (!(entry.heard.length && !entry.done)) onToast?.(`🟡 ${SEIRI_BOOK_TITLE}（${entry.ids.length}問）を始めます`);
    applyReviewEntry(entry, true);
  };
  // 黄色い丸の下に出す数（全◯問・聞いた◯問）。再生履歴は問題が変わった時だけ読み直す
  const seiriBookPillCount = useMemo(() => {
    const n = seiriBookList.length;
    if (n === 0) return 'まだ問題がありません';
    const key = historyKeyOf({ kind: 'review', title: SEIRI_BOOK_TITLE });
    const prev = loadAudioHistory().find((h) => h.key === key);
    if (!prev) return `全${n}問・タップで1問目から`;
    const m = mergeBookEntry(prev, seiriBookList.map((q) => String(q.id)));
    if (m.done) return `全${n}問・聞き終えました（タップでもう一度）`;
    return `全${n}問・聞いた${m.heard.length}問（タップで続きから）`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seiriBookList, snap.display?.q?.id, snap.playing]);
  // 一番上の赤い長丸ボタン：「国家試験の科目×過去に間違えたところ」をタップするだけで開始する。
  // インプットに特化（outputModeOn・pureRecallOnを強制的にOFF＝自動で正解まで読み進める）。
  const startDailyWrongPill = (opts = {}) => {
    if (dailyWrongPick.pool.length === 0) return;
    rebuildStop();
    setMode(0);
    const pillIds = dailyWrongPick.pool.map((q) => q.id);
    setCustomReviewIds(pillIds);
    // 2時間コース：25分のあいだ束を聞き終えても止めずに最初から繰り返す（休憩は無音）
    if (opts.course) {
      if (pillCourseRef.current == null) pillLoopBeforeRef.current = loop;
      setLoop(true);
      setPillCourse({ ids: pillIds, subject: dailyWrongPick.subject, phaseIndex: 0, endAt: Date.now() + COURSE_PHASES[0].min * 60000 });
    } else if (pillCourseRef.current) {
      endPillCourse(false);
      setTimeout(() => onToast?.('⏱️ 2時間コースを終えて、ふつうの読み上げにしました'), 2600);
    }
    setFilterSubject(''); setFilterGenre(''); setFilterKeyword(''); setFilterRound('');
    setReviewTarget(null);
    setReviewOffsetPersist(0);
    setSource('review');
    // 赤い長丸は「聞くだけ」で始める（ユーザー指定のインプット特化）。以前は「自分で答える」を
    // 選んでいても黙って切り替えていたので、切り替えたことを知らせる（プレーヤーで戻せる）。
    const switchedStyle = outputModeOn || pureRecallOn;
    setOutputModeOn(false);
    setPureRecallOn(false);
    setSessionGradedCount(0);
    setSessionWrong([]);
    setSessionWrongKinds({});
    setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    audioSessionKindRef.current = null;
    quickMinuteActiveRef.current = null;
    onToast?.(`${opts.course ? '⏱️ 2時間コース（25分×4回）・' : ''}${dailyWrongPick.manual
      ? `🔴 選んだ科目「${dailyWrongPick.subject}」の誤答・△✕問題（${dailyWrongPick.pool.length}問）を始めます`
      : dailyWrongPick.fallback
      ? `🔴 今日の科目「${dailyWrongPick.todaySubject}」には誤答が無いので、「${dailyWrongPick.subject}」の誤答・△✕問題（${dailyWrongPick.pool.length}問）を始めます`
      : `🔴 今日の科目「${dailyWrongPick.subject}」の誤答・△✕問題（${dailyWrongPick.pool.length}問）を始めます`}`);
    if (switchedStyle) setTimeout(() => onToast?.('📻 赤い丸は「聞くだけ」で始めます（自分で答えたい時はプレーヤーの「✋ 自分で答える」へ）'), 2600);
    requestAutoPlay();
  };
  // ===== 赤い長丸の2時間コース（25分勉強＋5分休憩×4回。2026-11-27・ユーザー指定） =====
  // 勉強の25分は音声学習を再生、休憩の5分は無音（止める）、休憩が終わったら止めた所から自動で続きを再生する。
  // 時刻は「終わる時刻」から毎回求める（1秒ずつ減らさない。裏に回って遅れても追いつく＝pomoCourse.js）。
  // ※ アプリを閉じている間は進まない・鳴らない。閉じて開き直すとコースは終わっている（再生の続きは残る）。
  // ※ 休憩明けの再開はボタンを押さずに始まるので、端末によっては音が出ないことがある（その時は▶で続き）。
  const [pillCourse, setPillCourse] = useState(null); // { ids, phaseIndex, endAt }
  const pillCourseRef = useRef(null);
  pillCourseRef.current = pillCourse;
  const pillLoopBeforeRef = useRef(false);
  const endPillCourse = (finished) => {
    pillCourseRef.current = null;
    setPillCourse(null);
    setLoop(pillLoopBeforeRef.current);
    if (finished) {
      engine.stop('course');
      try { bellRing(85); } catch (e) { /* noop */ }
      onToast?.('🔔 2時間コースが終わりました。おつかれさまでした');
    }
  };
  const advancePillCourse = () => {
    const c = pillCourseRef.current;
    if (!c || Date.now() < c.endAt) return;
    const next = catchUpCourse(c.phaseIndex, c.endAt, Date.now());
    if (next.finished) { endPillCourse(true); return; }
    const type = COURSE_PHASES[next.phaseIndex].type;
    const ord = coursePhaseOrdinal(next.phaseIndex);
    const nc = { ...c, phaseIndex: next.phaseIndex, endAt: next.endAt };
    // Worker と本体のタイマーの両方から起こされるので、描き直しを待たずに ref も進める（同じ切り替えを2回しない）
    pillCourseRef.current = nc;
    setPillCourse(nc);
    if (type === 'break') {
      engine.stop('course');
      try { window.dispatchEvent(new CustomEvent('shinkyu-study-break', { detail: { on: true } })); } catch (e) { /* noop */ }
      onToast?.(`☕ 休憩 ${ord.n}/${ord.total}（5分・無音）。終わったら続きから再生します`);
    } else {
      onToast?.(`📖 勉強 ${ord.n}/${ord.total}。続きから再生します`);
      try { window.dispatchEvent(new CustomEvent('shinkyu-study-break', { detail: { on: false } })); } catch (e) { /* noop */ }
      if (!engine.getSnapshot().playing) engine.play();
    }
  };
  const advancePillCourseRef = useRef(advancePillCourse);
  advancePillCourseRef.current = advancePillCourse;
  const pillCourseOn = !!pillCourse;
  // 画面を消した・裏に回した時もなるべく遅れないよう、Web Worker のタイマーからも起こす（ポモドーロと同じ pomoTicker）。
  // 残り時間の表示は小さな部品（PillCourseStatus）が自分で1秒ごとに描き直す（以前はこの画面全体を毎秒描き直していた）。
  useEffect(() => {
    if (!pillCourseOn) return undefined;
    const stopTicker = startTicker(() => advancePillCourseRef.current());
    const onVis = () => { if (document.visibilityState === 'visible') advancePillCourseRef.current(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    return () => { stopTicker(); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis); };
  }, [pillCourseOn]);
  // ほかの束へ切り替えたら、コースは終える（休憩明けに別の束が勝手に始まらないように）
  useEffect(() => {
    if (pillCourse && customReviewIds !== pillCourse.ids) {
      endPillCourse(false);
      onToast?.('⏱️ ほかの読み上げに切り替えたので、2時間コースを終えました');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customReviewIds]);
  // ===== 録音学習の型：今日の再生リスト（新しい／復習／苦手、各1トラック10問） =====
  const todayKey = dateKey();
  const dayNow = rs.ensureDay(recDay, todayKey);
  const recSlots = useMemo(() => {
    const now = Date.now();
    const exists = (id) => questionsById.has(id);
    // 新しい問題は1つのテーマ（ジャンル）から10問。科目を選んでいればその科目、無ければ今日の科目から
    const picked = dayNow.newIds.length
      ? { ids: dayNow.newIds, theme: dayNow.newTheme || '新しい問題' }
      : rs.pickNewTrack(questions, answeredIds, [filterSubject, subjectAt(dailySubjectState.index)]);
    const newIds = picked.ids.filter(exists);
    const boxDue = rs.boxDueIds(recBox, now).filter(exists);
    const reviewIds = [...new Set([...boxDue, ...reviewPool.map((q) => q.id)])].slice(0, rs.TRACK_SIZE);
    const weak = rs.weakIds(recWeak).filter(exists).slice(0, rs.TRACK_SIZE);
    const known = rs.knownIds(recBox).filter(exists).slice(0, rs.TRACK_SIZE);
    return { newIds, newTheme: picked.theme, reviewIds, boxDue, weak, known };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayNow.newIds, dayNow.newTheme, questions, answeredIds, filterSubject, recBox, recWeak, reviewPool, questionsById, dailySubjectState.index]);
  const startRecTrack = (slot) => {
    const ids = { new: recSlots.newIds, review: recSlots.reviewIds, box: recSlots.boxDue.slice(0, rs.TRACK_SIZE), weak: recSlots.weak, known: recSlots.known }[slot] || [];
    if (!ids.length) { onToast?.('この枠に入る問題がまだありません'); return; }
    // 新しい問題は、その日のうちは同じ10問を3回聞く（日付が変わったら選び直す）
    if (slot === 'new' && !dayNow.newIds.length) {
      const nd = { ...dayNow, newIds: ids, newTheme: recSlots.newTheme };
      setRecDay(nd); rs.saveDay(nd);
    }
    const theme = { new: recSlots.newTheme || '新しい問題', review: '復習', box: '箱の復習', weak: '苦手', known: '何度も聞いた問題' }[slot];
    // 何回目か（新しい問題は1日3回の数え方、ほかの枠もその日に聞き終えた回数から。
    // 以前は4回目も「3回目」、復習を2回聞いても両方「1回目」になっていた）
    const n = slot === 'new' ? dayNow.newListens + 1 : ((dayNow.trackCounts || {})[slot] || 0) + 1;
    rebuildStop();
    setMode(0);
    setFilterGenre(''); setFilterKeyword(''); setFilterRound('');
    setFilterSubject('');
    setReviewTarget(null);
    setReviewOffsetPersist(0);
    setSource('review');
    // 聞くたびに並びを変える（同じ10問を1日3回聞くので、順番で答えを覚えてしまわないように）
    const arr = shuffle([...ids]);
    setCustomReviewIds(arr);
    setTrackMeta({ ids: arr, kind: slot, title: theme, name: rs.trackName(todayKey, theme, n) });
    setSessionGradedCount(0); setSessionWrong([]); setSessionWrongKinds({}); setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    setConfStats({ unsure: 0, unsureHit: 0 });
    audioSessionKindRef.current = null;
    quickMinuteActiveRef.current = null;
    onToast?.(`📼 ${rs.trackName(todayKey, theme, n)}（${arr.length}問）`);
    if (slot === 'new') setTimeout(() => onToast?.('🎧 新しい内容は、ながら聞きをせずに聞きましょう'), 2600);
    requestAutoPlay();
  };
  const setReviewOnlyToday = (on) => {
    const nd = { ...dayNow, reviewOnly: on };
    setRecDay(nd); rs.saveDay(nd);
    const days = (rec.reviewOnlyDays || []).filter((d) => d !== todayKey);
    updateRec({ reviewOnlyDays: on ? [...days, todayKey].slice(-30) : days });
  };
  // 新しい問題のトラックを最後まで聞いたら、今日の回数を1つ増やす（1日3回）
  const recFinishedRef = useRef(false);
  useEffect(() => {
    const just = snap.finished && !recFinishedRef.current;
    recFinishedRef.current = snap.finished;
    if (!just || !trackActive?.kind) return;
    const kind = trackActive.kind;
    setRecDay((d) => {
      const base = rs.ensureDay(d, dateKey());
      const nd = kind === 'new'
        ? { ...base, newListens: base.newListens + 1 }
        : { ...base, trackCounts: { ...(base.trackCounts || {}), [kind]: ((base.trackCounts || {})[kind] || 0) + 1 } };
      rs.saveDay(nd); return nd;
    });
  }, [snap.finished, trackActive]);
  // 今日聞いた時間（再生している間だけ数える。1日の合計40〜50分の目安と比べる）
  // （以前は15秒ごとに15秒足すだけで、15秒に満たずに止めた分・止めるたびの端数が数えられていなかった）
  useEffect(() => {
    if (!playing) return undefined;
    let last = Date.now();
    const add = () => {
      const now = Date.now();
      const sec = Math.round((now - last) / 1000);
      if (sec <= 0) return;
      last += sec * 1000;
      setRecDay((d) => { const base = rs.ensureDay(d, dateKey()); const nd = { ...base, listenSec: (base.listenSec || 0) + sec }; rs.saveDay(nd); return nd; });
    };
    const t = setInterval(add, 15000);
    return () => { clearInterval(t); add(); };
  }, [playing]);
  // 目で解く日：最後に模試を受けた日・「目で解く」を押した日から何日たったか
  const lastEyeAt = Math.max(rec.lastEyeAt || 0, ...((examResults || []).map((r) => r.at || r.date || 0).map((x) => (typeof x === 'number' ? x : Date.parse(x) || 0))), 0);
  const lastFullExamAt = Math.max(0, ...((examResults || []).filter((r) => ['am', 'pm', 'full'].includes(r.mode)).map((r) => (typeof (r.at || r.date) === 'number' ? (r.at || r.date) : Date.parse(r.at || r.date) || 0))));
  // 🔁 もう一度（同じ件数で別の問題を）：対象プールの次の束へローテーションする（#2）
  // 🔁 もう一度（同じ件数で別の問題を）：対象プールの次の束へローテーションする（#2）。
  // 前回との問題の重複率も見る（新規・模試の「前回の同モードとの問題重複率」と同じ考え方）。
  // G11・G12：音声版の本番想定モード（午前/午後と同じ科目別配分で連続出題。参考スコア）。
  const startMockExam = (session) => {
    const bp = session === 'pm' ? EXAM_BLUEPRINT_PM : EXAM_BLUEPRINT_AM;
    const { order, shortfalls } = buildBlueprintExam(bp, questions, { srs });
    if (order.length === 0) { onToast?.('収録数が少なく、本番想定モードを組めませんでした'); return; }
    rebuildStop();
    setMode(0);
    setCustomReviewIds(order.map((q) => q.id));
    setFilterSubject(''); setFilterGenre(''); setFilterKeyword(''); setFilterRound('');
    setReviewTarget(null);
    setReviewOffsetPersist(0);
    setSource('review');
    setSessionGradedCount(0);
    setSessionWrong([]);
    setSessionWrongKinds({});
    setSessionLatencies([]);
    setVoiceAnswerStats({ attempts: 0, matched: 0 });
    audioSessionKindRef.current = 'mockExam';
    quickMinuteActiveRef.current = null;
    mockExamStartAtRef.current = Date.now();
    mockExamSessionRef.current = session;
    const warn = shortfalls.length ? `（収録不足のため一部調整しています）` : '';
    onToast?.(`⏱ 本番想定モード（${bp.label}・${order.length}問）を始めます。自己採点のみで進む参考スコアです${warn}`);
    requestAutoPlay();
  };
  // E9：混同しやすい科目の組をワンタップで複数科目ローテーションへ投入する。
  const pickSubjectPair = (pair) => {
    rebuildStop();
    setRotateSubjects(pair);
    setSource('filter');
  };
  const prevBatchIdsRef = useRef(null);
  const justRepeatedRef = useRef(false);
  const repeatWithNextBatch = () => {
    rebuildStop();
    // 件数が「すべて」の時は次の束が無いので、同じ束を最初から流す。以前は位置を0だけ進めて何も起きず、
    // 押しても無反応のうえ、重なりの知らせが次に条件を変えた時に場違いに出ていた。
    if (!reviewTarget) {
      justRepeatedRef.current = false;
      engine.seekTo(0);
      onToast?.('🔁 同じ束をもう一度、最初から再生します（件数が「すべて」のため別の問題はありません）');
      requestAutoPlay();
      return;
    }
    prevBatchIdsRef.current = new Set(plan.filter((p) => p.kind === 'question' && p.q).map((p) => p.q.id));
    justRepeatedRef.current = true;
    setReviewOffsetPersist((o) => o + (reviewTarget || 0));
  };
  useEffect(() => {
    if (!justRepeatedRef.current || !prevBatchIdsRef.current) return;
    justRepeatedRef.current = false;
    const newIds = plan.filter((p) => p.kind === 'question' && p.q).map((p) => p.q.id);
    if (!newIds.length) return;
    const overlap = newIds.filter((id) => prevBatchIdsRef.current.has(id)).length;
    const pct = Math.round((overlap / newIds.length) * 100);
    onToast?.(pct > 0 ? `🔁 前回との問題の重なり：約${pct}%` : '🔁 前回と重なる問題はありませんでした');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);
  const changeKeyword = (kw) => { rebuildStop(); setSelectedKeyword(kw); };
  const toggleChain = () => { rebuildStop(); setChain((v) => !v); };
  const toggleSummary = () => { rebuildStop(); setSummary((v) => !v); };
  const toggleFlashcard = () => { rebuildStop(); setFlashcard((v) => !v); };
  const toggleShuffle = () => { rebuildStop(); setShuffleOn((v) => !v); };

  // A2：二重記録防止（学習10・60・300・900のrecordedIdsと同じ考え方）。「前へ」で戻って
  //   同じ問題をもう一度自己採点しても、SRS・履歴・自己採点件数が上書きされないようにする。
  //   planが変わる（科目・条件変更・もう一度・プレイリストの次の束等）たびに自然に解除される。
  const gradedIdsRef = useRef(new Set());
  // アウトプットの考え中に、答えを選べる時（四択は選択肢・○×は2つのボタン）
  const canPickAnswer = !!(outputModeOn && phase === PHASES.GAP && snap.waitingManual && current
    && !gradedIdsRef.current.has(current.id)
    && (currentItem?.kind === 'question' || currentItem?.kind === 'choices')
    && (current.type === 'ox' || shownChoices));
  // #64：このセッション内で既に「連続2回外した」の言い換えを行った問題idの集合。
  //   1問につき言い換えは1回だけ（同じ問題が何度も対象になることはない＝上の二重記録防止）。
  const rephrasedOnceRef = useRef(new Set());
  // ○の見直し／○の高速回転の音声セッション中かどうか（学習10・60・300・900のisMaruSessionと
  //   同じ考え方）。recordAnswerのsource（'maru-review'）・見直し時の自動メモ印付けに使う。
  //   startMaruAudioが設定し、他の明示的なセッション開始経路（科目/条件の変更・バッファ開始）で
  //   nullに戻す（これらの開始直後はもう○の見直しではないため）。
  // （audioSessionKindRef・quickMinuteActiveRefは、読み上げの最初の案内の題にも使うので上の方で宣言している）
  // planは自己採点でsrsが変わるたびに再計算される（srsが依存配列にあるため）が、問題の構成・
  // 順序そのものは変わらないことが大半なので、参照ではなく内容（id列）で比較する
  // （参照で比較すると、1問採点するたびにガードがリセットされ、二重記録防止が機能しなくなる）。
  // 続きから再開した時、保存済みの二重記録防止idがあれば復元する（無ければ空にリセット）。
  // 数え直すのは、エンジンが実際に別の束を読み込んだ時だけ（snap.planSig が変わった時）。
  // 以前は並び（planIdsKey）が変わるたびに空にしていたため、間違えた問題（△✕）を聞いている途中で
  // 1問マスターして並びが変わる（束はそのまま続く）と、二重記録防止がそこで消えていた。
  const loadedSigForGradedRef = useRef(null);
  useEffect(() => {
    if (!audioReady) return;
    if (loadedSigForGradedRef.current === snap.planSig) return;
    loadedSigForGradedRef.current = snap.planSig;
    const saved = resumeAudioRef.current;
    if (saved && (saved.sig === snap.planSig || saved.sig === legacyPlanSig) && Array.isArray(saved.graded)) {
      gradedIdsRef.current = new Set(saved.graded);
    } else {
      gradedIdsRef.current = new Set();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.planSig, audioReady]);
  // A10：誤答理由をその場で選べるように（以前は完了画面でまとめてだけだった）。
  // △・✕を選んだ直後だけ、その問題のid分類チップを表示する。
  const [justGradedWrongId, setJustGradedWrongId] = useState(null);
  // A9：自己説明ステップ（音声版）のメモ入力
  const [audioWhy, setAudioWhy] = useState('');
  // 「最初から（リセット）」の確認ステップ（ResetControl.jsxが単一の正。学習10・60・300・900と同じ）
  const [confirmAudioReset, setConfirmAudioReset] = useState(false);
  // 画面の見やすさ改善（2026-11-08追加）：連結学習モード一覧・声を選ぶ一覧・細かい設定を
  // 既定で折りたたみ、必要な時だけ開く（全部が常に全展開だと画面が長くなりすぎるため）。
  const [modesExpanded, setModesExpanded] = useState(false);
  const [voicesExpanded, setVoicesExpanded] = useState(false);
  const [detailSettingsOpen, setDetailSettingsOpen] = useState(false);
  // #10 聞きながら自己採点／キーワード追加（○＝できた, △・✕＝復習へ）
  const gradeCurrent = (kind, opts = {}) => {
    let q = opts.q || current;
    if (!q) return;
    // 解説を読み終えて次の問題の問題文が流れ始めた直後（GRADE_PREV_WINDOW_MS以内）に押した時は、
    // 答えを聞き終えた前の問題に付ける。以前はその時に読んでいる次の問題に付けていたため、
    // まだ答えを聞いていない問題に○が付いていた（耳だけで聞いている時にいちばん起きやすい）。
    const lc = lastCompletedRef.current;
    let toPrev = false;
    if (!opts.forceCurrent && lc && lc.id !== q.id && (phase === PHASES.QUESTION || phase === PHASES.KEYWORD || phase === PHASES.GAP)
      && Date.now() - lc.at < GRADE_PREV_WINDOW_MS && !gradedIdsRef.current.has(lc.id)) {
      const pq = questionsById.get(lc.id);
      if (pq) { q = pq; toPrev = true; }
    }
    if (gradedIdsRef.current.has(q.id)) {
      onToast?.('この問題はすでに記録済みです（二重には記録しません）');
      return;
    }
    gradedIdsRef.current.add(q.id);
    const ok = kind === 'maru';
    // 学習(10・60・300・900)と同じく、grade・selfKindも渡す（Quiz.jsxで過去に実際に踏んだのと
    // 同じ型のバグ——渡さないと○の見直し等のselfKind依存機能から音声の自己採点が一切見えない）。
    // ○の見直し・○の高速回転中はsourceに印を付ける（Session.jsxのisMaruSessionと同じ考え方。
    // maruPool.jsのlastMaruReviewAtが「最後にいつふりかえったか」をここから追跡する）。
    const isMaruAudioSession = audioSessionKindRef.current === 'maruReview' || audioSessionKindRef.current === 'maruFast';
    // K21・M26：想起練習（recallMode／pureRecallOn）で答えた分だけを後から追える印
    // （historyのsourceに残す。○の見直し中は従来どおりmaru-review印を優先する）。
    const recallTagged = !isMaruAudioSession && (recallMode || pureRecallOn);
    const grade = ok ? GRADES.easy : GRADES.again;
    const leechEvent = recordAnswer(q, ok, grade, isMaruAudioSession ? 'maru-review' : (recallTagged ? 'audio-recall' : undefined), kind);
    // B3・B4：GAPに入ってから自己採点するまでの反応時間（答えるまでの迷い）を記録する。
    // forgetting.jsの忘却モデルは変えず、セッションの終わりに声で気づきを伝えるだけに使う。
    // 答えを聞く前（考え中）に付けた時だけ数える。以前は答え・解説を聞いてから付けた時間まで
    // 「答えるまでの時間」として数えていて、聞き流しの読み上げでは意味の無い数字になっていた。
    if (gapEnteredAtRef.current && phase === PHASES.GAP && !toPrev) {
      const latencyMs = Date.now() - gapEnteredAtRef.current;
      setSessionLatencies((prev) => [...prev, { ms: latencyMs, kind }]);
    }
    // 録音学習の型：箱の日程・苦手トラックを動かし、△✕は3問あとにもう一度出す
    if (rec.box) setRecBox((b) => { const nb = rs.gradeBox(b, q.id, kind, Date.now()); rs.saveBox(nb); return nb; });
    if (rec.weak) setRecWeak((w) => { const nw = rs.gradeWeak(w, q.id, kind, dateKey()); rs.saveWeak(nw); return nw; });
    if (rec.reappear && kind !== 'maru' && engine.requeue(q.id, 3)) setTimeout(() => onToast?.('🔁 この問題は3問あとにもう一度出ます'), 1800);
    if (leechEvent === 'became') {
      onToast?.(`⚠️ 要注意（${LEECH_THRESHOLD}回以上の誤答）：「${(q.question || '（図の問題）').slice(0, 20)}」`);
    } else if (leechEvent === 'resolved') {
      onToast?.(`✅ 要注意を脱出！「${(q.question || '（図の問題）').slice(0, 20)}」がマスターになりました`);
    }
    if (kind === 'sankaku' || kind === 'batsu') {
      recordSelfKindCount(q.id, kind).then(setSelfKindCounts);
      // 「○の見直し」中に△・✕へ崩れた＝当初の○は思い違いだった可能性が高いので、
      //   間違いノート（MistakeNote.jsx）で見分けられるよう自動でメモに印を付ける
      //   （Session.jsxと同じ考え方。「高速回転」は対象外——判定基準はSession.jsxに合わせる）。
      if (audioSessionKindRef.current === 'maruReview') {
        const tag = '⚠️見直しで判明：うろ覚えだった可能性';
        const existing = memos[q.id] || '';
        if (!existing.includes(tag)) setMemo(q.id, existing ? `${existing} / ${tag}` : tag);
      }
    }
    setSessionGradedCount((n) => n + 1);
    // #64：連続2回同じ問題を外したら（✕のみ対象。△は中立で数えない）、その場で一度だけ
    //   別の角度から解説を読み直す（immediate retestingの直後フィードバックの考え方）。
    //   このセッション内では同じ問題を二度自己採点できない（上のgradedIdsRefによる二重記録
    //   防止）ため、「連続2回」は今回自身ではなくhistoryに残る直近の記録（前回の
    //   セッションのものでもよい）と突き合わせて判定する——そうしないと、この条件は
    //   セッション内では原理的に一度も満たせない（実装時に気づいた不具合。修正済み）。
    if (kind === 'batsu') {
      const lastForQ = history
        .filter((h) => h.questionId === q.id)
        .sort((a, b) => (b.at || 0) - (a.at || 0))[0];
      if (lastForQ && lastForQ.selfKind === 'batsu' && !rephrasedOnceRef.current.has(q.id)) {
        rephrasedOnceRef.current.add(q.id);
        setHadWrongStreak(true);
        recordRephrase(q.id).catch(() => {}); // 派生#64：週次の弱点ジャーナルの自動チップ化向け記録
        // comparisonsForKeywordは `c.title.includes(kw)` を含む判定のため、空文字を渡すと
        // 「すべての文字列に空文字は含まれる」でCOMPARISONS全件がヒットしてしまう
        // （curTags[0]が無い問題で、無関係な対比が紛れ込むバグになるところだった。実装時に発見）。
        const qTags = effectiveTags(q, links);
        const comp = mindmapData && qTags[0] ? (mindmapData.comparisonsForKeyword(qTags[0])[0] || null) : null;
        const others = comp ? (comp.members || []).filter((m) => m && !(q.question || '').includes(m)).slice(0, 2) : [];
        const angle = others.length ? `似ている「${others.join('」「')}」とはここが違います。` : '';
        setTimeout(() => {
          speak(`念のため、別の角度からもう一度。${angle}${q.explanation || ''}`, {
            rate, pitch: settings.speechPitch || 1, voice: selectedVoice(),
          }).catch(() => {});
        }, 500);
      }
    }
    if (!ok) {
      setSessionWrong((prev) => (prev.some((x) => x.id === q.id) ? prev : [...prev, q]));
      setSessionWrongKinds((prev) => ({ ...prev, [q.id]: kind }));
      // 前の問題に付けた時は、もう次の問題を読んでいるので、その場の誤答理由・一言メモは出さない
      // （聞き終えた時のまとめで分類できる）
      if (!toPrev) setJustGradedWrongId(q.id); // A10：その場で誤答理由を選べるように
      // A9：自己説明ステップ（音声版）。QuestionCard.jsxのwhyPrompt（誤答時に自動で促す）と
      //   同じ考え方を、聞きながらでも使えるよう声でも一言促す。
      setAudioWhy('');
      // 答えを聞く前（問題文・考え中）に✕を付けた時は声では促さない（正解より先に「なぜこの答え」と読んでいた）
      if (!toPrev && (snap.phase === PHASES.ANSWER || snap.phase === PHASES.NOTE)) speak('なぜこの答えだったか、一言メモしておくと、同じ間違いを繰り返しにくくなります。', {
        rate, pitch: settings.speechPitch || 1, voice: selectedVoice(),
      }).catch(() => {});
    } else {
      setJustGradedWrongId(null);
    }
    const which = `${toPrev ? '前の問題' : ''}「${(q.question || '（図の問題）').slice(0, 14)}…」`;
    onToast?.(
      kind === 'maru'
        ? `「○ できた」を${which}に記録しました`
        : kind === 'sankaku'
        ? `「△ あいまい」を${which}に記録（復習に追加）`
        : `「✕ できない」を${which}に記録（復習に追加）`
    );
  };
  // アウトプットで、考え中に答え（四択の番号・○✕）を選ぶ。選んだら合っているかを音と表示で知らせ、
  // 自動で○／✕を付けてから正解・解説へ進む。以前は「解答を見る」しか無く、答えを選ぶ手段が無かった。
  const [outputPick, setOutputPick] = useState(null); // { questionId, idx, correct }
  const pickAnswer = (idx, answerIdx) => {
    if (!current) return;
    const correct = idx === answerIdx;
    setOutputPick({ questionId: current.id, idx, correct });
    beep(1, correct ? 1200 : 420, 90);
    // 自信の度合い：合っていても「たぶん」「勘」なら○にしない（たぶん＝△、勘＝✕で記録する）
    const conf = rec.confidence ? answerConf : 'sure';
    const kindPicked = rs.kindForPick(correct, conf);
    if (rec.confidence && conf !== 'sure') setConfStats((c) => ({ unsure: c.unsure + 1, unsureHit: c.unsureHit + (correct ? 1 : 0) }));
    gradeCurrent(kindPicked, { forceCurrent: true });
    setAnswerConf('sure');
    // 記録のお知らせより後に出す（先に出すと記録のお知らせに上書きされて、正誤が見えなかった）
    onToast?.(correct
      ? (kindPicked === 'maru' ? '⭕ 正解です（○を記録）' : `⭕ 正解でしたが「${conf === 'maybe' ? 'たぶん' : '勘'}」なので${kindPicked === 'sankaku' ? '△' : '✕'}で記録します`)
      : '❌ ちがいます（✕を記録・正解を読みます）');
    engine.resumeManual();
  };
  // 声コマンド「全部できた」：今の問題から最後までをまとめて○にし、そこで終える（新規#9）。
  // 長い移動中に最後まで聞き終えた時用。すでに△・✕を付けた問題を○で上書きしない
  // （以前は「害はない」として重ねて記録しており、付けたばかりの✕が○に書き換わっていた）。
  const gradeRestAsMaru = () => {
    // エンジンが実際に読んでいる束から取る（間違えた問題を聞いている途中で画面側の束だけ変わっている時、
    // 以前は聞いていない別の問題まで○にしていた）。すでに自己採点した問題は上書きしない。
    const remaining = engine.getPlanDisplays().slice(index).filter((d) => d?.q && !gradedIdsRef.current.has(d.q.id));
    remaining.forEach((d) => { gradedIdsRef.current.add(d.q.id); recordAnswer(d.q, true, GRADES.easy, undefined, 'maru'); });
    setSessionGradedCount((n) => n + remaining.length);
    onToast?.(`○ 残り${remaining.length}問をまとめて記録しました`);
    engine.finishNow();
  };
  const toggleCurrentBookmark = () => {
    const q = current;
    if (!q) return;
    toggleBookmark(q.id);
    onToast?.(bookmarks[q.id] ? 'ブックマークを解除しました' : '🔖 ブックマークに追加しました（後で見直す）');
  };
  // #16：自分の言葉で言い直す練習の録音（MediaRecorder、端末内のみ）。
  const [selfVoiceNotes, setSelfVoiceNotes] = useState([]);
  useEffect(() => { storage.loadSelfVoiceNotes().then(setSelfVoiceNotes); }, []);
  const [recordingOn, setRecordingOn] = useState(false);
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const startSelfVoiceRecording = async (promptOverride) => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      onToast?.('この端末・ブラウザは録音に対応していません');
      return;
    }
    // H13・J20：「教えるモード」・誤答理由の自己分析、録音前に促す一言を読む。
    const framing = promptOverride || (teachModeOn ? '🧑‍🏫 これから後輩に教えるつもりで説明してください。' : null);
    if (framing) {
      onToast?.(framing);
      speak(framing.replace(/^[^぀-ヿ一-鿿]+/, ''), { rate, pitch: settings.speechPitch || 1, voice: selectedVoice() }).catch(() => {});
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recordStartAtRef.current = Date.now();
      mr.ondataavailable = (e) => { if (e.data.size > 0) recordedChunksRef.current.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, { type: mr.mimeType || 'audio/webm' });
        const qid = current?.id;
        if (qid) storage.saveSelfVoiceNote(qid, blob).then(setSelfVoiceNotes);
        onToast?.('🎙️ 録音しました。「▶ 自分の説明を聞く」で聞き比べられます');
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecordingOn(true);
    } catch (e) {
      onToast?.('マイクを使えませんでした（許可を確認してください）');
    }
  };
  const stopSelfVoiceRecording = () => {
    try { mediaRecorderRef.current?.stop(); } catch (e) { /* noop */ }
    setRecordingOn(false);
    // H14：無音そのものは検知できないため、代わりに「説明が短く終わった」ことを
    // 詰まりの手がかりとして使う（できないことをできるふりにしない、簡易な代替指標）。
    if (recordStartAtRef.current && Date.now() - recordStartAtRef.current < 2000) {
      onToast?.('🤔 説明が短く終わりました。ここが理解の穴かもしれません。');
    }
  };
  const playSelfVoiceNote = (questionId) => {
    const note = selfVoiceNotes.find((n) => n.questionId === questionId);
    if (!note) return;
    try {
      const url = URL.createObjectURL(note.blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      audio.play().catch(() => {});
    } catch (e) { /* noop */ }
  };
  // 読み方の手動補正辞書（例：「経穴」→「けいけつ」）
  const addPronunciationFix = () => {
    const term = pfTerm.trim();
    const reading = pfReading.trim();
    if (!term || !reading) return;
    const cur = { ...(settings.pronunciationFixes || {}) };
    cur[term] = reading;
    updateSettings({ pronunciationFixes: cur });
    appendPronunciationReportLog({ term, reading }).then(setPronReportLog);
    setPfTerm('');
    setPfReading('');
    onToast?.(`「${term}」→「${reading}」を登録しました`);
  };
  // 盲目の受験生からの改善提案#8：文字入力が必要な設定（読み方の手動補正等）を、
  // 既存のlistenOnce（声コマンドと同じ仕組み）で声でも埋められるようにする。
  // customWords/parseVoiceCommandを経由せず、聞き取った生のテキストをそのまま使う
  // だけなので、voiceCommand.js側に新しい関数は要らない。
  const dictateInto = (setter, label) => {
    if (!isVoiceCommandSupported()) { onToast?.('この端末・ブラウザは音声入力に対応していません'); return; }
    onToast?.(`🎙️ ${label}を話してください`);
    listenOnce({
      onResult: (text) => { if (text) setter(text.trim()); },
      onError: () => onToast?.('聞き取れませんでした'),
    });
  };
  const removePronunciationFix = (term) => {
    const cur = { ...(settings.pronunciationFixes || {}) };
    delete cur[term];
    updateSettings({ pronunciationFixes: cur });
  };
  // 問題にタグを付ける（links[q.id].keywords＝自分で付けたタグ。問題データにもとからあるタグ＝q.tags は外せない）。
  // 以前は「キーワード追加」で付けるだけで、付いているタグが見えず、外すこともできなかった。
  const addTag = (word) => {
    const q = current;
    const kw = String(word ?? tagInput).trim().replace(/^#/, '');
    if (!q || !kw) return;
    const cur = (links[q.id]?.keywords) || [];
    if ((q.tags || []).includes(kw) || cur.includes(kw)) { onToast?.(`「${kw}」はもう付いています`); setTagInput(''); return; }
    setLink(q.id, { keywords: [...cur, kw] });
    setTagInput('');
    onToast?.(`🏷️「${kw}」のタグを付けました（検索のキーワードで選べます）`);
  };
  const removeTag = (kw) => {
    const q = current;
    if (!q) return;
    const cur = (links[q.id]?.keywords) || [];
    setLink(q.id, { keywords: cur.filter((k) => k !== kw) });
    onToast?.(`「${kw}」のタグを外しました`);
  };

  if (!isSpeechSupported()) {
    return (
      <div className="view">
        <h2 className="view-title">音声学習</h2>
        <div className="empty">
          <div className="ico">🔇</div>
          <p>この端末では読み上げを使えません。</p>
          <p className="inline-note">アプリ版で出ている時は、最新のアプリに更新してください。ブラウザ版なら Chrome・Safari など最新のブラウザでお試しください。</p>
        </div>
      </div>
    );
  }

  // A3：基礎タスク完了直後のマネージャービュー（Session.jsx・Quiz.jsxと同じ共有コンポーネント）。
  if (audioBufferAwaitingReview && audioBufferPlan) {
    return (
      <ManagerReview
        buffer={audioBufferPlan}
        onDecide={(completed, note) => {
          const usage = resolveBufferUsage(completed);
          setAudioBufferUsage(usage);
          setAudioBufferAwaitingReview(false);
          onToast?.(note ? `記録しました（${note}）` : '記録しました');
        }}
      />
    );
  }

  const rateOptions = [0.7, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0];
  const sleepOptions = [0, 5, 10, 15, 20, 30];
  const kwLike = source === 'keyword' || source === 'daily' || source === 'weak';
  const goalOptions = [0, 10, 30, 60, 100];
  // よく使うモードほど上に表示（使った回数、settings.audioModeUsage に保存）
  const modeUsage = settings.audioModeUsage || {};
  const sortedModes = MODES.slice().sort((a, b) => (modeUsage[b.id] || 0) - (modeUsage[a.id] || 0));

  // 「詳しくしぼり込む」の中で使っている条件の数（閉じていても使っていると分かるように）
  const searchMoreActive = [bookmarkOnly, newOnly, recentOnlyFilter, derivedOnly, oxOnly, rotateSubjects.length > 0,
    leechFirst, audioNewPct != null, !!recentOnly, minRisk > 0, !!riskTopN, minWrong > 0].filter(Boolean).length;
  // 聞き終えた時の見出しに使う「何を聞いていたか」。以前は自己採点の数だけで決めていて、
  // 誤答・△✕を15問聞いても「すきま学習（15問）完了！」と出ていた。
  function finishedSessionLabel() {
    const k = audioSessionKindRef.current;
    if (k && REVIEW_TITLE_PREFIX[k]) return REVIEW_TITLE_PREFIX[k];
    if (quickMinuteActiveRef.current != null) return `${quickMinuteActiveRef.current}分だけ`;
    if (mode > 0) return MODES.find((m) => m.id === mode)?.title || '連結学習';
    if (source === 'review') return '誤答・△✕';
    if (source === 'filter' && newOnly) return 'まだ解いていない問題';
    if (source === 'bodyLocation') return '体の場所法';
    if (source === 'confusingPairs') return '紛らわしいペア';
    if (source === 'homophone') return '同じ読みの経穴ドリル';
    if (source === 'homework') return '宿題リプレイ';
    if (filterSubject) return filterSubject;
    return '読み上げ';
  }

  return (
    <div className="view">
      <h2 className="view-title">音声学習 × 連結学習</h2>
      <NativeTtsWarning />
      <p className="view-desc">
        「問題 →（間）→ 正解と解説」を自動で読み上げます。連結の工夫で、ひとつの言葉を
        いろいろな角度から耳で覚えられます。
      </p>

      {/* 黄色い丸「◯✕生理学問題集 第5版」（2026-12-05・ユーザー指定。題の文言はユーザー指定のまま） */}
      <button
        type="button"
        className="seiri-book-pill"
        disabled={seiriBookList.length === 0}
        onClick={startSeiriBook}
      >
        <span className="seiri-book-pill-main">{SEIRI_BOOK_TITLE}</span>
        <span className="seiri-book-pill-sub">{SEIRI_BOOK_ADDED}</span>
        <span className="seiri-book-pill-count">{seiriBookPillCount}</span>
      </button>

      <button
        type="button"
        className="daily-wrong-pill"
        disabled={dailyWrongPick.pool.length === 0}
        onClick={() => startDailyWrongPill()}
      >
        <span className="daily-wrong-pill-main">{dailyWrongPick.manual ? '🔴 選んだ科目で誤答・△✕を聞く' : '🔴 今日の科目で誤答・△✕を聞く'}</span>
        <span className="daily-wrong-pill-sub">
          {dailyWrongPick.pool.length === 0
            ? `${dailyWrongPick.subject}・まだ誤答がありません`
            : dailyWrongPick.fallback
            ? `今日の${dailyWrongPick.todaySubject}は誤答なし → ${dailyWrongPick.subject}・${dailyWrongPick.pool.length}問`
            : `${dailyWrongPick.subject}・${dailyWrongPick.pool.length}問`}
        </span>
      </button>

      {/* 2時間コース（25分勉強＋5分休憩×4回）と、科目を手で選ぶ箱（2026-11-27・ユーザー指定） */}
      {pillCourse ? (
        <PillCourseStatus
          course={pillCourse}
          playing={playing}
          onStop={() => {
            const onBreak = COURSE_PHASES[pillCourse.phaseIndex]?.type === 'break';
            endPillCourse(false);
            onToast?.(onBreak ? '⏱️ 2時間コースをやめました（▶で続きから再生できます）' : '⏱️ 2時間コースをやめました（再生はそのまま）');
          }}
        />
      ) : (
        <button
          type="button"
          className="btn block pill-course-start"
          disabled={dailyWrongPick.pool.length === 0}
          onClick={() => startDailyWrongPill({ course: true })}
        >
          ⏱️ 2時間コースで聞く（25分勉強＋5分休憩×4回）
        </button>
      )}
      <div className="pill-subjects" role="group" aria-label="科目を選ぶ（誤答・△✕の数）">
        {SUBJECT_TAG_NAMES.map((subj, i) => {
          const isAuto = subj === subjectAt(dailySubjectState.index);
          const selected = subj === dailyWrongPick.subject;
          const n = pillCounts.get(subj) || 0;
          return (
            <button
              key={subj}
              type="button"
              className={`pill-subject${selected ? ' active' : ''}`}
              aria-pressed={selected}
              onClick={() => choosePillSubject(subj)}
            >
              <span className="pill-subject-no">{i + 1}{isAuto ? '・今日' : ''}</span>
              <span className="pill-subject-name">{subj}</span>
              <span className="pill-subject-n">{n ? `${n}問` : '誤答なし'}</span>
            </button>
          );
        })}
      </div>
      <p className="inline-note" style={{ marginTop: 4 }}>
        今日の科目は1日ごとに1▶2▶3…と進みます。箱を押すとその科目の誤答・△✕に切り替わります（今日のあいだだけ。「今日」の箱を押すと自動に戻ります）。
      </p>

      {/* 録音学習の型（2026-11-27）：今日の再生リスト・安全の注意・目で解く日・設定 */}
      <Suspense fallback={null}>
        <RecStudyCard
          rec={rec}
          updateRec={updateRec}
          voices={voices}
          mainVoiceURI={selectedVoice()?.voiceURI || ''}
          slots={recSlots}
          day={dayNow}
          onStart={startRecTrack}
          onReviewOnly={setReviewOnlyToday}
          lastEyeAt={lastEyeAt}
          lastFullExamAt={lastFullExamAt}
          secPerItem={(readTimes * estimateAudioSeconds(1, { rate: spokenRate, gapSeconds: estGap, nextGapSeconds: estNextGap, pace: audioPace }))}
          measured={!!(audioPace && audioPace.n >= 5)}
          onEye={(target) => { updateRec({ lastEyeAt: Date.now() }); onNavigate && onNavigate(target); }}
        />
      </Suspense>

      <div className="card ear-guide-card" style={{ marginBottom: 10 }}>
        <button type="button" className="ear-guide-toggle" aria-expanded={earGuideOpen} onClick={() => setEarGuideOpen((o) => !o)}>
          📖 耳学ガイド（効果・メリット・デメリット）<span aria-hidden="true">{earGuideOpen ? '▲' : '▼'}</span>
        </button>
        {earGuideOpen && (
          <Suspense fallback={<p className="hint">読み込み中…</p>}>
            <EarGuideCard />
          </Suspense>
        )}
      </div>

      <div className="card ear-guide-card" style={{ marginBottom: 10 }}>
        <button type="button" className="ear-guide-toggle" aria-expanded={planGuideOpen} onClick={() => setPlanGuideOpen((o) => !o)}>
          🧭 音声学習の回し方（1日の量・聞き方・週の回し方）<span aria-hidden="true">{planGuideOpen ? '▲' : '▼'}</span>
        </button>
        {planGuideOpen && (
          <Suspense fallback={<p className="hint">読み込み中…</p>}>
            <StudyPlanGuideCard />
          </Suspense>
        )}
      </div>

      {builtPlan.length > 0 && (
        <button type="button" className="btn ghost sm block" style={{ marginBottom: 10 }} onClick={() => scrollToEl(playerRef.current)}>
          🎧 再生ボタン（プレーヤー）へ移る
        </button>
      )}
      {loadAudioHistory().length > 0 && (
        <button type="button" className="btn ghost sm block" style={{ marginBottom: 10 }} onClick={openAudioHistoryPanel}>
          🕘 再生履歴・💾保存した所を開く
        </button>
      )}
      <div className="card" style={{ marginBottom: 12 }}>
        <button type="button" className="btn ghost sm block" aria-expanded={tracksOpen} onClick={() => setTracksOpen((v) => !v)}>
          ⬇️ この束を音声ファイルにして何度も聞く<span aria-hidden="true">{tracksOpen ? '▲' : '▼'}</span>
        </button>
        {tracksOpen && (
          <Suspense fallback={<p className="hint">読み込み中…</p>}>
            <AudioTracksCard
              makeRequest={makeTrackRequest}
              questionCount={trackCount}
              rate={rate}
              onToast={onToast}
            />
          </Suspense>
        )}
      </div>
      <StopLogCard />

      {streak > 0 && (
        <div className={`streak-card${studiedToday ? ' lit' : ''}`} style={{ marginBottom: 12 }}>
          <span className="streak-flame">🔥</span>
          <span className="streak-main"><strong>{streak}</strong>日連続</span>
          <span className="streak-sub">{studiedToday
            ? '今日も学習済み！'
            : goalHeardCount > 0
            ? `この束で${goalHeardCount}問聞きました。○△✕を付けると学習日に数えます`
            : '今日まだ未学習。1問でも解いて継続！'}</span>
        </div>
      )}

      {streakBreakReasonLabel && (
        <div className="card" style={{ marginBottom: 10 }}>
          きのうは『{streakBreakReasonLabel}』だったんですね。気にせず、今日は無理せず1問からいきましょう。
        </div>
      )}

      {/* 新規8：完了時に1つ目立つ見出しカードを出す（学習10・60・300・900の.sess-doneと同じ考え方。
          どのsource分岐で終わったかに関わらず、ここで一括して出す） */}
      {snap.finished && total > 0 && (() => {
        const graded = sessionGradedCount;
        const doneIco = graded >= 900 ? '🏆' : graded >= effectiveDailyGoal ? '🎉' : graded >= 60 ? '✅' : '🔁';
        const doneTitle = graded >= 900
          ? '1周（900問）終了！'
          : graded >= effectiveDailyGoal
          ? `今日の目標 ${effectiveDailyGoal}問 達成！`
          : graded >= 60
          ? '1セット（60問）完了！'
          : `${trackActive?.name || finishedSessionLabel()}（${rs.uniqueQuestionCount(engine.getPlanDisplays()) || total}問）を聞き終えました`;
        return (
          <div className="card sess-done" style={{ marginBottom: 12 }}>
            <div className="sess-done-ico">{doneIco}</div>
            <h2 style={{ textAlign: 'center' }}>{doneTitle}</h2>
            <p className="view-desc" style={{ textAlign: 'center' }}>
              おつかれさまでした。全{rs.uniqueQuestionCount(engine.getPlanDisplays()) || total}問・聞き終えた{goalHeardCount}問・自己採点{graded}問。
            </p>
            {rec.confidence && confStats.unsure > 0 && (
              <p className="inline-note" style={{ textAlign: 'center', marginTop: 0 }}>
                「たぶん」「勘」で答えた問題 {confStats.unsure}問（うち当たっていた {confStats.unsureHit}問）。当たっていても○にはしていません。
              </p>
            )}
            {trackActive?.kind === 'new' && (
              <p className="inline-note" style={{ textAlign: 'center', marginTop: 0 }}>
                今日の新しい問題：{Math.min(rs.NEW_LISTENS_PER_DAY, recDay.newListens)} / {rs.NEW_LISTENS_PER_DAY}回
              </p>
            )}
            {graded === 0 && goalHeardCount > 0 && (
              <p className="inline-note" style={{ textAlign: 'center', marginTop: 0 }}>
                聞いただけの問題は、学習日・今日の目標には数えていません。○△✕を付けると記録に残ります。
              </p>
            )}
            {graded > 0 && (
              <p className="inline-note" style={{ textAlign: 'center', marginTop: 0 }}>
                ○ {Math.max(0, graded - sessionWrong.length)}問・△✕ {sessionWrong.length}問
                （正答率 約{Math.round((Math.max(0, graded - sessionWrong.length) / graded) * 100)}%）
              </p>
            )}
            {/* 聞き終えたあとにすることを、まとめのすぐ下に置く（以前は、もう一度・誤答の分類などが
                画面のずっと下にあり、聞き終えた人の目に入らなかった） */}
            <div className="btn-row" style={{ marginTop: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              {sessionWrong.length > 0 && (
                <button className="btn accent sm" onClick={replayWrongOnly}>🔁 △✕の{sessionWrong.length}問だけもう一度</button>
              )}
              <button className="btn sm" onClick={replayFromStart}>▶ 最初からもう一度聞く</button>
            </div>
            {/* 聞いている最中は番号だけ覚えておき、あとでまとめて○△✕を付ける（録音学習の型） */}
            {(() => {
              const rows = engine.getPlanDisplays().filter((d) => d && d.q && !d.reappear && !d.mixed && d.pass !== 2 && !d.block2)
                .map((d, i) => ({ q: d.q, no: i + 1 })).filter((r) => !gradedIdsRef.current.has(r.q.id));
              const seen = new Set();
              const uniq = rows.filter((r) => (seen.has(r.q.id) ? false : (seen.add(r.q.id), true)));
              if (!uniq.length) return null;
              return (
                <details className="rec-later" style={{ marginTop: 10, textAlign: 'left' }}>
                  <summary>📝 まだ印を付けていない{uniq.length}問に、まとめて○△✕を付ける</summary>
                  <p className="inline-note">聞いている間は番号だけ覚えておき、ここでまとめて付けられます。「たぶん」「勘」は△・✕にしましょう。</p>
                  <ol className="rec-later-list">
                    {uniq.slice(0, 40).map((r) => (
                      <li key={r.q.id}>
                        <span className="rec-later-no">{r.no}問目</span>
                        <span className="rec-later-text">{(r.q.question || '（図の問題）').slice(0, 34)}</span>
                        <span className="rec-later-btns">
                          <button type="button" className="sg-btn ok" aria-label={`${r.no}問目を○`} onClick={() => { gradeCurrent('maru', { q: r.q, forceCurrent: true }); setLaterTick((n) => n + 1); }}>○</button>
                          <button type="button" className="sg-btn mid" aria-label={`${r.no}問目を△`} onClick={() => { gradeCurrent('sankaku', { q: r.q, forceCurrent: true }); setLaterTick((n) => n + 1); }}>△</button>
                          <button type="button" className="sg-btn ng" aria-label={`${r.no}問目を✕`} onClick={() => { gradeCurrent('batsu', { q: r.q, forceCurrent: true }); setLaterTick((n) => n + 1); }}>✕</button>
                        </span>
                      </li>
                    ))}
                  </ol>
                </details>
              );
            })()}
            {/* 派生#41：直前が「◯分だけ」のミニセッションだった時だけ出す */}
            {quickMinuteActiveRef.current != null && (
              <button
                className="btn accent sm block"
                style={{ marginTop: 8 }}
                onClick={() => startQuickMinute(5)}
              >
                ▶ もう5分だけ続ける
              </button>
            )}
          </div>
        );
      })()}

      {/* A3：3分の2バッファ術の振り返り後、バッファ枠（ご褒美復習／積み残し消化）へ続ける */}
      {audioBufferUsage && audioBufferPlan && (
        <div className="card" style={{ marginBottom: 10 }}>
          <div className="section-label" style={{ marginTop: 0 }}>🧩 バッファ枠：{bufferUsageLabel(audioBufferUsage)}</div>
          <p className="inline-note" style={{ marginTop: 0 }}>ハリオ：「{harioBufferEncourage(audioBufferUsage)}」</p>
          <button
            className="btn primary block lg"
            onClick={() => {
              rebuildStop();
              if (audioBufferUsage === 'review') {
                setSource('review');
                setCustomReviewIds(null);
                setFilterSubject('');
              } else {
                // 積み残し消化：同じ条件のまま続きの束へ（もう一度と同じローテーション方式）
                setReviewOffsetPersist((off) => off + (reviewTarget || audioBufferPlan.baseTaskQuestionCount));
              }
              setReviewTarget(audioBufferPlan.bufferQuestionCount || null);
              setSessionGradedCount(0);
              setSessionWrong([]);
              setSessionWrongKinds({});
              setSessionLatencies([]);
              setVoiceAnswerStats({ attempts: 0, matched: 0 });
              setAudioBufferPlan(null);
              setAudioBufferUsage(null);
              requestAutoPlay();
            }}
          >
            🧩 バッファ枠（約{audioBufferPlan.bufferMinutes}分・{audioBufferPlan.bufferQuestionCount}問）を音声で始める
          </button>
          <button className="btn ghost sm block" style={{ marginTop: 6 }} onClick={() => { setAudioBufferPlan(null); setAudioBufferUsage(null); }}>
            今日はここまでにする
          </button>
        </div>
      )}

      {masteredCount > 0 && (
        <div className="card" style={{ marginBottom: 10 }}>
          🏆 マスター済み累計 <strong>{masteredCount}</strong> 問
          <div className="weekbar" title="直近7日の読み上げ量" style={{ marginTop: 6 }}>
            {weeklyAudio.map((c, i) => (
              <span key={i} className="weekbar-col">
                <i style={{ height: `${Math.round((c / weeklyAudioMax) * 100)}%` }} />
              </span>
            ))}
            <span className="weekbar-label">7日</span>
          </div>
        </div>
      )}

      {/* K21：想起練習（recallMode／pureRecallOn）限定の今週・先週の比較 */}
      {(recallWeekStats.thisCount > 0 || recallWeekStats.lastCount > 0) && (
        <div className="card" style={{ marginBottom: 10 }}>
          <div className="section-label" style={{ marginTop: 0 }}>🔁 想起練習の週次比較</div>
          <p className="inline-note" style={{ marginTop: 0 }}>
            今週：{recallWeekStats.thisCount}問{recallWeekStats.thisAcc != null ? `（正答率約${recallWeekStats.thisAcc}%）` : ''}
            先週：{recallWeekStats.lastCount}問{recallWeekStats.lastAcc != null ? `（正答率約${recallWeekStats.lastAcc}%）` : ''}
          </p>
        </div>
      )}

      {balanceWarning.hasWarning && (
        <div className="card" style={{ borderLeft: '4px solid var(--wrong)' }}>
          <div className="section-label" style={{ marginTop: 0 }}>⚖️ 科目バランスの偏りに注意</div>
          <p className="inline-note" style={{ marginTop: 0 }}>
            他の科目は平均{formatPercent(balanceWarning.avgAccuracy)}前後で解けているのに、次の科目だけ極端に低いままです。
          </p>
          <div className="btn-row" style={{ flexWrap: 'wrap' }}>
            {balanceWarning.weakSubjects.map((s) => (
              <button key={s.subject} className="chip" onClick={() => applyFilter({ subject: s.subject })}>
                {s.subject}<span className="inline-note" style={{ marginLeft: 4 }}>（{formatPercent(s.accuracy)}）</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {focusSubject && source !== 'review' && (
        <p className="inline-note" style={{ marginBottom: 10 }}>
          🧭 たまには苦手分野の「{focusSubject.subject.name}」の読み上げにも挑戦してみましょう（{focusSubject.reason}）。
          <button className="btn ghost sm" style={{ marginLeft: 8 }} onClick={() => applyFilter({ subject: focusSubject.subject.name })}>この科目にしぼる</button>
        </p>
      )}

      {forgettingPick && (
        <div className="card">
          <div className="section-label" style={{ marginTop: 0 }}>🧠 忘れそうな1問</div>
          <p className="inline-note" style={{ marginTop: 0 }}>
            「{(forgettingPick.question.question || '（図の問題）').slice(0, 40)}」の保持率は約{Math.round(forgettingPick.retrievability * 100)}%まで下がってきています。
          </p>
          <button className="btn ghost sm" onClick={() => { startReviewSource(); setCustomReviewIds([forgettingPick.question.id]); }}>
            🔊 この問題を今すぐ音声で確認する
          </button>
        </div>
      )}

      {lastSessionMisses.length > 0 && (
        <button
          className="btn block"
          style={{ marginBottom: 10 }}
          onClick={() => { startReviewSource(); setCustomReviewIds(lastSessionMisses.map((q) => q.id)); }}
        >
          📚 さっきの学習で間違えた{lastSessionMisses.length}問をすぐ読み上げ
        </button>
      )}

      {reviewPool.length >= 3 && source !== 'review' && (
        <div className="card" style={{ borderColor: 'var(--accent)' }}>
          <div className="section-label" style={{ marginTop: 0 }}>🎯 今日のおすすめ</div>
          <p style={{ margin: '4px 0 10px' }}>
            間違えた問題（△・✕、念のため確認を含む）が <strong>{reviewPool.length}問</strong> たまっています。
            先に復習すると定着しやすくなります。
          </p>
          <button className="btn accent" onClick={startReviewSource}>🔁 間違えた問題を読み上げる</button>
        </div>
      )}

      {/* よく使う「科目×件数」の組み合わせ（2回以上使ったものだけ、上位3件） */}
      {source !== 'review' && !(source === 'filter' && newOnly) && topCombos(audioLog).length > 0 && (
        <div className="chip-row" style={{ marginBottom: 10 }}>
          <span className="section-hint">よく使う組み合わせ：</span>
          {topCombos(audioLog).map((c, i) => (
            <button
              key={i}
              className="chip"
              onClick={() => {
                startReviewSource();
                if (c.subject) setFilterSubject(c.subject);
                setReviewTarget(c.target);
              }}
            >
              {c.subject || '全科目'}×{c.target ?? 'すべて'}（{c.count}回）
            </button>
          ))}
        </div>
      )}
      {/* 改善案i4：2回以上使った組み合わせがまだ無い時は、直近1回だけの組み合わせを薄く案内する
          （「よく使う」ではないと分かるよう、chip ghostで控えめに表示） */}
      {source !== 'review' && !(source === 'filter' && newOnly) && topCombos(audioLog).length === 0 && recentCombo(audioLog) && (
        <div className="chip-row" style={{ marginBottom: 10 }}>
          <span className="section-hint">直近の組み合わせ：</span>
          {(() => {
            const c = recentCombo(audioLog);
            return (
              <button
                className="chip ghost"
                onClick={() => {
                  startReviewSource();
                  if (c.subject) setFilterSubject(c.subject);
                  setReviewTarget(c.target);
                }}
              >
                {c.subject || '全科目'}×{c.target ?? 'すべて'}
              </button>
            );
          })()}
        </div>
      )}

      {/* すぐ始めるメニュー（隙間時間・記憶術・本番想定・就寝前）。4枚のカードが並んで再生ボタンが
          ずっと下になっていたので、開いた時だけ出す。 */}
      <div className="card" style={{ marginBottom: 10 }}>
        <button
          className="btn ghost sm block"
          aria-expanded={quickMenuOpen}
          onClick={() => setQuickMenuOpen((v) => !v)}
        >
          🚀 すぐ始める（5分だけ・記憶術・本番想定・就寝前） {quickMenuOpen ? '▲' : '▼'}
        </button>
      </div>
      {quickMenuOpen && (
        <>
      {/* #41：通勤・隙間時間向けの「◯分だけ」ミニセッション（検索・設定を経由せず即開始） */}
      <div className="card" style={{ marginBottom: 10 }}>
        <div className="section-label" style={{ marginTop: 0 }}>🚃 隙間時間に</div>
        <p className="inline-note" style={{ marginTop: 0 }}>まだ解いていない問題から、今すぐ短いミニセッションを始めます。</p>
        <div className="btn-row">
          <button className="btn sm" onClick={() => startQuickMinute(5)}>5分だけ</button>
          <button className="btn sm" onClick={() => startQuickMinute(10)}>10分だけ</button>
        </div>
      </div>

      {/* 盲目の受験生からの改善提案（2026-11-15）：検索条件を経由しない単発の記憶術モード */}
      <div className="card" style={{ marginBottom: 10 }}>
        <div className="section-label" style={{ marginTop: 0 }}>🧠 記憶術モード</div>
        <div className="btn-row" style={{ flexWrap: 'wrap' }}>
          <button
            className="btn sm"
            onClick={() => startSimpleSource('bodyLocation', '🧘 体の場所法で読み上げます。触って位置を確認しながら聞いてください')}
          >
            🧘 体の場所法（八会穴）
          </button>
          <button
            className="btn sm"
            onClick={() => startSimpleSource('confusingPairs', `😵 紛らわしい名前のペアを${CONFUSING_PAIRS.length}組確認します`)}
          >
            😵 紛らわしいペア（{CONFUSING_PAIRS.length}組）
          </button>
          <button
            className="btn sm"
            disabled={!homophoneInfo}
            onClick={() => startSimpleSource('homophone', `🈁 同じ読みの経穴を${homophoneInfo ? homophoneInfo.groups.length : ''}組、聞き分けます`)}
          >
            🈁 同じ読みの経穴ドリル{homophoneInfo ? `（${homophoneInfo.groups.length}組）` : '（読み込み中）'}
          </button>
          {homeworkIds.length > 0 && (
            <button
              className="btn sm"
              onClick={() => startSimpleSource('homework', `🏠 宿題リプレイ：あとで調べるに登録した${homeworkIds.length}問を読み直します`)}
            >
              🏠 宿題リプレイ（{homeworkIds.length}問）
            </button>
          )}
        </div>
        <p className="inline-note" style={{ marginTop: 6 }}>
          体の場所法：頭→顔→首→肩→胸→お腹→腰→太もも→膝→すね→足の順に経穴を配置して読みます。
          同じ読みの経穴ドリル：少海・小海・照海のように読みが同じ経穴を、組ごとに「いくつある？」→1つずつ「どの字？」と聞き分けます。
          宿題リプレイ：「📌 あとで調べる」に登録してから一晩（12時間）以上経った問題だけを優先して読み直します。
        </p>
        {source === 'bodyLocation' && (
          <Opt
            on={keiketsuRecallOn}
            onToggle={() => setKeiketsuRecallOn((v) => !v)}
            title="🔁 経穴名・経絡も声に出してから聞く（双方向）"
            desc="「ここは◯◯です。経穴名と、経絡は？」と先に声に出してから、両方まとめて正解を聞きます。"
          />
        )}
      </div>

      {/* G11・G12：音声版の本番想定モード（午前/午後と同じ科目別配分で連続出題。自己採点のみ・参考スコア） */}
      <div className="card" style={{ marginBottom: 10 }}>
        <div className="section-label" style={{ marginTop: 0 }}>⏱ 本番想定モード</div>
        <p className="inline-note" style={{ marginTop: 0 }}>
          本番と同じ科目別配分（午前/午後）で連続出題します。自己採点のみで進み、合格ラインは
          あくまで参考（配分自体は公式資料で確認中の値です）。
        </p>
        <div className="btn-row">
          <button className="btn sm" onClick={() => startMockExam('am')}>午前の配分で始める</button>
          <button className="btn sm" onClick={() => startMockExam('pm')}>午後の配分で始める</button>
        </div>
      </div>

      {/* 模試の日の誤答・△✕（2026-12-11・ユーザー指定） */}
      <div className="card" style={{ marginBottom: 10 }}>
        <div className="section-label" style={{ marginTop: 0 }}>📝 模試の日の誤答・△✕</div>
        {mockDayList.length === 0 ? (
          <p className="inline-note" style={{ margin: 0 }}>まだ模試の記録がありません。模試を解くと、その日に間違えた・△・✕の問題をここで聞けます。</p>
        ) : (
          <>
            <p className="inline-note" style={{ marginTop: 0 }}>
              模試の日に、模試で間違えた・答えなかった問題と、その日に△・✕を付けた（不正解だった）問題をまとめて聞きます。
              {isNativeApp() ? '聞き始めたら、プレーヤーの下の「⬇️ この束を音声ファイルにして何度も聞く」で、同じ束を音声ファイルにできます（ダウンロード）。' : '音声ファイルにする（ダウンロード）のはアプリ版（Android）だけです。'}
            </p>
            <label className="inline-note" htmlFor="mockday-pick">模試の日</label>
            <select id="mockday-pick" className="input" value={mockDaySel} onChange={(e) => { setMockDayPick(e.target.value); setMockIdsText(''); }} style={{ marginBottom: 8 }}>
              {mockDayList.map((d) => (
                <option key={d.day} value={d.day}>{mockDayLabel(d.day)}　{d.modes.join('・') || '模試'}{d.count > 1 ? `（${d.count}回）` : ''}</option>
              ))}
            </select>
            <button className="btn sm" disabled={mockDayIds.length === 0} onClick={() => startMockDayAudio(mockDaySel)}>
              {mockDayIds.length > 0 ? `▶ ${mockDayIds.length}問を聞く` : '間違えた・△・✕の問題はありません'}
            </button>
            {mockDayIds.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <button className="btn sm" onClick={copyMockDayIds}>📋 ダウンロード用の音声に使う問題idをコピー</button>
                <p className="inline-note" style={{ marginBottom: 0 }}>
                  GitHub の Actions「Make audio (VOICEVOX)」の「ids」の欄に貼ると、この{mockDayIds.length}問だけのダウンロード用の音声（VOICEVOXの声・20問ずつ2回）を作れます。
                  「name」はファイル名なので、例えば mockday に変えると分かりやすくなります。
                </p>
                {mockIdsText && (
                  <textarea className="input" readOnly value={mockIdsText} rows={3} style={{ width: '100%', marginTop: 6 }} onFocus={(e) => e.target.select()} aria-label="問題id（長押しで選んでコピー）" />
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* #17・#18：就寝前まとめ復習（その日に解いた問題だけを短く読み直し、自動終了タイマー付き） */}
      <div className="card" style={{ marginBottom: 10 }}>
        <div className="section-label" style={{ marginTop: 0 }}>🌙 就寝前まとめ復習</div>
        <p className="inline-note" style={{ marginTop: 0 }}>今日解いた問題だけを短く読み直します。寝る前の軽い復習に。睡眠を削ってまで続けないよう、時間になったら自動で終了します。</p>
        <div className="btn-row">
          <button className="btn sm" onClick={() => startBedtimeReview(15)}>15分で終了</button>
          <button className="btn sm" onClick={() => startBedtimeReview(20)}>20分で終了</button>
          <button className="btn sm" onClick={() => startBedtimeReview(30)}>30分で終了</button>
        </div>
      </div>

        </>
      )}

      {/* 上部の検索（科目名・ジャンル・キーワードでしぼり込む） */}
      <div className="card audio-search">
        <div className="section-label" style={{ marginTop: 0 }}>🔍 検索（しぼり込み）</div>
        <div className="search-grid">
          <label className="mini-field">
            <span>科目名</span>
            <select value={filterSubject} onChange={(e) => applyFilter({ subject: e.target.value })}>
              <option value="">指定なし</option>
              {subjectOptions.map((s, i) => (
                <option key={s} value={s}>{i + 1}. {s}</option>
              ))}
            </select>
          </label>
          <label className="mini-field">
            <span>ジャンル</span>
            <select value={filterGenre} onChange={(e) => applyFilter({ genre: e.target.value })}>
              <option value="">指定なし</option>
              {genreOptions.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="mini-field">
            <span>キーワード</span>
            <select value={filterKeyword} onChange={(e) => applyFilter({ keyword: e.target.value })} disabled={keywordOptions.length === 0}>
              <option value="">指定なし</option>
              {keywordSections.map((sec) => (
                <optgroup key={sec.label} label={`- ${sec.label} -`}>
                  {sec.items.map((s) => (<option key={s} value={s}>{s}</option>))}
                </optgroup>
              ))}
            </select>
            {/* 科目を選ばないと数千語が1つの一覧に並び、スマホではほぼ探せなかった */}
            {!filterSubject && !filterGenre && keywordOptions.length > 500 && (
              <small className="hint" style={{ display: 'block', marginTop: 4 }}>
                {keywordOptions.length}語あります。先に科目を選ぶと絞られます（語で探す時は下の検索欄へ）。
              </small>
            )}
          </label>
          <label className="mini-field">
            <span>回（年度）</span>
            <select value={filterRound} onChange={(e) => applyFilter({ round: e.target.value })} disabled={roundOptions.length === 0}>
              <option value="">指定なし</option>
              {roundOptions.map((r) => (<option key={r} value={r}>{formatRound(r)}</option>))}
            </select>
          </label>
        </div>

        {/* 弱点タグ（学習(10・60・300・900)から移植）：誤答が多いタグをタップでしぼり込み */}
        {weakAudioTags.length > 0 && (
          <div className="weak-tags">
            <span className="weak-tags-label">弱点タグ</span>
            <div className="chip-row">
              {weakAudioTags.map((w) => (
                <button
                  key={w.tag}
                  className={`chip ${filterKeyword === w.tag ? 'active' : ''}`}
                  onClick={() => applyFilter({ keyword: filterKeyword === w.tag ? '' : w.tag })}
                  title={`誤答${w.wrong}回・正答率${Math.round((1 - w.rate) * 100)}%`}
                >
                  {w.tag} <span className="weak-count">×{w.wrong}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <input
          type="text"
          value={filterTerm}
          onChange={(e) => changeFilterTerm(e.target.value)}
          placeholder="🔎 語で検索（例：顔面神経・足三里・糖尿病）科目をまたいで探せます"
          style={{ marginTop: 10 }}
        />

        <button
          className="btn ghost sm block"
          style={{ marginTop: 10 }}
          aria-expanded={searchMoreOpen}
          onClick={() => setSearchMoreOpen((v) => !v)}
        >
          🔧 詳しくしぼり込む（ブックマーク・新着・出題形式・複数科目・新規と復習の割合・忘却リスクなど）
          {searchMoreActive > 0 ? `・使用中${searchMoreActive}` : ''} {searchMoreOpen ? '▲' : '▼'}
        </button>
        {searchMoreOpen && (
          <>
        <label className="autokw-row" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={bookmarkOnly} onChange={toggleBookmarkOnly} />
          <span>★ ブックマークした問題だけ読み上げ</span>
        </label>
        <label className="autokw-row" style={{ marginTop: 6 }}>
          <input type="checkbox" checked={newOnly} onChange={toggleNewOnly} />
          <span>🆕 まだ解いていない問題だけ（下に件数チップが出ます）</span>
        </label>
        <label className="autokw-row" style={{ marginTop: 6 }}>
          <input type="checkbox" checked={recentOnlyFilter} onChange={toggleRecentOnlyFilter} />
          <span>🆕 新着だけ（直近14日でコンテンツ更新により追加された問題）</span>
        </label>
        {/* 出題形式でしぼる（2026-11-08追加）。今までは科目を選んでも原問（4択の元問題）・
            一問一答の派生・○×が区別なく混ざって読み上げられていた。組み合わせ可能。 */}
        <label className="autokw-row" style={{ marginTop: 6 }}>
          <input type="checkbox" checked={derivedOnly} onChange={toggleDerivedOnly} />
          <span>📝 一問一答だけ（原問＝4択の元問題を除く）</span>
        </label>
        <label className="autokw-row" style={{ marginTop: 6 }}>
          <input type="checkbox" checked={oxOnly} onChange={toggleOxOnly} />
          <span>⭕ マルバツ（○×）だけ</span>
        </label>
        {(derivedOnly || oxOnly) && (
          <p className="inline-note" style={{ marginTop: 4 }}>
            両方チェックすると「一問一答かつ○×」だけに絞られます。この条件で
            <strong> {filteredPool.length}</strong> 問（下の件数チップの「すべて」＋繰り返しオフで
            もれなく1周できます。途中で閉じても「続きから」で再開できます）。
          </p>
        )}
        <div className="field" style={{ marginTop: 8, marginBottom: 0 }}>
          <label>複数科目をバランスよく混ぜて読む（2科目以上選ぶと単一の科目選択より優先）</label>
          <div className="chip-row" style={{ marginBottom: 0 }}>
            {subjectOptions.map((s, i) => (
              <button key={s} className={`chip ${rotateSubjects.includes(s) ? 'active' : ''}`} onClick={() => toggleRotateSubject(s)}>
                {i + 1}. {s}
              </button>
            ))}
          </div>
          {/* E9：混同しやすい科目の組をワンタップで選ぶ（インターリーブ学習の意図的な版）。 */}
          {CONFUSING_SUBJECT_PAIRS.filter(([a, b]) => subjectOptions.includes(a) && subjectOptions.includes(b)).length > 0 && (
            <div className="chip-row" style={{ marginTop: 6, marginBottom: 0 }}>
              <span className="section-hint">😵 紛らわしい科目の組を混ぜる：</span>
              {CONFUSING_SUBJECT_PAIRS.filter(([a, b]) => subjectOptions.includes(a) && subjectOptions.includes(b)).map((pair) => (
                <button key={pair.join('×')} className="chip ghost" onClick={() => pickSubjectPair(pair)}>
                  {pair[0]}×{pair[1]}
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="autokw-row" style={{ marginTop: 6 }}>
          <input type="checkbox" checked={leechFirst} onChange={(e) => setLeechFirst(e.target.checked)} />
          <span>⚠️ リーチ（要注意）問題を優先して読む</span>
        </label>
        {/* A7：要注意件数の開始前バナー（学習10・60・300・900の#7と同じ考え方） */}
        {audioLeechCount > 0 && (
          <p className="inline-note" style={{ marginTop: 8 }}>
            ⚠️ 要注意（{LEECH_THRESHOLD}回以上の誤答）の問題が<strong>{audioLeechCount}問</strong>あります。
            上の「リーチ（要注意）問題を優先して読む」で優先して聞けます。
            {onNavigate && <button className="btn ghost sm" style={{ marginLeft: 8 }} onClick={() => onNavigate('review')}>復習で見る</button>}
          </p>
        )}
        {(source === 'filter' || source === 'all') && (() => {
          const ratioPool = source === 'filter' ? filteredPool : questions;
          const newRemainingAudio = ratioPool.filter((q) => !srs[q.id] || (srs[q.id].seen || 0) === 0).length;
          const reviewRemainingAudio = reviewPoolFor(ratioPool, srs).length;
          return (
            <div className="field" style={{ marginTop: 8 }}>
              <div className="section-label" style={{ marginTop: 0 }}>
                新規と復習の割合（学習10・60・300・900と同じ考え方。未指定なら全件そのまま）
                <button
                  className="btn ghost sm"
                  style={{ float: 'right' }}
                  onClick={() => {
                    const rec = recommendNewPct(newRemainingAudio, reviewRemainingAudio, audioReviewStalledDays);
                    changeAudioNewPct(rec.pct);
                    onToast?.(rec.reason);
                  }}
                >
                  🎯 今日のおすすめ
                </button>
              </div>
              <p className="inline-note" style={{ marginTop: 0 }}>
                この条件で残り新規 <strong>{newRemainingAudio}</strong> 問・残り復習 <strong>{reviewRemainingAudio}</strong> 問
              </p>
              <div className="chip-row">
                {[
                  { p: 100, l: 'すべて新規' },
                  { p: 70, l: '新規多め' },
                  { p: 50, l: '半々' },
                  { p: 30, l: '復習多め' },
                  { p: 0, l: 'すべて復習' },
                ].map((o) => (
                  <button key={o.p} className={`chip ${audioNewPct === o.p ? 'active' : ''}`} onClick={() => changeAudioNewPct(o.p)}>
                    {o.l}
                  </button>
                ))}
              </div>
              <div className="range-row" style={{ marginTop: 8 }}>
                <input
                  type="range" min="0" max="100" step="10"
                  value={audioNewPct ?? 50}
                  onChange={(e) => changeAudioNewPct(Number(e.target.value))}
                />
                <span className="range-val">
                  {audioNewPct == null ? '未指定（全件そのまま）' : `新規${audioNewPct}% / 復習${100 - audioNewPct}%`}
                </span>
                {audioNewPct != null && (
                  <button className="btn ghost sm" onClick={() => changeAudioNewPct(null)}>解除</button>
                )}
              </div>
              <div className="hint">
                <strong>新規</strong>＝まだ一度も解いていない問題、<strong>復習</strong>＝一度解いて間違えた問題。
                <br />「<strong>すべて新規</strong>」を選ぶと、<strong>すでに解いた問題は読み上げず</strong>、未着手の問題だけを読みます（同じ問題は繰り返しません）。復習も混ぜたいときはスライダーで割合を下げてください。
              </div>
              {audioNewPct === 100 && newRemainingAudio === 0 && (
                <p className="inline-note" style={{ marginTop: 6, color: 'var(--warn, #e0a800)' }}>
                  この条件の新規問題はすべて解き終えました。復習するには割合を下げてください。
                </p>
              )}
              {audioNewPct === 0 && reviewRemainingAudio === 0 && (
                <p className="inline-note" style={{ marginTop: 6, color: 'var(--warn, #e0a800)' }}>
                  この条件で復習対象の問題はありません。新規を混ぜるには割合を上げてください。
                </p>
              )}
            </div>
          );
        })()}
        <div className="chip-row" style={{ marginTop: 8 }}>
          <span className="section-hint">直近の誤答だけ：</span>
          <button className={`chip ${recentOnly === 'today' ? 'active' : ''}`} onClick={() => changeRecentOnly('today')}>今日</button>
          <button className={`chip ${recentOnly === 'week' ? 'active' : ''}`} onClick={() => changeRecentOnly('week')}>今週</button>
        </div>
        <div className="field" style={{ marginTop: 8, marginBottom: 0 }}>
          <label>忘却リスクの下限（{riskTopN ? '上位件数を使用中' : minRisk === 0 ? '指定なし' : `${minRisk}%以上だけ`}）</label>
          <input
            type="range" min="0" max="90" step="10" value={minRisk} disabled={!!riskTopN}
            className={minRisk > 0 ? 'range-active' : ''}
            onChange={(e) => changeMinRisk(Number(e.target.value))}
          />
          <div className="chip-row" style={{ marginTop: 6, marginBottom: 0 }}>
            <span className="section-hint">しきい値ではなく上位◯件で選ぶ：</span>
            {[5, 10, 20, 30].map((n) => (
              <button key={n} className={`chip ${riskTopN === n ? 'active' : ''}`} onClick={() => changeRiskTopN(n)}>上位{n}件</button>
            ))}
          </div>
          <p className="inline-note" style={{ marginTop: 4 }}>
            どちらか一方だけが使えます。上位◯件を選ぶと、下限スライダーは自動で無効になります（解除するには上位◯件をもう一度タップ）。
          </p>
        </div>
        <div className="field" style={{ marginTop: 8 }}>
          <label>誤答回数の下限（{minWrong === 0 ? '指定なし' : `${minWrong}回以上だけ`}）</label>
          <input
            type="range" min="0" max="10" step="1" value={minWrong}
            className={minWrong > 0 ? 'range-active' : ''}
            onChange={(e) => { rebuildStop(); setMinWrong(Number(e.target.value)); }}
          />
        </div>
          </>
        )}
        <div className="search-foot">
          {filterActive ? (
            <>
              <span>この条件で <strong>{filteredPool.length}</strong> 問</span>
              <button className="btn ghost sm" onClick={clearFilter}>クリア</button>
            </>
          ) : (
            <span className="hint">科目・ジャンル・キーワードを選ぶと、その条件の問題だけを読み上げます（未選択でもOK）。</span>
          )}
        </div>
      </div>

      {/* #26：「あとで調べる」リスト（検索・用語集を開かず、その場で控えておいたキーワード） */}
      {laterLookup.length > 0 && (
        <div className="card" style={{ marginBottom: 10 }}>
          <button className="btn ghost sm block" onClick={() => setLaterLookupOpen((v) => !v)}>
            📌 あとで調べる（{laterLookup.length}件） {laterLookupOpen ? '▲' : '▼'}
          </button>
          {laterLookupOpen && (
            <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
              {laterLookup.map((e) => (
                <li key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                  <button className="chip" style={{ flex: 1, textAlign: 'left' }} onClick={() => applyFilter({ keyword: e.keyword })}>
                    {e.keyword}{e.subject ? `（${e.subject}）` : ''}
                  </button>
                  <button className="btn ghost sm" onClick={() => removeLaterLookup(e.id).then(setLaterLookup)}>✕</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* プレーヤー（検索のすぐ下に表示。くわしい設定は下にあります。2026-11-08追加） */}
      {builtPlan.length === 0 ? (
        <div className="empty">
          <div className="ico">🎧</div>
          <p>読み上げる項目がありません。</p>
          <p className="inline-note">
            {source === 'review'
              ? '復習対象がありません。一問一答や模擬試験で問題を解き、間違えた問題（△・✕）を溜めましょう。'
              : source === 'tagged'
              ? 'キーワード（連結キーワード / タグ）を付けた問題がありません。問題を解いたあと「キーワード・連結メモを追加」から付けられます。'
              : source === 'filter'
              ? '選んだ条件に合う問題がありません。上の検索で条件をゆるめる（別の科目・ジャンルにする、キーワードを「指定なし」に戻す）か、「クリア」してください。'
              : kwLike
              ? 'キーワード（連結キーワード / タグ）を付けた問題を用意すると、ここで回せます。問題を解いたあと「キーワード・連結メモを追加」から付けられます。'
              : 'まずは一問一答や模擬試験で問題を解き、間違えた問題を溜めましょう。'}
          </p>
        </div>
      ) : (
        <>
          {!settings.audioPlayerTipDismissed && (
            <p className="inline-note" style={{ marginBottom: 10 }}>
              💡 まずは▶を押すだけで始められます。くわしい設定（件数・連結学習モード・声など）は下にあります。
              <button className="btn ghost sm" style={{ marginLeft: 8 }} onClick={() => updateSettings({ audioPlayerTipDismissed: true })}>✕ 次回から表示しない</button>
            </p>
          )}
          {/* 何も選ばずに▶を押すと、まず60問にする（下の togglePlay）。押す前の「1 / 3301」のままだと、
              全部読み始めるように見えていたので、押す前に書いておく。 */}
          {!snap.started && mode === 0 && source === 'all' && !filterActive && reviewTarget == null && !explicitAllRef.current && total > AUTO_FIRST_TARGET && (
            <p className="inline-note" style={{ marginBottom: 8 }}>
              ▶を押すと、まず{AUTO_FIRST_TARGET}問から始めます（全{total}問を通して聞く時は、下の件数で「すべて」を選んでください）。
            </p>
          )}
          {/* プレーヤー */}
          <div className="player" ref={playerRef} onTouchStart={onPlayerTouchStart} onTouchEnd={onPlayerTouchEnd}>
            {/* スクリーンリーダー向け：フェーズの切り替えを読み上げとは別に伝える */}
            <div aria-live="polite" className="sr-only">
              {phase === PHASES.QUESTION && '問題'}
              {phase === PHASES.GAP && '考え中'}
              {phase === PHASES.ANSWER && '正解と解説'}
              {phase === PHASES.NOTE && 'まとめ'}
              {readTimes === 2 && (snap.pass || 1) === 2 && '・2回目'}
            </div>
            {currentItem?.keyword && <div className="now-keyword">🔗 {currentItem.keyword}</div>}
            {/* 学習(10・60・300・900)の.sess-topbarと同じく、flexboxで分けて折り返しても
                読める形にする（以前は3つの.now-indexをfloat:rightで並べていたため、
                スマホ幅で折り返すと「📅 今日の目標 0/300問1 / 3301」のようにすき間なく
                連結して読めなくなるのを実機で確認した）。 */}
            <div className="player-topbar">
              <span className="now-phase">
                {phase === PHASES.KEYWORD && (currentItem?.kind === 'flashcard' ? '用語' : 'キーワード')}
                {phase === PHASES.QUESTION && '問題'}
                {phase === PHASES.GAP && '……考え中……'}
                {phase === PHASES.ANSWER && (currentItem?.kind === 'flashcard' ? '意味・要点' : '正解・解説')}
                {phase === PHASES.NOTE && (currentItem?.kind === 'summary' ? 'まとめ' : 'つながり')}
                {(snap.pass || 1) === 2 && '（2回目）'}
              </span>
              <span className="player-topbar-stats">
                <span className="now-index">
                  {currentItem?.qNo ? <><strong>{currentItem.qNo}問目</strong>{` / 全${qTotal}問`}</> : qTotal && ['intro', 'passNote', 'progress', 'blockNote'].includes(currentItem?.kind) ? `案内（全${qTotal}問）` : `${index + 1} / ${total}`}
                </span>
                {effectiveGoal > 0 && (
                  <span className="now-index">
                    🎯 目標 {Math.min(goalHeardCount, effectiveGoal)} / {effectiveGoal}問
                    {mood === 'tired' && goal > 0 && effectiveGoal < goal && '（少なめに調整中）'}
                  </span>
                )}
                <span className="now-index">
                  📅 今日の目標 {dailyGoalCount}/{effectiveDailyGoal}問
                  {recallTodayCount > 0 && <span style={{ marginLeft: 6 }}>（想起{recallTodayCount}問）</span>}
                </span>
              </span>
            </div>
            {/* 視覚的な進捗バー（学習(10・60・300・900)の.progressと同じ考え方）。
                文字の分数だけより、ちらっと見ただけで進み具合が分かる。かつ、バーを動かして
                任意の問題番号へ直接ジャンプできる（ユーザー指定・2026-11-14。例：解剖学102問の
                時に53問や82問へ飛ばす）。ドラッグ中はonChangeで見た目（seekPreview）だけ更新し、
                指を離した時（onPointerUp/onMouseUp/onTouchEnd/onKeyUp）にだけ実際にジャンプする
                ——native rangeのonChangeはドラッグ中も連続発火するため、毎フレーム読み上げを
                飛ばし直すと音声がガタつく。 */}
            {total > 1 && (
              <div className={`player-progress player-seek-wrap${seekMarks.length ? ' has-marks' : ''}${seekPreview != null ? ' dragging' : ''}`}>
                {/* 6等分の目印（赤い点＋真上に問題番号）。ドラッグ中の吹き出しに近い番号は薄くして重ねない。
                    span にしない（.player-progress > span の帯の塗りが当たって白い棒になる） */}
                {seekMarks.map((m) => (
                  <div
                    key={m.n}
                    className={`player-seek-mark${seekPreview != null && Math.abs(m.ratio - (seekPreview - 1) / (total - 1)) < 0.12 ? ' dim' : ''}`}
                    style={{ left: `calc(8px + (100% - 16px) * ${m.ratio})` }}
                    aria-hidden="true"
                  >
                    <span className="player-seek-mark-label">{qNoAt(m.n) || m.n}</span>
                  </div>
                ))}
                <input
                  type="range"
                  className="player-seek"
                  min={1}
                  max={total}
                  step={1}
                  value={seekPreview ?? index + 1}
                  onChange={(e) => previewSeek(Number(e.target.value))}
                  onPointerUp={commitSeek}
                  onPointerCancel={commitSeek}
                  onMouseUp={commitSeek}
                  onTouchEnd={commitSeek}
                  onKeyUp={commitSeek}
                  onBlur={() => { if (seekPreviewRef.current != null) commitSeek(); }}
                  aria-label="問題番号（ドラッグして移動）"
                  aria-valuetext={`${qNoAt(seekPreview ?? index + 1) || (seekPreview ?? index + 1)}問目 / 全${qTotal || total}問`}
                  style={{
                    background: `linear-gradient(to right, #fff ${((seekPreview ?? index + 1) - 1) / (total - 1) * 100}%, rgba(255,255,255,0.18) ${((seekPreview ?? index + 1) - 1) / (total - 1) * 100}%)`,
                  }}
                />
                {seekPreview != null && (() => {
                  const r = (seekPreview - 1) / (total - 1);
                  // 右端に近い時は吹き出しを左上へ（はみ出さない）
                  const flip = r > 0.6;
                  return (
                    <div
                      className={`player-seek-bubble${flip ? ' flip' : ''}`}
                      style={{ left: `calc(8px + (100% - 16px) * ${r})` }}
                      aria-hidden="true"
                    >
                      {qNoAt(seekPreview) ? `${qNoAt(seekPreview)}問目` : seekPreview}
                      <small>{qNoAt(seekPreview) ? `/${qTotal}` : `/${total}`}</small>
                    </div>
                  );
                })()}
              </div>
            )}
            {total === 1 && (
              <div className="player-progress">
                <span style={{ width: '100%' }} />
              </div>
            )}

            <div className="now-subject">
              {current && !['flashcard', 'summary', 'compare', 'number'].includes(currentItem?.kind) && (
                <span className={`badge ${current.type === 'ox' ? 'ox' : 'choice'}`} style={{ marginRight: 6 }}>
                  {current.type === 'ox' ? '○×' : '四択'}
                </span>
              )}
              {current?.subject ||
                (currentItem?.kind === 'flashcard'
                  ? '用語カード'
                  : currentItem?.kind === 'summary'
                  ? 'まとめ'
                  : currentItem?.kind === 'compare'
                  ? '比較・対比'
                  : currentItem?.kind === 'number'
                  ? '数値'
                  : '')}
            </div>
            {((current?.subject || filterSubject) === '経絡経穴概論' || source === 'bodyLocation') && (
              <div className="hint dual-coding-hint">💡 経穴は、図を見てから音声で覚えると残りやすいとされています（言葉と絵の2つの形で覚えると、思い出す手がかりが増えるという考え方＝二重符号化。資料の記載で、元の研究は確かめていません）</div>
            )}
            {current?.image && <img className="now-image" src={current.image} alt="問題の図" loading="lazy" />}
            {current && needsFigureWarning(current) && (
              <div className="inline-note" style={{ color: 'var(--warn, #b06a00)' }}>
                ⚠ この設問は図・写真に言及していますが、画像が登録されていません。この問題は判断せず、あとで報告してください。
              </div>
            )}
            {/* 記録済みの誤答理由（型）があれば、学習(10・60・300・900)のQuestionCardと同じく表示する */}
            {current && latestMissType(missTypes[current.id])?.type && (
              <div className="inline-note">
                {missTypeLabel(latestMissType(missTypes[current.id]).type)}の記録がある問題です。
              </div>
            )}
            {current && gradedIdsRef.current.has(current.id) && (
              <div className="inline-note">
                📝 この問題はすでに記録済みです（見直し用に表示中。もう一度選んでも二重には記録しません）。
              </div>
            )}
            {currentItem?.reappear && <div className="inline-note">🔁 再登場の問題です（△✕にした問題を3問あとにもう一度）</div>}
            {currentItem?.pass === 2 && <div className="inline-note">2周目（少し速く・考える間を短く）</div>}
            {currentItem?.block2 && <div className="inline-note">🔁 2回目（答えを聞く前に、声に出して答えてみましょう）</div>}
            {trackActive?.name && <div className="inline-note" style={{ opacity: 0.8 }}>📼 {trackActive.name}</div>}
            <div className="now-text">
              {currentItem?.kind === 'intro'
                ? currentItem.text
                : currentItem?.kind === 'passNote'
                ? '2周目に入ります'
                : currentItem?.kind === 'blockNote'
                ? `${currentItem.from}問目〜${currentItem.to}問目・${currentItem.round}回目`
                : currentItem?.kind === 'flashcard'
                ? `用語：${currentItem.keyword}`
                : currentItem?.kind === 'summary'
                ? `キーワード「${currentItem.keyword}」のまとめ`
                : currentItem?.kind === 'compare'
                ? `比較：${currentItem.comp.title}`
                : currentItem?.kind === 'number'
                ? `数字：${currentItem.num.topic}`
                : currentItem?.kind === 'cloze'
                ? `穴埋め：${current?.question || ''}`
                : current?.question
                ? highlightKeywordsInText(current.question, curTags)
                : current?.image ? '図を見て答える問題' : ''}
            </div>
            {/* 対策案15：この問題で読みを直して読んでいる言葉（読み上げだけの置き換え。画面の文字は変えない） */}
            {current && st && speechStyle.readFix && (() => {
              const list = st.termsWithReading(`${current.question || ''}${current.explanation || ''}`, readingDict, 6);
              return list.length ? (
                // 毎問出ていて問題文のまわりが混み合っていたので、開いた時だけ一覧を出す
                <details className="read-fix-note" style={{ marginTop: 6 }}>
                  <summary>🔤 読みを直して読む言葉（{list.length}）</summary>
                  <div className="inline-note" style={{ opacity: 0.85 }}>{list.map((x) => `${x.term}（${x.reading}）`).join('・')}</div>
                </details>
              ) : null;
            })()}
            {/* 四択の選択肢は画面に出す（読み上げはしない。ユーザー指定）。並べ替えて読む設定の時は、
                声の「正解は◯番」と同じ順で出す。正解・解説の段では正解に印を付ける。
                完全想起モード（選択肢を見ずに思い出す練習）では、答えが出るまで出さない。 */}
            {/* 自信の度合い：答えを押す前に選ぶ。たぶん・勘で当たっても○にはしない（間違い扱い） */}
            {canPickAnswer && rec.confidence && (
              <div className="chip-row" role="radiogroup" aria-label="自信の度合い" style={{ justifyContent: 'center', marginBottom: 6 }}>
                {rs.CONFIDENCE.map((c) => (
                  <button key={c.id} type="button" role="radio" aria-checked={answerConf === c.id} className={`chip${answerConf === c.id ? ' active' : ''}`} onClick={() => setAnswerConf(c.id)}>{c.label}</button>
                ))}
              </div>
            )}
            {shownChoices && (!pureRecallOn || phase === PHASES.ANSWER || phase === PHASES.NOTE) && (
              <ol className="now-choices" aria-label="選択肢">
                {shownChoices.choices.map((c, i) => {
                  const isAns = (phase === PHASES.ANSWER || phase === PHASES.NOTE) && i === shownChoices.answerIdx;
                  const picked = outputPick && outputPick.questionId === current.id && outputPick.idx === i;
                  return (
                    <li key={i} className={`${isAns ? 'correct' : ''}${picked && !isAns && phase !== PHASES.GAP ? ' picked-wrong' : ''}`}>
                      {canPickAnswer ? (
                        <button type="button" className="now-choice-pick" onClick={() => pickAnswer(i, shownChoices.answerIdx)} aria-label={`${i + 1}番を選ぶ：${c}`}>
                          <span className="now-choice-no">{i + 1}</span>
                          <span>{c}</span>
                        </button>
                      ) : (
                        <>
                          <span className="now-choice-no">{i + 1}</span>
                          <span>{c}</span>
                        </>
                      )}
                      {isAns && <span className="now-choice-mark" aria-label="正解">✓</span>}
                      {picked && !isAns && phase !== PHASES.GAP && <span className="now-choice-mark" aria-label="あなたの答え">✕</span>}
                    </li>
                  );
                })}
              </ol>
            )}

            {/* C5〜C7：声で解答モード。GAP中は自動で聞き取り中なので、その場で透明性を出す
                （聞き取れなければ自動では✕にせず、そのまま正解を読む流れへ進むことも明記）。 */}
            {current && voiceAnswerOn && currentItem?.kind === 'question' && phase === PHASES.GAP && (
              <p className="inline-note" style={{ textAlign: 'center' }}>
                🎙️ 声で答えを言ってみましょう（聞き取れなければ、そのまま正解を読みます）
              </p>
            )}
            {current && voiceAnswerOn && voiceAnswerHeard && voiceAnswerHeard.questionId === current.id && (
              <p className="inline-note" style={{ textAlign: 'center' }}>
                🎙️ 聞き取り：「{voiceAnswerHeard.heard || '（聞き取れませんでした）'}」
                {voiceAnswerHeard.matched ? '　→　正解と判定しました' : ''}
              </p>
            )}
            {/* アウトプットモード：GAP（考え中）で自動には進まず、ここで止まって待つ。
                自分の中で解答を決めてから押すと正解・解説が読まれる。 */}
            {/* ○×はここで答えを選ぶ（四択は上の選択肢をそのまま押す） */}
            {canPickAnswer && current.type === 'ox' && (
              <div className="ox-pick-row">
                <button type="button" className="btn ox-pick" onClick={() => pickAnswer(0, current.answer)}>○ 正しい</button>
                <button type="button" className="btn ox-pick" onClick={() => pickAnswer(1, current.answer)}>✕ 誤り</button>
              </div>
            )}
            {canPickAnswer && shownChoices && (
              <p className="inline-note" style={{ textAlign: 'center', marginTop: 6 }}>答えだと思う選択肢を押してください</p>
            )}
            {outputModeOn && phase === PHASES.GAP && snap.waitingManual && (
              <button className="btn accent block" style={{ marginTop: 8 }} onClick={() => engine.resumeManual()}>
                {canPickAnswer ? '答えを選ばずに解答を見る' : '✅ 解答を見る（自分の中で答えを決めてから押してください）'}
              </button>
            )}
            {current && outputPick && outputPick.questionId === current.id && phase !== PHASES.GAP && (
              <p className="inline-note" style={{ textAlign: 'center' }}>
                あなたの答え：{current.type === 'ox' ? (outputPick.idx === 0 ? '○' : '✕') : `${outputPick.idx + 1}番`}（{outputPick.correct ? '正解' : '不正解'}）
              </p>
            )}

            {phase === PHASES.ANSWER && current && (
              <div className="now-answer">
                <strong>
                  正解：
                  {!Array.isArray(current.choices)
                    ? '画面の図・解説を確認してください'
                    : current.type === 'ox'
                    ? current.choices[current.answer]
                    : shownChoices
                    ? `${shownChoices.answerIdx + 1}. ${shownChoices.choices[shownChoices.answerIdx]}`
                    : `${current.answer + 1}. ${current.choices[current.answer]}`}
                </strong>
                {/* #7派生：二重符号化のキーワード反転表示を解説文にも広げる（問題文だけだった） */}
                {current.explanation && <div style={{ marginTop: 6 }}>{highlightKeywordsInText(current.explanation, curTags)}</div>}
              </div>
            )}
            {phase === PHASES.ANSWER && currentItem?.kind === 'flashcard' && (
              <div className="now-answer"><div>{currentItem.text}</div></div>
            )}
            {phase === PHASES.ANSWER && currentItem?.kind === 'compare' && (
              <div className="now-answer">
                {(currentItem.comp.members || []).map((m, i) => (
                  <div key={i}>・{m}</div>
                ))}
                {currentItem.comp.note && <div style={{ marginTop: 6 }}>💡 {currentItem.comp.note}</div>}
              </div>
            )}
            {phase === PHASES.ANSWER && currentItem?.kind === 'number' && (
              <div className="now-answer">
                <strong>{currentItem.num.value}</strong>
                {currentItem.num.note && <div style={{ marginTop: 6 }}>{currentItem.num.note}</div>}
              </div>
            )}
            {phase === PHASES.NOTE && currentItem?.kind === 'summary' && (
              <div className="now-answer note"><div>{currentItem.text}</div></div>
            )}
            {phase === PHASES.NOTE && current && currentItem?.note && (
              <div className="now-answer note">
                <strong>つながり：</strong>
                <div style={{ marginTop: 4 }}>{currentItem.note}</div>
              </div>
            )}

            {/* 3分の2バッファ術：基礎タスクの残り問数が少ない時のハリオのリマインド（学習10・60・300・900と同じ） */}
            {audioBufferPlan && !audioBufferUsage && (() => {
              const bufRemaining = (reviewTarget || 0) - (index + 1);
              const reminder = bufRemaining > 0 && bufRemaining <= 5 ? harioBaseTaskReminder(bufRemaining) : null;
              return reminder ? <p className="inline-note" style={{ textAlign: 'center' }}>🧑‍⚕️ ハリオ：「{reminder}」</p> : null;
            })()}
            {/* 60問区切りのセット番号（学習10・60・300・900の「セット◯/◯」と同じ考え方の常設表示） */}
            {total > 60 && (
              <p className="inline-note" style={{ textAlign: 'center', marginTop: 0 }}>
                セット{Math.floor(index / 60) + 1}/{Math.ceil(total / 60)}
              </p>
            )}

            <div className="phase-indicator">
              <div className={`seg ${phase === PHASES.KEYWORD || phase === PHASES.QUESTION ? 'on' : ''}`} />
              <div className={`seg ${phase === PHASES.GAP ? 'on' : ''}`} />
              <div className={`seg ${phase === PHASES.ANSWER || phase === PHASES.NOTE ? 'on' : ''}`} />
            </div>
            {/* 3つの帯が何を表すかを書く（以前は説明が無く、何の印か分からなかった） */}
            <div className="phase-labels" aria-hidden="true">
              <span className={phase === PHASES.KEYWORD || phase === PHASES.QUESTION ? 'on' : ''}>問題</span>
              <span className={phase === PHASES.GAP ? 'on' : ''}>考え中</span>
              <span className={phase === PHASES.ANSWER || phase === PHASES.NOTE ? 'on' : ''}>正解・解説</span>
            </div>
            {/* 再生スタイルはプレーヤーの中でも切り替える（以前は「このセッションの設定」カードにしか無く、
                間違えた問題・まだ解いていない問題・赤い長丸のときはそのカードごと出ないので選べなかった） */}
            <div className="chip-row player-style-row" role="group" aria-label="再生スタイル">
              <button className={`chip ${!outputModeOn ? 'active' : ''}`} onClick={() => changeOutputMode(false)}>📻 聞くだけ</button>
              <button className={`chip ${outputModeOn ? 'active' : ''}`} onClick={() => changeOutputMode(true)}>✋ 自分で答える</button>
            </div>
            {/* 1問を何回読んでから次へ進むか（1回／2回続けて）。読み方だけの設定なので、途中で変えても今の位置のまま次の問題から効く */}
            <div className="chip-row player-repeat-row" role="group" aria-label="1問を読む回数">
              <button className={`chip ${readTimes === 1 && !blockRepeatOn ? 'active' : ''}`} aria-pressed={readTimes === 1 && !blockRepeatOn} onClick={() => { if (readTimes !== 1 || blockRepeatOn) { updateSettings({ audioReadTimes: 1 }); onToast?.('1回読んだら次の問題へ進みます（次の問題から）'); } }}>1️⃣ 1回で次へ</button>
              <button className={`chip ${readTimes === 2 ? 'active' : ''}`} aria-pressed={readTimes === 2} onClick={() => { if (readTimes !== 2) { updateSettings({ audioReadTimes: 2 }); onToast?.('2回続けて読んでから次の問題へ進みます（次の問題から）'); } }}>2️⃣ 2回続けて次へ</button>
              <button className={`chip ${blockRepeatOn ? 'active' : ''}`} aria-pressed={blockRepeatOn} onClick={() => { if (!blockRepeatOn) { updateSettings({ audioReadTimes: 'block20' }); onToast?.('🔁 20問ずつ2回くり返します（束を組み直したので最初からです）'); } }}>🔁 20問ずつ2回</button>
            </div>
            {/* 長く聞く：60問の区切りで止めない（画面を消して長時間聞いていると、区切りの休憩が「途中で止まった」に聞こえる） */}
            <div className="chip-row player-long-row" role="group" aria-label="長く聞く">
              <button className={`chip ${settings.audioBreakEvery60 !== true ? 'active' : ''}`} aria-pressed={settings.audioBreakEvery60 !== true} onClick={() => {
                const v = settings.audioBreakEvery60 !== true;
                updateSettings({ audioBreakEvery60: v });
                onToast?.(v ? '60問ごとにひと休みします（⏩をもう一度押すと止めずに続けます）' : '⏩ 長く聞く：60問の区切りで止めずに続けます');
              }}>⏩ 長く聞く（60問で止めない）</button>
            </div>
            <div className="chip-row player-read-row" role="group" aria-label="1問だけリピート">
              <button className={`chip ${repeatOne ? 'active' : ''}`} aria-pressed={repeatOne} onClick={() => {
                const v = !repeatOne;
                setRepeatOne(v);
                if (v && repeatRange) setRepeatRange(null);
                onToast?.(v ? `🔂 1問だけリピート：${currentItem?.qNo ? `${currentItem.qNo}問目` : 'この問題'}を、切るまでくり返します` : '1問だけリピートを切りました。次の問題へ進みます');
              }}>🔂 1問だけリピート{repeatOne ? '中' : ''}</button>
              {qTotal >= 2 && (
                <button className={`chip ${repeatRange || rangeOpen ? 'active' : ''}`} aria-pressed={!!repeatRange} aria-expanded={rangeOpen} onClick={() => {
                  if (!rangeOpen && !repeatRange) {
                    const now = currentItem?.qNo || 1;
                    setRangeFrom(String(now));
                    setRangeTo(String(Math.min(qTotal, now + 4)));
                  }
                  setRangeOpen((o) => !o);
                }}>🔁 範囲をくり返す{repeatRange ? `（${repeatRange.a}〜${repeatRange.b}問目）` : ''}</button>
              )}
            </div>
            {rangeOpen && qTotal >= 2 && (
              <div className="range-repeat-box" role="group" aria-label="くり返す範囲を問題番号で選ぶ">
                <div className="range-repeat-row">
                  <label>
                    <span>から</span>
                    <input type="number" inputMode="numeric" min={1} max={qTotal} value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} aria-label="くり返す最初の問題番号" />
                    <span>問目</span>
                  </label>
                  <label>
                    <span>まで</span>
                    <input type="number" inputMode="numeric" min={1} max={qTotal} value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} aria-label="くり返す最後の問題番号" />
                    <span>問目</span>
                  </label>
                </div>
                <div className="chip-row">
                  <button className="chip" onClick={() => { if (currentItem?.qNo) setRangeFrom(String(currentItem.qNo)); }}>今の問題を「から」に</button>
                  <button className="chip" onClick={() => { if (currentItem?.qNo) setRangeTo(String(currentItem.qNo)); }}>今の問題を「まで」に</button>
                </div>
                <div className="btn-row">
                  <button className="btn sm primary" onClick={startRangeRepeat}>🔁 この範囲をくり返す</button>
                  {repeatRange && <button className="btn sm" onClick={stopRangeRepeat}>くり返しを切る</button>}
                </div>
                <div className="hint">全{qTotal}問のうち、選んだ範囲を最後まで読んだら最初へ戻ります。⏭や問題番号バーで範囲の外へ移ると、ふつうに進みます。</div>
              </div>
            )}
            {/* 四択の選択肢を声で読むか・解説を声で読むか（どちらも読み方だけの設定。今の位置のまま次の問題から効く） */}
            <div className="chip-row player-read-row" role="group" aria-label="四択の選択肢を読むか">
              <span className="player-speed-label" aria-hidden="true">選択肢</span>
              <button className={`chip ${readChoices ? 'active' : ''}`} aria-pressed={readChoices} aria-label="四択の選択肢を読む" onClick={() => { if (!readChoices) { setReadChoices(true); onToast?.('四択の選択肢も読みます。読み終えてから考える間をとります（次の問題から）'); } }}>🔢 読む</button>
              <button className={`chip ${!readChoices ? 'active' : ''}`} aria-pressed={!readChoices} aria-label="四択の選択肢を読まない" onClick={() => { if (readChoices) { setReadChoices(false); onToast?.('四択の選択肢は読まず、画面にだけ出します（次の問題から）'); } }}>🔇 読まない</button>
            </div>
            <div className="chip-row player-read-row" role="group" aria-label="解説を読むか">
              <span className="player-speed-label" aria-hidden="true">解説</span>
              <button className={`chip ${readExplanation ? 'active' : ''}`} aria-pressed={readExplanation} aria-label="解説を読む" onClick={() => { if (!readExplanation) { updateSettings({ audioReadExplanation: true }); onToast?.('正解のあとに解説も読みます（次の問題から）'); } }}>📖 読む</button>
              <button className={`chip ${!readExplanation ? 'active' : ''}`} aria-pressed={!readExplanation} aria-label="解説を読まない" onClick={() => { if (readExplanation) { updateSettings({ audioReadExplanation: false }); onToast?.('解説は読まず、正解だけ読んで次へ進みます。解説は画面に出ます（次の問題から）'); } }}>⏩ 読まない</button>
            </div>
            <div className="chip-row player-read-row" role="group" aria-label="考える間">
              <span className="player-speed-label" aria-hidden="true">考える間</span>
              <button className={`chip ${gapByAnswer ? 'active' : ''}`} aria-pressed={gapByAnswer} onClick={() => { if (!gapByAnswer) { updateSettings({ audioGapByAnswer: true }); onToast?.('答えに合わせて考える間を変えます：単語3秒・1文6秒・3つ以上の列挙10秒・○×2秒（次の問題から）'); } }}>⏱ 答えに合わせる</button>
              <button className={`chip ${!gapByAnswer ? 'active' : ''}`} aria-pressed={!gapByAnswer} onClick={() => { if (gapByAnswer) { updateSettings({ audioGapByAnswer: false }); onToast?.('考える間を今までどおりにします（四択3秒・ほかは設定の秒数。次の問題から）'); } }}>いつも同じ</button>
            </div>
            <div className="chip-row player-read-row" role="group" aria-label="問題番号を読むか">
              <span className="player-speed-label" aria-hidden="true">番号</span>
              <button className={`chip ${readQNo ? 'active' : ''}`} aria-pressed={readQNo} aria-label="問題番号を読む" onClick={() => { if (!readQNo) { updateSettings({ audioReadQNo: true }); onToast?.('問題の前に「◯問目」と読みます（次の問題から）'); } }}>🔢 読む</button>
              <button className={`chip ${!readQNo ? 'active' : ''}`} aria-pressed={!readQNo} aria-label="問題番号を読まない" onClick={() => { if (readQNo) { updateSettings({ audioReadQNo: false }); onToast?.('問題番号は読まず、画面にだけ出します（次の問題から）'); } }}>🔇 読まない</button>
            </div>
            {(pureRecallOn && readChoices) && <div className="hint">完全想起モードの間は、選択肢を読まない設定になります。</div>}
            {mode === 6 && <div className="hint">いまの読み方（選択肢読み上げ→解答）は、この切り替えに関係なく選択肢を読みます。</div>}
            {/* 速さもプレーヤーの中で変える（以前は「詳細設定」を開いた奥にしか無く、聞きながら変えられなかった）。
                変えた速さは次に読む文から効く。 */}
            <div className="chip-row player-speed-row" role="group" aria-label="読み上げの速さ">
              <span className="player-speed-label" aria-hidden="true">速さ</span>
              {PLAYER_RATES.map((r) => (
                <button
                  key={r}
                  className={`chip ${Math.abs(rate - r) < 0.001 ? 'active' : ''}`}
                  aria-label={`速さ ${r}倍`}
                  onClick={() => changeRate(r)}
                >
                  {r}×
                </button>
              ))}
            </div>
            <div className="player-speed-fine" role="group" aria-label="速さを細かく変える">
              <button className="chip" aria-label="速さを0.1下げる" disabled={rate <= MIN_SPEECH_RATE} onClick={() => changeRate(rate - RATE_STEP)}>−</button>
              <span className="player-speed-val" aria-live="polite">{rate.toFixed(2)}×</span>
              <button className="chip" aria-label="速さを0.1上げる" disabled={rate >= MAX_SPEECH_RATE} onClick={() => changeRate(rate + RATE_STEP)}>＋</button>
            </div>
            {rate > 2 && (() => {
              // 3倍・4倍を実際に使えるように：ネットの声（Chrome の Google の声など）は2倍で止まる・
              // 速さが変わらないことがあるので、端末内の日本語の声があればワンタップで切り替えられるようにする
              const cur = selectedVoice();
              const net = !!cur && cur.localService === false;
              const local = voices.find((v) => v.localService !== false && v.voiceURI !== cur?.voiceURI);
              if (!(spokenRate < rate) && !net) return null;
              return (
                <div className="hint" style={{ margin: '4px 0 0' }}>
                  {spokenRate < rate
                    ? 'この声は2倍より速く読めなかったため、2倍で読んでいます。'
                    : 'いまの声はネットの声です。2倍より速くしても速さが変わらないことがあります。'}
                  {local
                    ? <button className="chip" style={{ marginLeft: 6 }} onClick={() => { updateSettings({ voiceURI: local.voiceURI, voicePreset: null }); onToast?.(`端末内の声「${local.name}」に切り替えました`); }}>端末内の声に切り替える</button>
                    : '（この端末には切り替えられる端末内の日本語の声が見つかりませんでした）'}
                </div>
              );
            })()}
            {rate > 1 && (
              <label className="hint" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0 0' }}>
                <input type="checkbox" checked={!!settings.audioGapFollowRate} onChange={(e) => updateSettings({ audioGapFollowRate: e.target.checked })} />
                間も速さに合わせて短くする（{rate.toFixed(2)}倍なら間も約{Math.round(100 / Math.min(rate, 4))}%。0.3秒より短くはしません）
              </label>
            )}
            {rate > 2 && (
              <>
                <label className="hint" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0 0' }}>
                  <input type="checkbox" checked={settings.audioFastAnswerSlow !== false} onChange={(e) => updateSettings({ audioFastAnswerSlow: e.target.checked })} />
                  正解（「正解は、◯番、◯◯」）だけは2倍で読む（解説は{rate.toFixed(2)}倍のまま）
                </label>
                <label className="hint" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0 0' }}>
                  <input type="checkbox" checked={settings.audioFastSentencePause !== false} onChange={(e) => updateSettings({ audioFastSentencePause: e.target.checked })} />
                  文の終わりごとに短い一拍を入れる（0.15秒）
                </label>
              </>
            )}

            <div className="player-controls">
              {total > 1 && (
                <button
                  className="mark-jump"
                  onClick={() => jumpMark(-1)}
                  disabled={index === 0}
                  aria-label={`戻る（前の区切り${markTarget(-1) != null ? `・${markTarget(-1)}問目` : ''}へ）`}
                ><span aria-hidden="true">◀</span><small aria-hidden="true">区切り</small></button>
              )}
              <button onClick={() => skip(-1)} disabled={index === 0} aria-label="前へ">⏮</button>
              <button className="main" onClick={togglePlay} aria-label="再生 / 一時停止">{playing ? '⏸' : '▶'}</button>
              <button onClick={() => skip(1)} disabled={index >= total - 1} aria-label="次へ">⏭</button>
              {total > 1 && (
                <button
                  className="mark-jump"
                  onClick={() => jumpMark(1)}
                  disabled={index >= total - 1}
                  aria-label={`進む（次の区切り${markTarget(1) != null ? `・${markTarget(1)}問目` : ''}へ）`}
                ><span aria-hidden="true">▶</span><small aria-hidden="true">区切り</small></button>
              )}
            </div>
            {total > 1 && (
              <div className="mark-jump-hint">赤い◀▶：バーの赤い点（区切り）へ戻る・進む／⏮⏭：1問ずつ</div>
            )}
            {/* #43：60問区切りの小休止を選べる（以前はトーストで知らせるだけだった）。 */}
            {breakPending && (
              <div className="card" style={{ marginTop: 10 }} role="region" aria-label="休憩の選択" tabIndex={-1}>
                <div className="section-label" style={{ marginTop: 0 }}>
                  {breakReason === 'time' && '✋ 5分たちました。ひと休みしましょう'}
                  {breakReason === 'ear' && '👂 30分再生しました。耳を休めませんか？'}
                  {breakReason === 'count' && `✋ ${BREAK_EVERY}問区切りです。ひと休みしましょう`}
                </div>
                <div className="btn-row" style={{ flexWrap: 'wrap' }}>
                  <button ref={breakFirstBtnRef} className="btn accent sm" onClick={() => resumeFromBreak(0)}>▶ すぐ続ける</button>
                  {breakReason === 'ear' && (
                    <button
                      className="btn ghost sm"
                      onClick={() => { setTtsVolume((v) => Math.max(0.2, v - 0.2)); earRestNotifiedRef.current = false; playingAccumRef.current = 0; resumeFromBreak(0); }}
                    >
                      🔉 音量を少し下げて続ける
                    </button>
                  )}
                  <button className="btn ghost sm" onClick={() => resumeFromBreak(1)}>1分後に自動再開</button>
                  <button className="btn ghost sm" onClick={() => resumeFromBreak(5)}>5分後に自動再開</button>
                  <button className="btn ghost sm" onClick={() => setBreakPending(false)}>🏁 ここで終了する（あとで続きから）</button>
                </div>
                {breakReason === 'count' && (
                  <label className="hint" style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}>
                    <input
                      type="checkbox"
                      checked={settings.audioBreakEvery60 !== true}
                      onChange={(e) => updateSettings({ audioBreakEvery60: !e.target.checked })}
                    />
                    次から{BREAK_EVERY}問の区切りで止めない（最後まで続けて流す）
                  </label>
                )}
              </div>
            )}
            {index > 0 && (
              <ResetControl
                label="音声学習を最初からリセットする"
                confirming={confirmAudioReset}
                onAsk={() => setConfirmAudioReset(true)}
                onConfirm={resetToStart}
                onCancel={() => setConfirmAudioReset(false)}
              />
            )}

            {/* 👆 画面を大きくタップして自己採点（タップ＝○・長押し＝✕） */}
            {current && wideTapOn && (
              <div
                className="wide-tap-zone"
                onPointerDown={() => { wideTapDownRef.current = Date.now(); }}
                onPointerUp={() => {
                  const dt = Date.now() - (wideTapDownRef.current || Date.now());
                  const isBatsu = dt >= 600;
                  // 盲目の受験生からの改善提案#5：見えない状態で採点すると、実際に
                  // どちらが記録されたか確認する手段が無かった。○＝上昇音・✕＝下降音で区別する。
                  beep(1, isBatsu ? 420 : 1200, 70);
                  gradeCurrent(isBatsu ? 'batsu' : 'maru');
                }}
              >
                👆 タップ＝○　長押し（0.6秒）＝✕
              </div>
            )}
            {/* #10 聞きながら自己採点＋キーワード追加＋ブックマーク */}
            {current && (
              <>
                {/* ○△✕だけを1行に置き、ほかの操作とは間を空ける（押し間違いを減らす） */}
                {!canPickAnswer && (
                <div className="selfgrade selfgrade-main">
                  <button className="sg-btn ok" onClick={() => gradeCurrent('maru')}>{rec.confidence ? '○ 確実' : '○ できた'}</button>
                  <button className="sg-btn mid" onClick={() => gradeCurrent('sankaku')}>{rec.confidence ? '△ たぶん' : '△ あいまい'}</button>
                  <button className="sg-btn ng" onClick={() => gradeCurrent('batsu')}>{rec.confidence ? '✕ 勘・できない' : '✕ できない'}</button>
                </div>
                )}
                <div className="btn-row selfgrade-sub">
                  <button className="btn ghost sm" onClick={toggleCurrentBookmark}>
                    {bookmarks[current.id] ? '★ ブックマーク済み' : '☆ ブックマーク'}
                  </button>
                  <button className="btn ghost sm" aria-expanded={tagOpen} onClick={() => setTagOpen((v) => !v)}>🏷️ タグ{curTags.length ? `（${curTags.length}）` : ''}</button>
                  <button className="btn ghost sm" aria-expanded={unknownOpen} onClick={() => setUnknownOpen((v) => !v)}>❓ 分からない言葉</button>
                </div>
                {unknownOpen && (
                  <Suspense fallback={<div className="hint">読み込み中…</div>}>
                    <UnknownWordPicker
                      candidates={Array.from(new Set([
                        ...curTags,
                        ...(st ? st.kanjiWords(`${current.question || ''}${(current.choices || []).join('、')}${current.explanation || ''}`, 20) : []),
                      ])).slice(0, 20)}
                      words={unknownWords}
                      onChange={setUnknownWords}
                      lookup={lookupWordMeaning}
                      onToast={onToast}
                    />
                    <details className="audio-more" style={{ marginTop: 6 }}>
                      <summary>📋 残した言葉の一覧（{unknownWords.length}語）</summary>
                      <UnknownWordsList words={unknownWords} onChange={setUnknownWords} lookup={lookupWordMeaning} onToast={onToast} />
                    </details>
                  </Suspense>
                )}
              </>
            )}
            {/* #16：自分の言葉で言い直す練習を録音する（端末内保存のみ、直近20件）。
                ○△✕のすぐ下に並んで押し間違えやすかったので、開いた時だけ出す。 */}
            {current && (
              <details className="audio-more" open={recordingOn || undefined}>
                <summary>🎙️ 自分の声で言い直す・録音</summary>
              <label className="autokw-row" style={{ marginTop: 6 }}>
                <input type="checkbox" checked={teachModeOn} onChange={(e) => setTeachModeOn(e.target.checked)} />
                <span>🧑‍🏫 「後輩に教えるつもりで」と録音前に促す（教えるモード）</span>
              </label>
              <div className="btn-row" style={{ marginTop: 6, flexWrap: 'wrap' }}>
                {!recordingOn ? (
                  <button className="btn ghost sm" onClick={() => startSelfVoiceRecording()}>🎙️ 自分の声で言い直して録音</button>
                ) : (
                  <button className="btn accent sm" onClick={stopSelfVoiceRecording}>⏹ 録音を終える</button>
                )}
                {selfVoiceNotes.some((n) => n.questionId === current.id) && (
                  <>
                    <button className="btn ghost sm" onClick={() => playSelfVoiceNote(current.id)}>▶ 自分の説明を聞く</button>
                    <button
                      className="btn ghost sm"
                      onClick={() => storage.deleteSelfVoiceNote(current.id).then(setSelfVoiceNotes)}
                    >
                      🗑 録音を削除
                    </button>
                  </>
                )}
              </div>
              </details>
            )}
            {/* A10：誤答理由をその場で選べるように（△・✕を選んだ直後だけ表示。
                完了画面でまとめて選ぶのとは別に、忘れないうちに今すぐ記録できる） */}
            {current && justGradedWrongId === current.id && (
              <div style={{ marginTop: 6 }}>
                <span className="inline-note" style={{ marginRight: 6 }}>この誤答、理由は？</span>
                {/* 学習(10・60・300・900)のQuestionCard.jsxと同じ.misstype-row（横スクロール・
                    折り返さない）に統一（レイアウト崩れ防止）。 */}
                <div className="misstype-row" style={{ marginTop: 4 }}>
                  {MISS_TYPES.map((t) => (
                    <button
                      key={t.id}
                      className="chip"
                      onClick={() => {
                        onMissType(current.id, t.id);
                        setJustGradedWrongId(null);
                        onToast?.(`「${t.label}」として記録しました`);
                      }}
                    >
                      {t.label}
                    </button>
                  ))}
                  <button className="chip ghost" onClick={() => setJustGradedWrongId(null)}>あとで</button>
                </div>
                {/* J20：誤答理由を声で自己分析し録音する（既存の自分の声で言い直す録音を再利用）。 */}
                <button
                  className="btn ghost sm"
                  style={{ marginTop: 6 }}
                  onClick={() => startSelfVoiceRecording('🤔 なぜ間違えたと思うか、話してください。')}
                >
                  🎙️ なぜ間違えたか録音する
                </button>
              </div>
            )}
            {/* A9：自己説明ステップ（音声版）。QuestionCard.jsxのwhyPromptと同じ考え方で、
                誤答直後に「なぜこの答え？」を一言メモできるようにする（声でも促す）。 */}
            {current && justGradedWrongId === current.id && (
              <div className="why-box">
                <div className="elaborate-head">🤔 なぜこの答え？（自分の言葉で一言）</div>
                <div className="goro-edit">
                  <input value={audioWhy} onChange={(e) => setAudioWhy(e.target.value)} placeholder="理由・つながりを一言" />
                  <button
                    className="btn primary sm"
                    disabled={!audioWhy.trim()}
                    onClick={() => {
                      const m = memos[current.id];
                      setMemo(current.id, (m ? m + ' / ' : '') + 'なぜ:' + audioWhy.trim());
                      setAudioWhy('');
                      onToast?.('メモに記録しました');
                    }}
                  >
                    記録
                  </button>
                </div>
              </div>
            )}
            {current && (
              <p className="inline-note" style={{ marginTop: 6 }}>
                ✓ ○/△/✕は今日の学習記録（マスコットの今日の目標）にも反映されます。
              </p>
            )}
            {/* 語呂合わせノート（kwMeta）との連携：登録済みならその場で表示、無ければ登録導線 */}
            {current && curTags[0] && (
              kwMeta[curTags[0]]?.mnemonic ? (
                <div className="card" style={{ marginTop: 8 }}>
                  <div className="section-label" style={{ marginTop: 0 }}>📔 語呂合わせ</div>
                  <p style={{ margin: 0 }}>{kwMeta[curTags[0]].mnemonic}</p>
                </div>
              ) : onOpenMnemonicKeyword ? (
                <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => onOpenMnemonicKeyword(curTags[0])}>
                  📔 語呂合わせを登録
                </button>
              ) : null
            )}
            {/* 知識グラフ・フラッシュカード・用語集への相互リンク（Review.jsxと同じ既存の中継を再利用） */}
            {current && (
              <div className="btn-row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                {onOpenGraphConcept && conceptsOf(current, links)[0] && (
                  <button className="btn ghost sm" onClick={() => onOpenGraphConcept(conceptsOf(current, links)[0])}>🕸️ 知識グラフで見る</button>
                )}
                {onOpenFlashcardKeyword && curTags[0] && (
                  <button className="btn ghost sm" onClick={() => onOpenFlashcardKeyword(curTags[0])}>🃏 カードで見る</button>
                )}
                {onOpenGlossaryTerm && curTags[0] && (
                  <button className="btn ghost sm" onClick={() => onOpenGlossaryTerm(curTags[0])}>📖 用語集で見る</button>
                )}
                {curTags[0] && (
                  <button
                    className="btn ghost sm"
                    onClick={() => addLaterLookup({ keyword: curTags[0], subject: current.subject || null, questionId: current.id })
                      .then((list) => { setLaterLookup(list); onToast?.(`📌 「${curTags[0]}」をあとで調べるに追加しました`); })}
                  >
                    📌 あとで調べる
                  </button>
                )}
                <button className="btn ghost sm" onClick={() => setPfQuickOpen((v) => !v)}>🔤 読み間違いを報告</button>
                <button className="btn ghost sm" onClick={() => {
                  // 対策案30：同じ文のくり返しではなく、答えと解説の最初の1文だけを短く言い直す
                  cancelSpeech();
                  speak(applyPronunciation(st ? st.shortRetellText(current) : answerText(current)), { rate, voice: selectedVoice() }).catch(() => {});
                }}>🔁 短く言い直す</button>
              </div>
            )}
            {current && pfQuickOpen && (
              <div className="chip-row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                <span className="inline-note" style={{ width: '100%' }}>誤って読まれた言葉をタップ（無ければ下に入力）：</span>
                {Array.from(new Set([...curTags, ...(st ? st.kanjiWords(`${current.question || ''}${current.explanation || ''}`, 14) : [])])).slice(0, 16).map((w) => (
                  <button key={w} className={`chip ${pfTerm === w ? 'active' : ''}`} onClick={() => {
                    setPfTerm(w);
                    const known = readingDict.find(([t]) => t === w);
                    setPfReading(settings.pronunciationFixes?.[w] || (known ? known[1] : ''));
                  }}>{w}</button>
                ))}
              </div>
            )}
            {current && pfQuickOpen && (
              <div className="kw-add" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                <input type="text" value={pfTerm} onChange={(e) => setPfTerm(e.target.value)} placeholder="誤って読まれた言葉" />
                {isVoiceCommandSupported() && (
                  <button className="btn ghost sm" aria-label="誤って読まれた言葉を声で入力" onClick={() => dictateInto(setPfTerm, '誤って読まれた言葉')}>🎙️</button>
                )}
                <input type="text" value={pfReading} onChange={(e) => setPfReading(e.target.value)} placeholder="正しい読み方（ひらがな）" />
                {isVoiceCommandSupported() && (
                  <button className="btn ghost sm" aria-label="正しい読み方を声で入力" onClick={() => dictateInto(setPfReading, '正しい読み方')}>🎙️</button>
                )}
                <button className="btn sm primary" onClick={() => { addPronunciationFix(); setPfQuickOpen(false); }}>登録</button>
              </div>
            )}
            {current && tagOpen && (() => {
              const own = current.tags || [];
              const mine = (links[current.id]?.keywords || []).filter((k) => !own.includes(k));
              // 前に自分で付けたことのあるタグ（よく使う順）。この問題にまだ付いていないものだけ
              const counts = {};
              Object.values(links || {}).forEach((l) => (l?.keywords || []).forEach((k) => { counts[k] = (counts[k] || 0) + 1; }));
              const recent = Object.keys(counts).filter((k) => !own.includes(k) && !mine.includes(k)).sort((a, b) => counts[b] - counts[a]).slice(0, 8);
              return (
                <div className="card" style={{ marginTop: 8 }}>
                  <div className="hint" style={{ marginBottom: 4 }}>🏷️ この問題のタグ（付けたタグは、検索の「キーワード」で選んでこの問題だけ集めて聞けます）</div>
                  <div className="chip-row" style={{ flexWrap: 'wrap' }}>
                    {own.map((k) => <span key={`o-${k}`} className="chip" title="問題にもとから付いているタグ（外せません）">{k}</span>)}
                    {mine.map((k) => (
                      <button key={`m-${k}`} type="button" className="chip active" aria-label={`タグ「${k}」を外す`} onClick={() => removeTag(k)}>{k} ✕</button>
                    ))}
                    {!own.length && !mine.length && <span className="hint">まだタグはありません</span>}
                  </div>
                  <div className="kw-add" style={{ marginTop: 6 }}>
                    <input
                      type="text"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) addTag(); }}
                      placeholder="付けるタグ（例：苦手・明日もう一度）"
                      aria-label="この問題に付けるタグ"
                    />
                    <button className="btn sm primary" onClick={() => addTag()}>付ける</button>
                  </div>
                  {recent.length > 0 && (
                    <div className="chip-row" style={{ flexWrap: 'wrap', marginTop: 6 }}>
                      <span className="hint">前に付けたタグ：</span>
                      {recent.map((k) => <button key={`r-${k}`} type="button" className="chip" onClick={() => addTag(k)}>＋{k}</button>)}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* 今のセッションの弱点分析（△・✕ をつけた問題から、ジャンル・キーワードの傾向を出す） */}
          {weaknessSummary && (
            <div className="card">
              <div className="section-label" style={{ marginTop: 0 }}>🧭 今のセッションの弱点分析</div>
              {weaknessSummary.topGenres.length > 0 && (
                <p style={{ margin: '4px 0' }}>ジャンル：{weaknessSummary.topGenres.map(([g, c]) => `${g}（${c}）`).join('、')}</p>
              )}
              {weaknessSummary.topTags.length > 0 && (
                <p style={{ margin: '4px 0' }}>キーワード：{weaknessSummary.topTags.map(([tg, c]) => `${tg}（${c}）`).join('、')}</p>
              )}
              <button
                className="btn ghost sm"
                onClick={() => {
                  cancelSpeech();
                  speak(weaknessSummaryToText(weaknessSummary), { rate, pitch: settings.speechPitch || 1, voice: selectedVoice() }).catch(() => {});
                }}
              >
                🔊 弱点分析を読み上げる
              </button>
              <p className="inline-note" style={{ marginTop: 6 }}>
                このボタンは今すぐ好きなタイミングで読み上げます。一周を最後まで聞き終えた時は、これとは別に自動で簡単な終了の知らせ（「一周終了です、お疲れ様でした」等）が流れます。
              </p>
              {/* #21：まちがえた問題"名"だけの軽量な弱点リスト（ジャンル・タグの集計とは別に、
                  個々の問題を聞き返せるようにする）。 */}
              {sessionWrong.length > 0 && (
                <details style={{ marginTop: 8 }}>
                  <summary className="btn ghost sm" style={{ display: 'inline-block' }}>📋 まちがえた問題の名前一覧（{sessionWrong.length}問）</summary>
                  <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
                    {sessionWrong.map((q) => (
                      <li key={q.id} style={{ padding: '2px 0' }}>・{effectiveTags(q, links)[0] || shortStem(q)}</li>
                    ))}
                  </ul>
                  <button
                    className="btn ghost sm"
                    style={{ marginTop: 6 }}
                    onClick={() => {
                      cancelSpeech();
                      const names = sessionWrong.map((q) => effectiveTags(q, links)[0] || shortStem(q)).filter(Boolean);
                      speak(`まちがえた問題は、${names.join('、')}でした。`, { rate, pitch: settings.speechPitch || 1, voice: selectedVoice() }).catch(() => {});
                    }}
                  >
                    🔊 読み上げる
                  </button>
                </details>
              )}
              {weaknessSummary.relatedComparisons.length > 0 && (
                <>
                  <div className="section-label">関連する対比（混同しやすいポイント）</div>
                  {weaknessSummary.relatedComparisons.map((c) => (
                    <div className="compare-item" key={c.id}>
                      <div className="compare-title">{c.title}</div>
                      <ul className="compare-members">
                        {(c.members || []).slice(0, 4).map((m, i) => (<li key={i}>{m}</li>))}
                      </ul>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}
        </>
      )}

      {(source === 'review' || (source === 'filter' && newOnly)) && (() => {
        const isNewOnlyMode = source === 'filter' && newOnly;
        let n;
        if (isNewOnlyMode) {
          n = filteredPool.length;
        } else {
          let reviewBase = customReviewIds ? orderedByCustomIds(customReviewIds) : reviewPool;
          if (filterSubject) reviewBase = reviewBase.filter((q) => q.subject === filterSubject);
          if (filterGenre) reviewBase = reviewBase.filter((q) => q.genre === filterGenre);
          if (filterRound) reviewBase = reviewBase.filter((q) => isSameRound(q.round, filterRound));
          reviewBase = applyNagameAndSnooze(reviewBase);
          n = reviewBase.length;
        }
        const playCount = reviewTarget ? Math.min(n, reviewTarget) : n;
        const narrowedBy = [
          filterSubject && `科目「${filterSubject}」`,
          filterGenre && `ジャンル「${filterGenre}」`,
          filterRound && `回「${formatRound(filterRound)}」`,
        ].filter(Boolean).join('・');
        const rates = completionRateByTarget(audioLog);
        const rateInfo = rates[reviewTarget == null ? 'all' : String(reviewTarget)];
        const lowCompletion = rateInfo && rateInfo.starts >= 3 && rateInfo.rate != null && rateInfo.rate < 0.5;
        return (
          <div className="card" style={{ borderColor: 'var(--accent)', background: 'var(--surface-2)' }}>
            {n > 0
              ? isNewOnlyMode
                ? `🆕 まだ解いていない問題を読み上げ中（対象${n}問${reviewTarget ? `・今回は${playCount}問だけ` : ''}）。`
                : `🔁 「間違えた問題」を読み上げ中（対象${n}問${reviewTarget ? `・今回は${playCount}問だけ` : ''}${customReviewIds ? '・選んだ問題だけ' : ''}${narrowedBy ? `・${narrowedBy}に絞り込み中` : ''}）。上のキーワードを選ぶと通常の読み上げに戻ります（科目・ジャンル・回は選んだまま「誤った問題」を続けられます）。`
              : isNewOnlyMode
              ? 'まだ解いていない問題が0問でした。科目・ジャンル・キーワード・回の絞り込みをゆるめてください。'
              : `🔁 「間違えた問題」を読もうとしましたが、${narrowedBy ? `${narrowedBy}では` : ''}この条件では0問でした。${narrowedBy ? '絞り込みを外すか、' : ''}上のキーワードを選ぶと通常の読み上げに戻ります。`}
            {n > 0 && (
              <>
                {/* 改善案i2：在庫件数を選ぶ前から目立たせる */}
                <p style={{ margin: '8px 0 0', fontWeight: 700 }}>在庫：{n}問</p>
                {!isNewOnlyMode && (
                  <div style={{ marginTop: 6 }}>
                    <label className="autokw-row">
                      <input type="checkbox" checked={nagameOnly} onChange={toggleNagameOnly} />
                      <span>🔎 念のため確認だけ（マスター済みだが保持率が下がった問題のみ）</span>
                    </label>
                    <label className="autokw-row">
                      <input type="checkbox" checked={excludeNagame} onChange={toggleExcludeNagame} />
                      <span>念のため確認を除外（本当に期限が来ている問題だけ）</span>
                    </label>
                    <label className="autokw-row">
                      <input type="checkbox" checked={snoozedOnly} onChange={toggleSnoozedOnly} />
                      <span>😴 先送り（スヌーズ）中の問題だけ</span>
                    </label>
                    <label className="autokw-row">
                      <input type="checkbox" checked={excludeSnoozed} onChange={toggleExcludeSnoozed} />
                      <span>先送り（スヌーズ）中の問題を除外</span>
                    </label>
                  </div>
                )}
                <label className="section-label" style={{ marginTop: 6 }}>今回はどれだけ読みますか？（所要時間は目安）</label>
                <div className="sess-targets">
                  {AUDIO_TARGETS.map((t) => {
                    const estSec = (readTimes * estimateAudioSeconds(Math.min(t, n), { rate: spokenRate, gapSeconds: estGap, nextGapSeconds: estNextGap, pace: audioPace }));
                    return (
                      <button
                        key={t}
                        className={`sess-target ${reviewTarget === t ? 'active' : ''}`}
                        onClick={() => changeReviewTarget(t)}
                      >
                        <span className="sess-target-n">{t}</span>
                        <span className="sess-target-l">{sessionTargetLabel(t)}</span>
                        <span className="sess-target-est">{formatEstimateMinutes(estSec)}{t > n ? `・在庫${n}問` : ''}</span>
                      </button>
                    );
                  })}
                  <button
                    className={`sess-target ${!reviewTarget ? 'active' : ''}`}
                    onClick={() => { explicitAllRef.current = true; changeReviewTarget(null); }}
                  >
                    <span className="sess-target-n">すべて</span>
                    <span className="sess-target-l">{n}問</span>
                    <span className="sess-target-est">{formatEstimateMinutes(readTimes * estimateAudioSeconds(n, { rate: spokenRate, gapSeconds: estGap, nextGapSeconds: estNextGap, pace: audioPace }))}</span>
                  </button>
                </div>
                {/* 新規#4：時間から件数を逆算して選ぶ（今の再生速度・間の設定から見積もる） */}
                <div className="field" style={{ marginTop: 8, marginBottom: 0 }}>
                  <label>時間から選ぶ（今の速度・間から件数を逆算）</label>
                  <div className="chip-row" style={{ marginBottom: 0 }}>
                    {[5, 10, 15, 20, 30].map((min) => (
                      <button
                        key={min}
                        className="chip"
                        onClick={() => {
                          const perItem = (readTimes * audioSecPerItem({ rate: spokenRate, gapSeconds: estGap, nextGapSeconds: estNextGap, pace: audioPace }));
                          const count = Math.max(1, Math.min(n, Math.round((min * 60) / perItem)));
                          changeReviewTarget(count);
                        }}
                      >
                        {min}分
                      </button>
                    ))}
                  </div>
                </div>
                {reviewTarget && reviewTarget > n && (
                  <p className="inline-note" style={{ marginTop: 6 }}>
                    対象は{n}問しかないため、{reviewTarget}問には届かずそこで終わります（繰り返しはしません）。
                  </p>
                )}
                {lowCompletion && (
                  <p className="inline-note" style={{ marginTop: 6 }}>
                    💡 {reviewTarget ?? 'すべて'}はこれまで{rateInfo.starts}回中{rateInfo.finishes}回しか最後まで聞き終えていません。無理せずもう少し少ない件数にしてみては？
                  </p>
                )}
                {/* 完了率の科目別軸（件数の軸しかなかったものを科目でも見られるように） */}
                {(() => {
                  const subjRates = completionRateBySubject(audioLog);
                  const key = filterSubject || '全科目';
                  const r = subjRates[key];
                  if (!r || r.starts < 3 || r.rate == null || r.rate >= 0.5) return null;
                  return (
                    <p className="inline-note" style={{ marginTop: 6 }}>
                      💡 「{key}」はこれまで{r.starts}回中{r.finishes}回しか最後まで聞き終えていません。
                    </p>
                  );
                })()}
                {/* 新規#3：この束をプレイリストに積む（終わったら自動で次の束へ進む） */}
                <button
                  className="btn ghost sm"
                  style={{ marginTop: 8 }}
                  onClick={() => {
                    setPlaylistQueue((q) => [...q, { target: reviewTarget, subject: filterSubject || null, genre: filterGenre || null, round: filterRound || null }]);
                    onToast?.('🎵 プレイリストに積みました（今の束が終わると自動で次へ進みます）');
                  }}
                >
                  🎵 この束をプレイリストに積む
                </button>
                {' '}
                <button
                  className="btn ghost sm"
                  style={{ marginTop: 8 }}
                  onClick={() => downloadFile(logToCsv(audioLog), 'shinkyu_audio_review_log.csv', 'text/csv')}
                >
                  📄 実施ログを書き出す（CSV）
                </button>
                {playlistQueue.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <p className="inline-note" style={{ margin: 0 }}>🎵 プレイリスト（{playlistQueue.length}件、今の束の後に続きます）：</p>
                    <div className="chip-row" style={{ marginTop: 4 }}>
                      {playlistQueue.map((it, i) => (
                        <button
                          key={i}
                          className="chip"
                          onClick={() => setPlaylistQueue((q) => q.filter((_, j) => j !== i))}
                          title="タップで取り消し"
                        >
                          {it.subject || '全科目'}{it.genre ? `・${it.genre}` : ''}{it.round ? `・${formatRound(it.round)}` : ''}×{it.target ?? 'すべて'} ✕
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {snap.finished && total > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <button className="btn accent block" onClick={repeatWithNextBatch}>🔁 もう一度（同じ件数で別の問題を）</button>
                    {onOpenFlashcardKeyword && (
                      <button
                        className="btn ghost block"
                        style={{ marginTop: 6 }}
                        onClick={() => {
                          const tagCounts = new Map();
                          builtPlan.forEach(({ display: it }) => {
                            if (it?.q) effectiveTags(it.q, links).forEach((kw) => tagCounts.set(kw, (tagCounts.get(kw) || 0) + 1));
                          });
                          const top = [...tagCounts.entries()].sort((a, b) => b[1] - a[1])[0];
                          if (top) onOpenFlashcardKeyword(top[0]);
                          else onNavigate && onNavigate('flashcards');
                        }}
                      >
                        🃏 今回の内容をフラッシュカードで確認する
                      </button>
                    )}
                    {sessionWrong.filter((q) => !latestMissType(missTypes[q.id])).length > 0 && (
                      <div style={{ marginTop: 10 }}>
                        <div className="section-label" style={{ marginTop: 0 }}>
                          この誤答、理由は？（未分類の{sessionWrong.filter((q) => !latestMissType(missTypes[q.id])).length}問）
                        </div>
                        {sessionWrong.filter((q) => !latestMissType(missTypes[q.id])).map((q) => (
                          <div key={q.id} style={{ marginBottom: 8 }}>
                            <span className="inline-note" style={{ marginRight: 6 }}>
                              {(q.question || '（図の問題）').slice(0, 20)}…
                            </span>
                            {/* 学習(10・60・300・900)のQuestionCard.jsxと同じ.misstype-row（横スクロール・
                                折り返さない）。以前は素のbtn-rowで、長いラベル（「ケアレス」等）が
                                混ざると折り返して崩れるリスクがあった。 */}
                            <div className="misstype-row" style={{ marginTop: 4 }}>
                              {MISS_TYPES.map((t) => (
                                <button key={t.id} className="chip" onClick={() => onMissType(q.id, t.id)}>
                                  {t.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })()}

      {/* #23・#24：仕上げ期（ロードマップのkind:'goal'フェーズ）に入ったら、文字の過去問を
          増やす案内と倍速の総復習への切り替えを一度だけ声＋カードで案内する。 */}
      {(() => {
        const todayKey = dateKey();
        const isGoalPhase = phaseForDate(todayKey)?.kind === 'goal';
        if (!isGoalPhase || settings.goalPhaseAudioNoticeDate === todayKey) return null;
        return (
          <div className="card" style={{ marginBottom: 10 }}>
            <div className="section-label" style={{ marginTop: 0 }}>🎯 仕上げ期に入りました</div>
            <p className="inline-note" style={{ marginTop: 0 }}>
              文字の過去問を解く練習を増やしましょう。本番は読んで解く形式なので、音だけで覚えた知識も文字で取り出せるようにしておく必要があります。
            </p>
            <div className="btn-row" style={{ flexWrap: 'wrap' }}>
              <button className="btn sm" onClick={() => onNavigate && onNavigate('exam')}>📝 模試（文字）を開く</button>
              <button
                className="btn sm"
                onClick={() => { changeRate(Math.max(rateRef.current || 1, 1.5)); onToast?.('⏩ 倍速（1.5倍以上）の総復習に切り替えました'); }}
              >
                ⏩ 倍速の総復習に切り替える
              </button>
              <button className="btn ghost sm" onClick={() => updateSettings({ goalPhaseAudioNoticeDate: todayKey })}>今日は非表示にする</button>
            </div>
          </div>
        );
      })()}

      {/* 新規#6：時間帯別パフォーマンス分析（Analytics.jsx）と連携 */}
      {(() => {
        const best = isNowBestTime(history);
        if (!best) return null;
        return (
          <div className="card" style={{ marginBottom: 10 }}>
            🕐 今は集中しやすい時間帯です（{best.label}の正答率が高い傾向・{Math.round(best.accuracy * 100)}%）。
          </div>
        );
      })()}

      {/* ⚡ 目を使わない高速インプット・アウトプットの工夫（件数チップと組み合わせて使う） */}
      {(source === 'review' || (source === 'filter' && newOnly)) && (
        <div className="card">
          <div className="section-label" style={{ marginTop: 0 }}>⚡ 目を使わない高速インプット・アウトプットの工夫</div>
          <Opt
            on={skipQuestionText}
            onToggle={() => { fastSkipAutoRef.current = false; setSkipQuestionText((v) => !v); }}
            title="問題文を省略し、正解と一言だけ素早く読む"
            desc="わかっているのに間違えた（ケアレスミス）問題向け。問題文の読み直しを省き、正解と解説の最初の一文だけ読みます。"
          />
          <Opt
            on={progressAnnounceOn}
            onToggle={() => setProgressAnnounceOn((v) => !v)}
            title="10問ごとに進み具合を声で知らせる"
            desc="画面を見ていなくても「残り◯問です」で進み具合が分かります。"
          />
          <Opt
            on={autoRequeueWrongOn}
            onToggle={() => setAutoRequeueWrongOn((v) => !v)}
            title="△・✕にした問題を、最後に自動でもう一度だけ"
            desc="今回のセッションで自己採点した△・✕の問題だけを、聞き終えた直後にもう一度だけ回します。"
          />
          <Opt
            on={beepOn}
            onToggle={() => setBeepOn((v) => !v)}
            title="🔔 考える時間（間）の前後に合図音を鳴らす"
            desc="「考え始め」「答えが来る」の境目を音で知らせます。"
          />
          <Opt
            on={vibrateTickOn}
            onToggle={() => setVibrateTickOn((v) => !v)}
            title="📳 次の問題に進むたびに軽く振動する"
            desc="振動はAndroid系のブラウザのみ対応（iPhone・パソコンは対象外。ブラウザ側の制約でこの設定では直せません）。"
          />
          <Opt
            on={wideTapOn}
            onToggle={() => setWideTapOn((v) => !v)}
            title="👆 画面を大きくタップして自己採点"
            desc="タップ＝○ できた／長押し（0.6秒）＝✕ できない。下の○△✕ボタンの代わりに使えます。"
          />
          <Opt
            on={headphoneOnly}
            onToggle={() => setHeadphoneOnly((v) => !v)}
            title="🎧 イヤホン接続を確認できた時だけ自動再生する"
            desc="誤って周囲にスピーカーで流してしまうのを防ぎます。この端末では正確に分からないことがあります（分からない時は下のチェックで確認してください）。"
          />
          {headphoneOnly && headphoneHint !== true && (
            <label className="autokw-row" style={{ marginTop: 6 }}>
              <input
                type="checkbox"
                checked={settings.audioHeadphoneConfirmedDate === dateKey()}
                onChange={(e) => updateSettings({ audioHeadphoneConfirmedDate: e.target.checked ? dateKey() : null })}
              />
              <span>✓ イヤホンを付けています（今日のうちは覚えておきます）</span>
            </label>
          )}
          <Opt
            on={notifyOn}
            onToggle={toggleNotify}
            title="📣 タブを離れていても、束が終わったら通知で知らせる"
            desc={isNativeApp()
              ? 'アプリ版：裏に回っている・画面を消している間に聞き終えたら、端末の通知で知らせます。'
              : 'この端末がこのタブを閉じずバックグラウンドにある間だけ通知します。アプリを閉じている時や画面OFF時は届きません（ブラウザの仕様）。既定オフで、ONにする時だけ通知の許可を求めます。'}
          />
          <label className="autokw-row" style={{ marginTop: 6 }}>
            <input
              type="checkbox"
              checked={settings.audioWakeLockOff === true}
              onChange={(e) => updateSettings({ audioWakeLockOff: e.target.checked })}
            />
            <span>🔋 画面点灯の維持（Wake Lock）をオフにする（バッテリーを節約。再生中に画面が暗くなることがあります）</span>
          </label>
          <Opt
            on={voiceControlOn}
            onToggle={() => setVoiceControlOn((v) => !v)}
            title="🎙️ 声で自己採点・操作する（○/△/✕・次へ/前へ/止めて/全部できた/◯問目へ/詳細設定を開いて）"
            desc="正解・解説を読み終えたタイミングで一度だけ聞き取ります。「全部できた」で残りをまとめて○に、「53問目へ」で直接その番号へ、「詳細設定を開いて」で詳細設定を開けます。この端末の音声認識機能（アプリ版は Android の音声認識、初めて使う時にマイクの許可を求めます）を使うため、認識のために音声データが音声認識サーバーへ送られる場合があります（端末内保存方針の明示的な例外）。スピーカー再生中はマイクに読み上げ自体が混ざり誤認識することがあるため、イヤホン使用がおすすめです。"
            disabled={!isVoiceCommandSupported()}
          />
          {!isVoiceCommandSupported() && (
            <p className="inline-note">この端末・ブラウザは音声認識に対応していません。</p>
          )}
          {/* 盲目の受験生からの改善提案#4：聞き取り開始時は専用の合図音（高い二連音）が
              beepOnの設定に関わらず鳴るようになったため、案内文を更新した。 */}
          {voiceControlOn && (
            <p className="inline-note">💡 聞き取りが始まる直前に高い二連の合図音が鳴ります（この合図は上の「合図音」設定とは別で、常に鳴ります）。</p>
          )}
          {/* 新規#7：声コマンドの言い回しを自分で登録する辞書 */}
          {voiceControlOn && (
            <div style={{ marginTop: 8 }}>
              <div className="section-label" style={{ marginTop: 0 }}>🗣️ 自分の言い回しを登録する</div>
              {voiceCommandWords.length > 0 && (
                <ul className="pf-list" style={{ listStyle: 'none', padding: 0, margin: '0 0 8px' }}>
                  {voiceCommandWords.map((w, i) => (
                    <li key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                      <span>「{w.word}」→ {w.type === 'grade' ? { maru: '○', sankaku: '△', batsu: '✕' }[w.kind] : { next: '次へ', prev: '前へ', stop: '止めて', allDone: '全部できた', openSettings: '詳細設定を開く' }[w.kind]}</span>
                      <button
                        className="btn ghost sm"
                        onClick={() => updateSettings({ voiceCommandWords: voiceCommandWords.filter((_, j) => j !== i) })}
                      >
                        削除
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="kw-add" style={{ flexWrap: 'wrap' }}>
                <input
                  type="text"
                  value={vcWord}
                  onChange={(e) => setVcWord(e.target.value)}
                  placeholder="聞き取る言葉（例：分かった）"
                />
                <select value={vcKind} onChange={(e) => setVcKind(e.target.value)}>
                  <option value="maru">○ できた</option>
                  <option value="sankaku">△ あいまい</option>
                  <option value="batsu">✕ できない</option>
                  <option value="next">▶ 次へ</option>
                  <option value="prev">◀ 前へ</option>
                  <option value="stop">■ 止めて</option>
                  <option value="allDone">全部できた</option>
                  <option value="openSettings">詳細設定を開く</option>
                </select>
                <button
                  className="btn sm primary"
                  onClick={() => {
                    const word = vcWord.trim();
                    if (!word) return;
                    const type = ['maru', 'sankaku', 'batsu'].includes(vcKind) ? 'grade' : 'nav';
                    updateSettings({ voiceCommandWords: [...voiceCommandWords, { word, type, kind: vcKind }] });
                    setVcWord('');
                  }}
                >
                  追加
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* A3：3分の2バッファ術（学習10・60・300・900と同じ共有コンポーネント）。音声でも
          時間から計画し、基礎タスク分だけ先に聞けるようにする。 */}
      {!audioBufferPlan && !audioBufferUsage && !(source === 'review' || (source === 'filter' && newOnly) || source === 'keyword' || source === 'daily' || source === 'weak') && (
        <BufferPlanCard
          subject={filterSubject || undefined}
          history={history}
          settings={settings}
          updateSettings={updateSettings}
          mood={mood}
          onStart={startAudioBufferPlan}
          secPerQuestion={(readTimes * audioSecPerItem({ rate: spokenRate, gapSeconds: estGap, nextGapSeconds: estNextGap, pace: audioPace }))}
          paceNote={audioPace && (audioPace.n || 0) >= PACE_MIN_SAMPLES ? 'これまで実際に聞いたペース' : '読み上げの速さと間の秒数'}
          startDisabled={(source === 'filter' ? filteredPool.length : questions.length) === 0}
          onToast={onToast}
        />
      )}

      {/* ○の見直し・○の高速回転（学習10・60・300・900と同じ共有コンポーネント。検索の絞り込みを引き継ぐ） */}
      {!audioBufferPlan && !audioBufferUsage && !(source === 'review' || (source === 'filter' && newOnly) || source === 'keyword' || source === 'daily' || source === 'weak') && (
        <MaruReviewCard
          maruStatusAll={maruStatusAll}
          maruUncertainCount={maruUncertainCount}
          maruExcludeMastered={maruExcludeMastered}
          setMaruExcludeMastered={setMaruExcludeMastered}
          maruStatusFiltered={maruStatusFiltered}
          maruPool={maruPool}
          onStartReview={(pool) => startMaruAudio(pool, false)}
          onStartFast={(pool) => startMaruAudio(pool, true)}
          onGoAnalytics={onNavigate ? () => onNavigate('analytics') : undefined}
        />
      )}

      {/* 🎯 このセッションの設定（件数・再生スタイル）。「間違えた問題」「まだ解いていない問題だけ」
          には専用の件数チップが別にあるため、ここは連結学習モード（1〜10）・通常の全件読み上げ・
          タグ読み上げ・検索結果の読み上げ向け（二重のUIにならないよう排他にする）。 */}
      {!(source === 'review' || (source === 'filter' && newOnly) || source === 'keyword' || source === 'daily' || source === 'weak') && (() => {
        const n = mode > 0
          ? (filterActive ? filteredPool : questions).length
          : source === 'filter' ? filteredPool.length
          : source === 'tagged' ? taggedQuestions.length
          : questions.length;
        return (
          <div className="card">
            <div className="section-label" style={{ marginTop: 0 }}>🎯 このセッションの設定</div>
            <p className="inline-note" style={{ marginTop: 0 }}>
              今読み上げている内容（連結学習モード・全件・検索結果など）向けの件数設定です。
              「間違えた問題」「まだ解いていない問題だけ」を選ぶと、この代わりに専用の件数カードに切り替わります。
            </p>
            {n > 0 ? (
              <>
                <p style={{ margin: '0 0 8px', fontWeight: 700 }}>対象の目安：{n}問</p>
                <label className="section-label" style={{ marginTop: 0 }}>今回はどれだけ読みますか？</label>
                <div className="sess-targets">
                  {AUDIO_TARGETS.map((t) => {
                    const estSec = (readTimes * estimateAudioSeconds(Math.min(t, n), { rate: spokenRate, gapSeconds: estGap, nextGapSeconds: estNextGap, pace: audioPace }));
                    return (
                      <button
                        key={t}
                        className={`sess-target ${reviewTarget === t ? 'active' : ''}`}
                        onClick={() => changeReviewTarget(t)}
                      >
                        <span className="sess-target-n">{t}</span>
                        <span className="sess-target-l">{sessionTargetLabel(t)}</span>
                        <span className="sess-target-est">{formatEstimateMinutes(estSec)}{t > n ? `・在庫${n}問` : ''}</span>
                      </button>
                    );
                  })}
                  <button
                    className={`sess-target ${!reviewTarget ? 'active' : ''}`}
                    onClick={() => { explicitAllRef.current = true; changeReviewTarget(null); }}
                  >
                    <span className="sess-target-n">すべて</span>
                    <span className="sess-target-l">{n}問</span>
                    <span className="sess-target-est">{formatEstimateMinutes(readTimes * estimateAudioSeconds(n, { rate: spokenRate, gapSeconds: estGap, nextGapSeconds: estNextGap, pace: audioPace }))}</span>
                  </button>
                </div>
                {reviewTarget && reviewTarget > n && (
                  <p className="inline-note" style={{ marginTop: 6 }}>
                    対象は{n}問しかないため、{reviewTarget}問には届かずそこで終わります（繰り返しはしません）。
                  </p>
                )}
                {/* ユーザー指定：科目の音声を再生していく（インプット）時も、10問ごとに
                    「残り◯◯問」を声で知らせられるように。以前は「間違えた問題」
                    「まだ解いていない問題だけ」専用カードにしかトグルが無く、
                    ここ（連結学習モード・全件読み上げ等）からは操作できなかった。 */}
                <Opt
                  on={progressAnnounceOn}
                  onToggle={() => setProgressAnnounceOn((v) => !v)}
                  title="🔔 10問ごとに残り件数を声で知らせる"
                  desc="画面を見ていなくても「残り◯◯問です」で進み具合が分かります。"
                />
                {snap.finished && total > 0 && (
                  <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={repeatWithNextBatch}>
                    🔁 もう一度（同じ件数で別の問題を）
                  </button>
                )}
                {/* A5：周回速度ログ（音声版）。学習10・60・300・900と同じ考え方で前回と所要時間を比べる */}
                {snap.finished && audioLastRoundInfo && audioLastRoundInfo.target === toAudioRoundTarget(reviewTarget || total) && (
                  <p className="inline-note" style={{ marginTop: 8 }}>
                    🔁 音声での通算{audioLastRoundInfo.roundNo}回目（{audioLastRoundInfo.count}問）・⏱ 所要時間 {formatDuration(audioLastRoundInfo.ms)}
                    {audioLastRoundInfo.prev && (() => {
                      const pct = speedupPct(audioLastRoundInfo.ms, audioLastRoundInfo.count, audioLastRoundInfo.prev.ms, audioLastRoundInfo.prev.count);
                      if (pct == null) return null;
                      return pct > 0 ? `（前回より1問あたり${pct}%短縮）` : pct < 0 ? `（前回より1問あたり${Math.abs(pct)}%遅くなっています）` : '（前回とほぼ同じペース）';
                    })()}
                  </p>
                )}
                {/* A4：完了画面のジャンル別正答率（苦手順）。Quiz/Session/Review/Examと同じ単一の正を使う */}
                {snap.finished && audioGenreBreakdown && audioGenreBreakdown.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <div className="section-label" style={{ marginTop: 0 }}>ジャンル別正答率（苦手順）</div>
                    {/* 盲目の受験生からの改善提案#6：色分けバー（赤黄緑）は声だけでは伝わらない
                        ため、同じ内訳を読み上げるボタンを添える。 */}
                    <button
                      className="btn ghost sm"
                      style={{ marginBottom: 6 }}
                      onClick={() => {
                        cancelSpeech();
                        const txt = audioGenreBreakdown
                          .map(([g, s]) => `${g}、${Math.round((s.correct / s.total) * 100)}パーセント、${s.total}問中${s.correct}問正解`)
                          .join('。 ');
                        speak(`ジャンル別正答率、苦手順です。${txt}。`, { rate, pitch: settings.speechPitch || 1, voice: selectedVoice() }).catch(() => {});
                      }}
                    >
                      🔊 ジャンル別正答率を読み上げる
                    </button>
                    {/* 学習(10・60・300・900)と同じ色付きバー（赤=低い・黄=中・緑=高い）で
                        苦手度を一目で見せる（以前は文字だけだった）。 */}
                    <ul className="genre-stats">
                      {(showAllAudioGenres ? audioGenreBreakdown : audioGenreBreakdown.slice(0, 6)).map(([g, s]) => {
                        const p = Math.round((s.correct / s.total) * 100);
                        return (
                          <li key={g}>
                            <span className="gs-name">{g}</span>
                            <span className="gs-bar"><i style={{ width: `${p}%`, background: p < 60 ? 'var(--wrong)' : p < 80 ? 'var(--warn)' : 'var(--correct)' }} /></span>
                            <span className="gs-num">{p}%（{s.correct}/{s.total}）</span>
                          </li>
                        );
                      })}
                    </ul>
                    {audioGenreBreakdown.length > 6 && (
                      <button className="btn ghost sm block" style={{ marginTop: 6 }} onClick={() => setShowAllAudioGenres((v) => !v)}>
                        {showAllAudioGenres ? '折りたたむ' : `もっと見る（残り${audioGenreBreakdown.length - 6}件）`}
                      </button>
                    )}
                  </div>
                )}
                {/* 今回の誤答・あいまい一覧（学習10・60・300・900の完了画面と同じく、実際の問題文を見せる） */}
                {snap.finished && sessionWrong.length > 0 && (() => {
                  const sankakuN = sessionWrong.filter((q) => sessionWrongKinds[q.id] === 'sankaku').length;
                  const batsuN = sessionWrong.length - sankakuN;
                  return (
                    <div style={{ marginTop: 8 }}>
                      <div className="section-label" style={{ marginTop: 0 }}>今回の誤答・あいまい（{sessionWrong.length}問）</div>
                      <p className="inline-note" style={{ marginTop: 0 }}>
                        自己採点で「△ あいまい」「✕ できない」を選んだ問題も含みます（△{sankakuN}問・✕{batsuN}問）。
                      </p>
                      <ul className="wrong-list">
                        {sessionWrong.map((q) => {
                          const k = sessionWrongKinds[q.id] === 'sankaku' ? 'sankaku' : 'batsu';
                          return (
                            <li key={q.id}>
                              <span className={`wl-mark ${k}`}>{k === 'sankaku' ? '△' : '✕'}</span>
                              <span className="wl-ans">{q.type === 'ox' ? `正解 ${q.answer === 0 ? '○' : '✕'}` : `正解 ${q.answer + 1}`}</span>
                              <span className="wl-q">{q.question}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })()}
                {/* A6：明日の最初の1タスクを決めておく（学習10・60・300・900と同じ仕組み） */}
                {snap.finished && (
                  <div style={{ marginTop: 10 }}>
                    <div className="section-label" style={{ marginTop: 0 }}>📌 明日の最初の1タスクを決めておく</div>
                    <p className="inline-note" style={{ marginTop: 0 }}>
                      次にアプリを開いた時、ホーム画面の一番上に表示されます。
                    </p>
                    <div className="chip-row" style={{ marginBottom: 8 }}>
                      {sessionWrong.length > 0 && (
                        <button className="chip" onClick={() => setAudioNextTaskInput(`音声で苦手を${Math.min(sessionWrong.length, 10)}問だけ聞き直す`)}>
                          音声で苦手を{Math.min(sessionWrong.length, 10)}問だけ聞き直す
                        </button>
                      )}
                      <button className="chip" onClick={() => setAudioNextTaskInput('音声学習で5分だけ聞く')}>音声学習で5分だけ聞く</button>
                    </div>
                    <div className="kw-add">
                      <input
                        type="text"
                        value={audioNextTaskInput}
                        onChange={(e) => setAudioNextTaskInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && saveAudioNextTaskDraft()}
                        placeholder="例：音声で苦手を5問だけ聞き直す"
                      />
                      <button className="btn sm primary" onClick={saveAudioNextTaskDraft}>保存</button>
                    </div>
                    {audioNextTaskSavedAt > 0 && <p className="hint" style={{ marginTop: 6 }}>保存しました。ホーム画面の一番上に出ます。</p>}
                  </div>
                )}
              </>
            ) : (
              <p className="inline-note">対象が0問です。検索条件をゆるめてください。</p>
            )}
            <div className="field" style={{ marginTop: 8, marginBottom: 0 }}>
              <label>再生スタイル</label>
              <div className="chip-row" style={{ marginBottom: 0 }}>
                <button className={`chip ${!outputModeOn ? 'active' : ''}`} onClick={() => changeOutputMode(false)}>
                  📻 インプット（聞くだけ・自動で正解まで進む）
                </button>
                <button className={`chip ${outputModeOn ? 'active' : ''}`} onClick={() => changeOutputMode(true)}>
                  ✋ アウトプット（止めて、自分で解答してから正解を見る）
                </button>
              </div>
              <p className="inline-note" style={{ marginTop: 6 }}>
                アウトプットを選ぶと、問題のあと自動では正解に進まず止まって待ちます。四択は選択肢を、○×は「○ 正しい／✕ 誤り」を押して答えると、
                ○✕が自動で記録されて正解・解説へ進みます（選ばずに「解答を見る」で進むこともできます）。同じ切り替えはプレーヤーの中にもあります。
              </p>
            </div>
          </div>
        );
      })()}

      {/* 連結モード（1〜10）。検索でしぼった範囲に対して読み方を選ぶ。よく使う順に並びます。
          2026-11-08追加：10件すべてを常に全展開すると画面が長くなりすぎるため、既定では
          上位3件＋現在選んでいるモードだけを表示し、「もっと見る」で全展開する。 */}
      <div className="section-label">連結学習モード（読み方を選ぶ・よく使う順）</div>
      <div className="mode-list">
        <button className={`mode-card ${mode === 0 ? 'active' : ''}`} onClick={() => changeMode(0)}>
          <span className="mode-ico">🎧</span>
          <span className="mode-body">
            <span className="mode-title">通常（そのまま順に読む）</span>
            <span className="mode-desc">検索でしぼった問題を、問題→間→正解の順にそのまま読み上げます。</span>
          </span>
        </button>
        {(modesExpanded ? sortedModes : sortedModes.filter((m, i) => i < 3 || m.id === mode)).map((m) => (
          <button
            key={m.id}
            className={`mode-card ${mode === m.id ? 'active' : ''}`}
            onClick={() => changeMode(m.id)}
          >
            <span className="mode-ico">{m.icon}</span>
            <span className="mode-body">
              <span className="mode-title">{m.id}. {m.title}</span>
              <span className="mode-desc">{m.desc}</span>
              <span className="mode-when">✨ こんな時におすすめ：{m.when}</span>
            </span>
          </button>
        ))}
      </div>
      {sortedModes.length > 3 && (
        <button className="btn ghost sm block" style={{ marginBottom: 10 }} onClick={() => setModesExpanded((v) => !v)}>
          {modesExpanded ? '折りたたむ' : `もっと見る（他${sortedModes.length - 3}件の読み方）`}
        </button>
      )}

      {builtPlan.length > 0 && (
        <>
          {/* 読み上げる面（暗記カード：表＝問題／裏＝答え） */}
          <div className="card">
            <div className="section-label" style={{ marginTop: 0 }}>読み上げる面（表＝問題／裏＝答え）</div>
            <div className="chip-row">
              {[
                { v: 'both', l: '表面・裏面' },
                { v: 'front', l: '表面のみ（問題）' },
                { v: 'back', l: '裏面のみ（答え）' },
              ].map((o) => (
                <button key={o.v} className={`chip ${readSide === o.v ? 'active' : ''}`} onClick={() => setReadSide(o.v)}>
                  {o.l}
                </button>
              ))}
            </div>
            <div className="hint" style={{ marginTop: 6 }}>
              「表面のみ」で問題だけを聞いて思い出す練習、「裏面のみ」で答えの総ざらいができます。
            </div>
            <Opt
              on={readChoices}
              onToggle={() => setReadChoices((v) => !v)}
              title="表（問題）で選択肢も読む（四択）"
              desc="四択の1〜4の選択肢も表面で読み上げます。本番と同じ形で耳から確認できます。"
            />
            {(readChoices || mode === 6) && (
              <Opt
                on={shuffleChoicesOn}
                onToggle={() => setShuffleChoicesOn((v) => !v)}
                title="選択肢の順番をシャッフルして読む"
                desc="「いつも3番が正解」のように位置で覚えてしまうのを防ぎます。読み上げる時だけ順番を入れ替え、正解の番号も読み替えます。"
              />
            )}
            {(readChoices || mode === 6) && (
              <Opt
                on={firstLetterOnly}
                onToggle={() => setFirstLetterOnly((v) => !v)}
                title="🔤 選択肢は頭文字だけ読む（頭文字法）"
                desc="各選択肢の最初の1文字だけを読みます。頭文字をつなげて覚える練習向け。"
              />
            )}
            <Opt
              on={recallMode}
              onToggle={() => setRecallMode((v) => !v)}
              title="🧠 記憶定着モード（想起→答え→反復）"
              desc="問題のあと「答えは？」と促して“思い出す間”を長めにとり、正解の核心をもう一度読みます。手が使えなくても記憶に残りやすくなります。"
            />
            <Opt
              on={pureRecallOn}
              onToggle={() => setPureRecallOn((v) => !v)}
              title="🙊 完全想起モード（選択肢を読まない）"
              desc="記憶定着モードを兼ね、選択肢は一切読まず問題文だけ→無音→声に出す→正解、という本番に近い想起練習にします（間もさらに長めになります）。"
            />
            <Opt
              on={adaptiveGapOn}
              onToggle={() => setAdaptiveGapOn((v) => !v)}
              title="⏳ 無音の長さを自分のペースに合わせる"
              desc="固定の秒数ではなく、これまでの解答テンポ（科目ごとの目安）から1問ごとに間の長さを計算し直します。"
            />
            <Opt
              on={voiceAnswerOn}
              onToggle={() => setVoiceAnswerOn((v) => !v)}
              title="🎙️ 声で解答モード"
              desc="声で実際の答えを言い、音声認識の結果が正解語と一致した時だけ自動で○にします。聞き取れない・一致しない時は自動✕にはせず、黙ってそのまま正解を読みます（聞き取りの誤りで✕が付かないようにするため）。"
            />
            {/* 盲目の受験生からの改善提案#3（2026-11-14）：スワイプ操作自体は「間違えた問題」
                限定ではなくどのモードのプレーヤーにも常に効くため、オフにする設定も同じく
                常に見える位置（読み上げる面カード）に置く（以前は「間違えた問題」専用カードの
                中にあり、他モードでは辿り着けなかった。実機QAで発見・修正）。 */}
            <Opt
              on={swipeNavOn}
              onToggle={() => setSwipeNavOn((v) => !v)}
              title="👉 左右スワイプで前へ／次へ"
              desc="スクリーンリーダー（VoiceOver・TalkBack等）自身のスワイプ操作とぶつかる場合はオフにしてください（自動では判別できません）。"
            />
            <Opt
              on={timeBreakOn}
              onToggle={() => setTimeBreakOn((v) => !v)}
              title="⏱ 5分ごとに休憩を提案する"
              desc="聞き続けすぎないよう、再生した時間で5分ごとに区切ります（60問ごとの区切りとは別）。"
            />
            <Opt
              on={earRestOn}
              onToggle={() => setEarRestOn((v) => !v)}
              title="👂 30分再生したら耳を休める提案をする"
              desc="再生し続けた時間（一時停止中は数えません）が30分を超えたら、休憩と音量を少し下げる提案をします。"
            />
          </div>

          {/* 2026-11-08追加：連結学習の工夫・再生モード（繰り返し/シャッフル/スリープ/今日の目標）・
              ボイスクローン・声を選ぶ・再生速度や間の調整・読み方の補正は、ふだんは一度決めたら
              あまり触らない細かい調整なので「詳細設定」として既定で折りたたむ
              （よく使う設定＝検索・件数・連結学習モード選びとは別に分ける）。 */}
          <button className="btn ghost sm block" style={{ margin: '10px 0' }} onClick={() => setDetailSettingsOpen((v) => !v)}>
            {detailSettingsOpen ? '🔧 詳細設定を閉じる' : '🔧 詳細設定を開く（連結学習の工夫・再生モード・声・再生速度・読み方の補正）'}
          </button>
          {detailSettingsOpen && (
            <>
          {/* 連結学習の工夫（初心者向け説明つき） */}
          <div className="card">
            <div className="section-label" style={{ marginTop: 0 }}>連結学習の工夫（読み上げ方）</div>
            <Opt
              on={readSubject}
              onToggle={() => setReadSubject((v) => !v)}
              title="問題の前に科目名を読む"
              desc="「解剖学。問題。…」のように科目名を先に読みます。同じ科目が続く間は、科目が変わった所でだけ読みます。"
            />
            <Opt
              on={chain}
              onToggle={toggleChain}
              title="関連する言葉へ自動で続ける（芋づる式）"
              desc="1つの言葉が終わると、つながりの強い言葉へ自動で進みます。（キーワードで回す／今日の連結のとき）"
            />
            <Opt
              on={storyPauseOn}
              onToggle={() => setStoryPauseOn((v) => !v)}
              title="📖 場面が変わる所の間を長めに取る（ストーリー法）"
              desc="キーワード（場面）が切り替わる直前の間を長くして、話の場面転換として聞き取りやすくします。"
            />
            <Opt
              on={readingTemplateOn}
              onToggle={() => setReadingTemplateOn((v) => !v)}
              title="📐 科目の決まった順番を声で確認する"
              desc="科目を選んだ時に一度だけ、その科目の決まった読み上げ順（例：解剖学＝起始→停止→支配神経→作用）を案内します。問題ごとに自動で並べ替えるものではありません。"
            />
            <Opt
              on={readHint}
              onToggle={() => setReadHint((v) => !v)}
              title="答えの前にヒントを読む"
              desc="思い出すきっかけ（キーワード）を先に読み上げます。思い出す力が鍛えられます。"
            />
            <Opt
              on={keywordEmphasisOn}
              onToggle={() => setKeywordEmphasisOn((v) => !v)}
              title="🔊 キーワードを声でも強調する"
              desc="画面の反転表示（二重符号化）は声には乗りません。キーワードの前後に一拍おいて、声だけでも「ここが大事な語」と伝わるようにします。"
            />
            <Opt
              on={newSlowdownOn}
              onToggle={() => setNewSlowdownOn((v) => !v)}
              title="🐢 まだ解いていない新しい問題は等速で読む"
              desc="再生速度を上げていても、一度も解いたことが無い問題は、問題文も解答・解説も等速以下に戻します（倍速の上げすぎ対策）。"
            />
            <Opt
              on={whyOnAnswerOn}
              onToggle={() => setWhyOnAnswerOn((v) => !v)}
              title="🤔 答えの後に「なぜ」を一言添える"
              desc="正解・誤答に関わらず、答えのあとに「自分の言葉でもう一度言ってみましょう」を添えます。"
            />
            <Opt
              on={ifThenOn}
              onToggle={() => setIfThenOn((v) => !v)}
              title="🔀 「もし〜なら」を読む"
              desc="橈骨神経・正中神経など、代表的な神経が障害された時の所見（正常の逆）を答えのあとに読みます。"
            />
            <Opt
              on={prependReviewOn}
              onToggle={() => setPrependReviewOn((v) => !v)}
              title="🔁 新しい問題の前に復習を1問"
              desc="科目を選んで読み上げる時、始める前に復習対象を1問だけ挟みます（新しい範囲ばかりに偏らせない対策）。"
            />
            <Opt
              on={walkingDetectOn}
              onToggle={async () => {
                if (walkingDetectOn) { setWalkingDetectOn(false); return; }
                if (typeof window === 'undefined' || typeof window.DeviceMotionEvent === 'undefined') {
                  onToast?.('この端末・ブラウザはモーションの検知に対応していません');
                  return;
                }
                // iPhone はタップした瞬間（ユーザー操作の中）に許可を求めないと、許可の画面が出ないまま断られる
                if (typeof window.DeviceMotionEvent.requestPermission === 'function') {
                  try {
                    const perm = await window.DeviceMotionEvent.requestPermission();
                    if (perm !== 'granted') { onToast?.('モーションの許可が得られませんでした'); return; }
                  } catch (e) { onToast?.('モーションの許可が得られませんでした'); return; }
                }
                setWalkingDetectOn(true);
              }}
              title="🚶 歩行中は速度を少し落とす（モーション検知）"
              desc="体の動きの大きさから簡易的に判定するだけで、歩行そのものを正確に検知する技術ではありません。対応していない機種・ブラウザもあります。iPhoneでは最初にモーションの許可を求めます。"
            />
            <Opt
              on={reverse}
              onToggle={() => setReverse((v) => !v)}
              title="逆向きにも確認する"
              desc="答えから問題を思い出す練習を追加します。両方向で覚えられます。"
            />
            <Opt
              on={summary}
              onToggle={toggleSummary}
              title="最後にまとめを読む"
              desc="その言葉に関する要点を、最後にまとめて読み上げます。（キーワードで回すとき）"
            />
            <Opt
              on={flashcard}
              onToggle={toggleFlashcard}
              title="用語カードモード"
              desc="問題ではなく『言葉 → 意味・要点』だけを短く読みます。すき間時間の暗記に。（キーワードで回すとき）"
            />
          </div>

          {/* 再生モード */}
          <div className="card">
            <div className="mode-toggles">
              <button className={`mode-toggle ${loop ? 'on' : ''}`} onClick={() => setLoop((v) => !v)}>
                🔁 繰り返し {loop ? 'オン' : 'オフ'}
              </button>
              <button className={`mode-toggle ${shuffleOn ? 'on' : ''}`} onClick={toggleShuffle}>
                🔀 シャッフル {shuffleOn ? 'オン' : 'オフ'}
              </button>
            </div>
            <div className="field" style={{ marginTop: 14, marginBottom: 0 }}>
              <label>スリープタイマー（自動停止）</label>
              <div className="chip-row" style={{ marginBottom: 0 }}>
                {sleepOptions.map((m) => (
                  <button
                    key={m}
                    className={`chip ${sleepMin === m ? 'active' : ''}`}
                    onClick={() => {
                      setSleepMin(m);
                      engine.setSleep(m);
                    }}
                  >
                    {m === 0 ? 'オフ' : `${m}分`}
                  </button>
                ))}
              </div>
              <div className="hint">寝る前の“ながら再生”に。<strong>経過した「時間」</strong>で自動的に止めます（何問聞いたかは問いません）。</div>
            </div>
            <div className="field" style={{ marginTop: 14, marginBottom: 0 }}>
              <label>今日の目標（問題数）</label>
              <div className="chip-row" style={{ marginBottom: 0 }}>
                {goalOptions.map((g) => (
                  <button
                    key={g}
                    className={`chip ${goal === g ? 'active' : ''}`}
                    onClick={() => { setGoal(g); goalNotifiedRef.current = false; }}
                  >
                    {g === 0 ? 'オフ' : `${g}問`}
                  </button>
                ))}
              </div>
              <div className="hint">スリープタイマーとは別の仕組みです。自動では止まらず、<strong>解いた「問題数」</strong>が目標に達した時だけ声で知らせます。</div>
            </div>
          </div>

          {/* ボイスクローン（自分の声・任意／BYOK） */}
          <div className="card">
            <div className="section-label" style={{ marginTop: 0 }}>🎤 自分の声（ボイスクローン・任意）</div>
            {voiceClone.voiceId ? (
              <>
                <p className="inline-note">
                  登録済み：<strong>{voiceClone.voiceName || 'マイボイス'}</strong>
                  {!voiceCloneApiKey && '（APIキー未設定のため使用できません）'}
                </p>
                <label className="switch-row">
                  <input
                    type="checkbox"
                    checked={!!voiceClone.enabled}
                    onChange={(e) => updateSettings({ voiceClone: { ...voiceClone, enabled: e.target.checked } })}
                  />
                  <span>この声で読み上げる（オフ＝下の「声を選ぶ」を使用）</span>
                </label>
                {cloneActive && typeof navigator !== 'undefined' && navigator.connection &&
                  (navigator.connection.saveData || /2g/.test(navigator.connection.effectiveType || '')) && (
                  <p className="inline-note" style={{ color: 'var(--warn, #b06a00)' }}>
                    📶 データセーバー・低速回線が検出されました。自分の声（ボイスクローン）は読み上げのたびに通信が発生します。
                    気になる場合は上の「この声で読み上げる」をオフにしてください。
                  </p>
                )}
              </>
            ) : (
              <p className="inline-note">
                自分の声を読み上げ声にできます。
                <button className="btn ghost sm" style={{ marginLeft: 8 }} onClick={() => onNavigate && onNavigate('settings')}>
                  設定画面で追加
                </button>
              </p>
            )}
          </div>

          {/* 声を選ぶ（聞き取りやすい6種）。2026-11-08追加：6種を常に全展開すると場所を取るため、
              既定では今選んでいる声だけを表示し、「声を選び直す」で全展開する。 */}
          <div className="card" style={{ opacity: cloneActive ? 0.5 : 1 }}>
            <div className="section-label" style={{ marginTop: 0 }}>🎙️ 声を選ぶ（聞き取りやすい6種）</div>
            {!voicesExpanded && (() => {
              const cur = VOICE_PRESETS.find((p) => p.id === settings.voicePreset) || VOICE_PRESETS[0];
              return (
                <p className="inline-note" style={{ marginTop: 0 }}>
                  今の声：<strong>{cur?.gender === 'female' ? '👩' : '👨'} {cur?.label || '未選択'}</strong>
                  {cur?.desc ? `（${cur.desc}）` : ''}
                </p>
              );
            })()}
            <div className="voice-grid" style={voicesExpanded ? undefined : { display: 'none' }}>
              {VOICE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  className={`voice-card ${settings.voicePreset === p.id ? 'active' : ''}`}
                  onClick={() => pickVoicePreset(p)}
                >
                  <span className="voice-ico">{p.gender === 'female' ? '👩' : '👨'}</span>
                  <span className="voice-body">
                    <span className="voice-label">{p.label}</span>
                    <span className="voice-desc">{p.desc}</span>
                  </span>
                  <span className="voice-play">🔊</span>
                </button>
              ))}
            </div>
            <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => setVoicesExpanded((v) => !v)}>
              {voicesExpanded ? '折りたたむ' : '声を選び直す（6種から試聴）'}
            </button>
            <div className="hint" style={{ marginTop: 8 }}>
              タップするとその声で試聴します。端末で使える日本語音声に合わせて自動調整（声質・高さ・速さ）。
              {voices.length === 0 && ' ※この端末は日本語音声が見つかりません。端末の音声（TTS）を追加すると使えます。'}
            </div>
          </div>

          {/* 再生設定 */}
          <div className="card">
            <div className="field">
              <label>再生速度</label>
              <div className="chip-row">
                {rateOptions.map((r) => (
                  <button
                    key={r}
                    className={`chip ${Math.abs(rate - r) < 0.001 ? 'active' : ''}`}
                    onClick={() => changeRate(r)}
                  >
                    {r.toFixed(2)}×
                  </button>
                ))}
              </div>
              <div className="range-row">
                <input
                  type="range"
                  aria-label="再生速度"
                  min={MIN_SPEECH_RATE}
                  max={MAX_SPEECH_RATE}
                  step="0.05"
                  value={rate}
                  onChange={(e) => changeRate(Number(e.target.value))}
                />
                <span className="range-val">{rate.toFixed(2)}×</span>
              </div>
              <div className="hint">0.5倍〜4倍まで、0.05刻みで変えられます。速くするほど聞き取りにくくなるので、少しずつ上げるのがおすすめです。</div>
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>問題文と正解の「間」（秒）</label>
              <div className="range-row">
                <input
                  type="range" min="0" max="10" step="1" value={gap}
                  onChange={(e) => { const v = Number(e.target.value); setGap(v); updateSettings({ gapSeconds: v }); }}
                />
                <span className="range-val">{gap}秒</span>
              </div>
              <div className="hint">解答を思い出す時間として使えます。プレーヤーの「考える間」が「答えに合わせる」の時は、答えの種類で決まります（単語3秒・1文6秒・3つ以上の列挙10秒・○×2秒）。「いつも同じ」の時は、四択が3秒、○×・比較・数字などはこの設定に従います。</div>
            </div>
            <div className="field" style={{ marginTop: 12, marginBottom: 0 }}>
              <label>解答・解説のあと、次の問題まで待つ時間（秒）</label>
              <div className="range-row">
                <input
                  type="range" min="0" max="15" step="1" value={nextGap}
                  onChange={(e) => { const v = Number(e.target.value); setNextGap(v); updateSettings({ nextGapSeconds: v }); }}
                />
                <span className="range-val">{nextGap}秒</span>
              </div>
              <div className="hint">規定の時間がたつと自動で次の問題へ進みます（ボタン操作は不要です）。</div>
            </div>
          </div>

          {/* 読み上げ方の工夫（2026-11-23）。押した時に読み込む部品（起動時の束を増やさない） */}
          <Suspense fallback={<div className="card"><div className="hint">読み込み中…</div></div>}>
            <SpeechStyleCard
              speechStyle={speechStyle}
              setSpeechStyle={setSpeechStyle}
              recommended={SPEECH_RECOMMENDED}
              dictCount={readingDict.length}
              onToast={onToast}
            />
          </Suspense>

          {/* 「この言葉が分からない」で残した言葉の一覧（長押しでコピー・一部だけコピー） */}
          <div className="card">
            <div className="section-label" style={{ marginTop: 0 }}>❓ 分からなかった言葉（{unknownWords.length}語）</div>
            <Suspense fallback={<div className="hint">読み込み中…</div>}>
              <UnknownWordsList words={unknownWords} onChange={setUnknownWords} lookup={lookupWordMeaning} onToast={onToast} />
            </Suspense>
          </div>

          {/* 読み方の手動補正辞書（TTSが誤読する語を直す） */}
          <div className="card">
            <div className="section-label" style={{ marginTop: 0 }}>🗣️ 読み方の手動補正</div>
            <div className="hint" style={{ marginBottom: 8 }}>
              音声合成が読み間違える言葉があれば、正しい読み方（ひらがな・カタカナ）を登録できます。読み上げの時だけ置き換わり、画面の文字は変わりません。
              ここで登録した読みは、アプリの読みの一覧よりいつも優先します。
              読み方の癖は声（端末の音声）ごとに違うので、直らない時は「声を選び直す」で別の声も試してください。
            </div>
            {Object.keys(settings.pronunciationFixes || {}).length > 0 && (
              <ul className="pf-list" style={{ listStyle: 'none', padding: 0, margin: '0 0 10px' }}>
                {Object.entries(settings.pronunciationFixes || {}).map(([term, reading]) => (
                  <li key={term} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                    <span>{term} → {reading}</span>
                    <button className="btn ghost sm" onClick={() => removePronunciationFix(term)}>削除</button>
                  </li>
                ))}
              </ul>
            )}
            <div className="kw-add" style={{ flexWrap: 'wrap' }}>
              <input
                type="text"
                value={pfTerm}
                onChange={(e) => setPfTerm(e.target.value)}
                placeholder="誤読される言葉（例：経穴）"
              />
              {isVoiceCommandSupported() && (
                <button className="btn ghost sm" aria-label="誤読される言葉を声で入力" onClick={() => dictateInto(setPfTerm, '誤読される言葉')}>🎙️</button>
              )}
              <input
                type="text"
                value={pfReading}
                onChange={(e) => setPfReading(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addPronunciationFix()}
                placeholder="正しい読み方（例：けいけつ）"
              />
              {isVoiceCommandSupported() && (
                <button className="btn ghost sm" aria-label="正しい読み方を声で入力" onClick={() => dictateInto(setPfReading, '正しい読み方')}>🎙️</button>
              )}
              <button className="btn sm primary" onClick={addPronunciationFix}>追加</button>
            </div>
            <Suspense fallback={null}>
              <ReadingDictTools
                readingDict={readingDict}
                userFixes={settings.pronunciationFixes || {}}
                onPreview={(t) => { cancelSpeech(); speak(applyPronunciation(t), { rate, voice: selectedVoice() }).catch(() => {}); }}
                onImport={(clean) => updateSettings({ pronunciationFixes: { ...(settings.pronunciationFixes || {}), ...clean } })}
                onToast={onToast}
              />
            </Suspense>
            {/* #52：誤読報告の履歴一覧（辞書は上書きされるため、いつ何を報告したかは別に残す） */}
            {pronReportLog.length > 0 && (
              <details style={{ marginTop: 10 }}>
                <summary className="btn ghost sm" style={{ display: 'inline-block' }}>📜 これまでの報告履歴（{pronReportLog.length}件）</summary>
                <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
                  {pronReportLog.map((e, i) => (
                    <li key={i} className="inline-note" style={{ padding: '3px 0' }}>
                      {new Date(e.at).toLocaleString('ja-JP')}：{e.term} → {e.reading}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
            </>
          )}

          <div className="audio-note">
            <strong>🎧 アプリ内なら画面を移動しても再生は続きます</strong>
            <p>
              再生中に「一問一答」や「分析」など他の画面へ移っても音声は途切れません。下に出るミニプレーヤーでどこからでも停止・スキップできます。
              再生中は<strong>ロック画面・通知にメディアプレーヤー（再生/停止・前へ/次へ）が表示</strong>され、他アプリに切り替えても残ります（対応ブラウザ）。
              ただし端末を完全にバックグラウンド化・画面OFFにすると、OSの仕様で読み上げ自体は止まることがあります（Webアプリ共通の制限）。
              いちばん途切れにくくするには、<strong>ホーム画面に追加してアプリとして起動</strong>してのご利用がおすすめです。
            </p>
          </div>
        </>
      )}
    </div>
  );
}

// 赤い長丸の2時間コースの表示。残り時間はここだけが1秒ごとに描き直す（音声学習の画面全体を毎秒描き直さないため）。
// 画面の読み上げ（スクリーンリーダー）には、毎秒変わる残り時間ではなく「勉強／休憩の切り替え」だけを知らせる。
// アプリ版で、端末の読み上げに日本語の音声データが無い等で読めない時だけ理由を出す（ブラウザ版では何も出さない）。
function NativeTtsWarning() {
  const snap = engine.useAudioEngine();
  const [problem, setProblem] = useState(null);
  const [battery, setBattery] = useState(null); // true＝最適化の対象外、false＝対象のまま、null＝分からない
  const [batteryHidden, setBatteryHidden] = useState(() => {
    try { return localStorage.getItem('audioBatteryTipHidden') === '1'; } catch (e) { return false; }
  });
  useEffect(() => {
    let alive = true;
    const check = () => {
      nativeTtsProblem().then((p) => { if (alive) setProblem(p); });
      nativeBatteryIgnoring().then((b) => { if (alive) setBattery(b); });
    };
    check();
    // 設定画面から戻ってきた時に見直す（日本語の音声データを入れた・電池の最適化を外した直後）
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; document.removeEventListener('visibilitychange', onVis); };
  }, []);
  useEffect(() => {
    if (!snap.ttsUnavailable) return;
    nativeTtsProblem().then((p) => setProblem(p || '端末の読み上げを使えませんでした。'));
    engine.clearTtsUnavailable();
  }, [snap.ttsUnavailable]);
  return (
    <>
      {problem && (
        <div className="card" role="alert" style={{ borderColor: 'var(--wrong)' }}>
          <strong>🔇 読み上げを使えません</strong>
          <p className="inline-note" style={{ marginTop: 6 }}>{problem}</p>
          <button type="button" className="btn small" style={{ marginTop: 8 }} onClick={() => openNativeTtsSettings()}>
            ⚙️ 端末の読み上げの設定を開く
          </button>
        </div>
      )}
      {battery === false && !batteryHidden && (
        <div className="card">
          <strong>🔋 画面を消しても聞き続けたい時</strong>
          <p className="inline-note" style={{ marginTop: 6 }}>
            このアプリが電池の最適化の対象のままだと、画面を消している間に端末が読み上げを止めることがあります。
            止まる時は、設定でこのアプリを最適化の対象から外してください（外すかどうかはあなたが決めます）。
          </p>
          <div className="btn-row" style={{ marginTop: 8 }}>
            <button type="button" className="btn small" onClick={() => openNativeBatterySettings()}>電池の最適化の設定を開く</button>
            <button type="button" className="btn small ghost" onClick={() => {
              setBatteryHidden(true);
              try { localStorage.setItem('audioBatteryTipHidden', '1'); } catch (e) { /* noop */ }
            }}>表示しない</button>
          </div>
        </div>
      )}
    </>
  );
}

function PillCourseStatus({ course, playing, onStop }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const ph = COURSE_PHASES[course.phaseIndex];
  if (!ph) return null;
  const ord = coursePhaseOrdinal(course.phaseIndex);
  const left = Math.max(0, Math.ceil((course.endAt - Date.now()) / 1000));
  const now = Date.now();
  const hm = hhmmOf(courseScheduledEnd(course.phaseIndex, course.endAt));
  const nowD = new Date(now);
  const nowHms = `${hhmmOf(now)}:${String(nowD.getSeconds()).padStart(2, '0')}`;
  const timeline = courseTimeline(course.phaseIndex, course.endAt);
  const isBreak = ph.type === 'break';
  const state = isBreak ? '☕ 休憩（無音）' : (playing ? '📖 勉強（再生中）' : '📖 勉強（一時停止中）');
  return (
    <div className={`pill-course${isBreak ? ' break' : ''}`}>
      <span className="sr-only" role="status" aria-live="polite">{`${isBreak ? '休憩' : '勉強'} ${ord.n}/${ord.total}`}</span>
      <span className="pill-course-main" aria-hidden="true">
        {state} {ord.n}/{ord.total}・残り {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
      </span>
      <span className="pill-course-clock">
        <span>🕐 今 <b>{nowHms}</b></span>
        <span>🏁 終了予定 <b>{hm}</b></span>
      </span>
      <span className="pill-course-sub">
        2時間コース{course.subject ? `（${course.subject}の誤答・△✕）` : ''}
        {isBreak ? '・休憩が終わると続きから再生します' : ''}
      </span>
      <ol className="pill-course-plan" aria-label="2時間コースの予定">
        {timeline.map((t, i) => (
          <li key={i} className={`${t.type} ${t.state}`} aria-current={t.state === 'now' ? 'step' : undefined}>
            <span className="pcp-name">{t.type === 'break' ? '☕ 休憩' : '📖 勉強'}{t.n}・{t.min}分</span>
            <span className="pcp-time">{hhmmOf(t.start)}〜{hhmmOf(t.end)}</span>
            <span className="pcp-mark">{t.state === 'done' ? '済' : t.state === 'now' ? '▶ 今' : ''}</span>
          </li>
        ))}
      </ol>
      <button type="button" className="btn ghost sm" onClick={onStop}>コースをやめる</button>
    </div>
  );
}

// 「途中で止まる」の原因を見るための、止まった記録（audioEngine.js の recordStop）。
// 画面を消して聞いていると、なぜ止まったかが分からないので、理由・時刻・何問目か・画面が消えていたかを出す。
function StopLogCard() {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState([]);
  useEffect(() => { if (open) setList(engine.loadStopLog()); }, [open]);
  const fmt = (t) => {
    const d = new Date(t);
    const p2 = (n) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  };
  return (
    <details className="card" style={{ marginBottom: 10, padding: '8px 12px' }} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary style={{ cursor: 'pointer', fontSize: 13 }}>🔎 止まった記録（なぜ止まったか）</summary>
      {open && (
        <div style={{ marginTop: 8 }}>
          {list.length === 0 ? (
            <p className="hint">まだ記録はありません。再生中に止まると、ここに理由が残ります。</p>
          ) : (
            <>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: 13 }}>
                {list.map((x, i) => (
                  <li key={i} style={{ padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                    {fmt(x.at)}　{x.pos}問目　{engine.STOP_REASON_LABELS[x.reason] || x.reason}{x.count > 1 ? `（${x.count}回）` : ''}{x.hidden ? '（画面が消えていた）' : ''}
                  </li>
                ))}
              </ul>
              <p className="hint" style={{ marginTop: 6 }}>
                「そのほか」「進まなくなったので読み直した」が多い時は、その時刻と何問目かを教えてもらえると原因をしぼれます。
              </p>
              <button type="button" className="btn ghost sm" onClick={() => { engine.clearStopLog(); setList([]); }}>記録を消す</button>
            </>
          )}
        </div>
      )}
    </details>
  );
}

