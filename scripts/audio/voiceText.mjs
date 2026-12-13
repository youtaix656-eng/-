// ダウンロード用の音声（VOICEVOX）で読む前に、文字の形を耳で分かる形に直す（2026-12-14）。
// アプリの読み上げ（端末の声）には使わない。VOICEVOX は英字をつづりで読むことがあるので、
// ①日本語のあとの（英語だけの言い換え）は落とす ②英語の言葉・略語はかなの読みにする ③＞＜は読める形にする。
// 読みは手で持つ（推定しない）。全範囲計画の問題を調べて見つかったものだけ。

// 日本語の言葉のあとに付いた（英語だけ）の言い換えは、耳では同じことを2回言うだけなので落とす
const GLOSS = /([^\x00-\x7F（）])（[A-Za-z][A-Za-z .'\-]*[A-Za-z]）/g;

// 長い言い方から先に当てる
export const ENGLISH_READINGS = {
  'Methicillin-Resistant Staphylococcus Aureus': 'メチシリン耐性黄色ブドウ球菌',
  'Roland-Morris Disability Questionnaire': 'ローランド・モリス障害質問票',
  'Disseminated Intravascular Coagulation': '播種性血管内凝固',
  'Calcitonin Gene-Related Peptide': 'カルシトニン遺伝子関連ペプチド',
  'Functional Independence Measure': '機能的自立度評価法',
  'patellar tendon weight bearing': 'パテラ・テンドン・ウェイト・ベアリング',
  'arteriosclerosis obliterans': '閉塞性動脈硬化症',
  'Mini-Mental State Examination': 'ミニメンタルステート検査',
  'Balanced Forearm Orthosis': 'バランスド・フォアアーム・オーソシス',
  'Activities of Daily Living': '日常生活動作',
  'Graft-Versus-Host reaction': '移植片対宿主反応',
  'Human Papilloma Virus': 'ヒトパピローマウイルス',
  'Low energy availability': 'ロー・エナジー・アベイラビリティ',
  'primordial prevention': 'プライモーディアル・プリベンション',
  'Timed up and go test': 'タイムドアップアンドゴーテスト',
  'internal impingement': 'インターナル・インピンジメント',
  'manual muscle test': '徒手筋力テスト',
  'Quality of Life': 'クオリティ・オブ・ライフ',
  'Subjective data': 'サブジェクティブ・データ',
  'Objective data': 'オブジェクティブ・データ',
  'Edinger-Westphal': 'エディンガー・ウェストファル',
  'Instrumental': 'インストゥルメンタル',
  'skip lesion': 'スキップ・リージョン',
  'key muscle': 'キーマッスル',
  'assessment': 'アセスメント',
  'Perfect O': 'パーフェクトオー',
  'K-complex': 'ケイ複合',
  'end-feel': 'エンドフィール',
  'Mirizzi': 'ミリッチ',
  'density': 'デンシティ',
  'wheeze': 'ウィーズ',
  'Thymus': 'サイマス',
  'Plan': 'プラン',
  'risk': 'リスク',
  'NaHCO3': '炭酸水素ナトリウム',
  'HbA1c': 'ヘモグロビン・エーワンシー',
  'Scl-70': 'エスシーエル・ななじゅう',
  'PaCO2': 'ピーエーシーオーツー',
  'SaO2': 'エスエーオーツー',
  'ATPase': 'エーティーピーアーゼ',
  'NSAIDs': 'エヌセイズ',
  'mRNA': 'メッセンジャー・アールエヌエー',
  'tRNA': 'トランスファー・アールエヌエー',
  'rRNA': 'リボソーム・アールエヌエー',
  'cAMP': 'サイクリック・エーエムピー',
  'GnRH': 'ジーエヌアールエイチ',
  'METs': 'メッツ',
  'vol%': 'ボリュームパーセント',
  'Torr': 'トル',
  'MHz': 'メガヘルツ',
  'HCl': 'エイチシーエル',
  'hCG': 'エイチシージー',
  'CoA': 'コエー',
  'IgE': 'アイジーイー',
  'IgA': 'アイジーエー',
  'IgG': 'アイジージー',
  'IgM': 'アイジーエム',
  'IgD': 'アイジーディー',
  'Cl-': 'クロールイオン',
  'mol': 'モル',
  'Ca²⁺': 'カルシウムイオン',
  'Ca2+': 'カルシウムイオン',
  'Na+': 'ナトリウムイオン',
  'Na⁺': 'ナトリウムイオン',
  'K+': 'カリウムイオン',
  'K⁺': 'カリウムイオン',
  'H+': '水素イオン',
  'H⁺': '水素イオン',
  'pH': 'ピーエイチ',
  'Rh': 'アールエイチ',
  'mV': 'ミリボルト',
  'Ia': 'いちエー',
  'Ib': 'いちビー',
};
const KEYS = Object.keys(ENGLISH_READINGS).sort((a, b) => b.length - a.length);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 英字の言葉の一部に当たらないよう、前後が英字でない所だけ（後読みは使わない）
const WORD_RE = new RegExp(`(^|[^A-Za-z])(${KEYS.map(esc).join('|')})(?![A-Za-z])`, 'g');

export function prepareForVoice(text) {
  let s = String(text || '').replace(/パーフェクトO（Perfect O）/g, 'パーフェクトオー');
  s = s.replace(GLOSS, '$1');
  s = s.replace(WORD_RE, (_, pre, w) => pre + ENGLISH_READINGS[w]);
  // 「AがBより大きい順」の連なり（＞が2つ以上）は、読点で区切って並びとして読む
  s = s.replace(/[^、。（）＞>\s]+(?:\s*[＞>]\s*[^、。（）＞>\s]+){2,}/g, (m) => m.split(/\s*[＞>]\s*/).join('、'));
  // 数字の前の＜＞は「未満・超」（単位まで含めて、そのあとに付ける）
  s = s.replace(/\s*[＜<]\s*([\d.]+\s*[A-Za-z/%μ]*)/g, '、$1未満').replace(/\s*[＞>]\s*([\d.]+\s*[A-Za-z/%μ]*)/g, '、$1超');
  // 数字のあとの g はグラム（g/dL などの単位は読みの辞書に任せる）
  s = s.replace(/(\d)\s*g(?![A-Za-z/])/g, '$1グラム');
  // 残った1つだけの＞＜は「大なり・小なり」
  s = s.replace(/\s*[＞>]\s*/g, '、大なり、').replace(/\s*[＜<]\s*/g, '、小なり、');
  return s;
}
