// 耳だけで思い浮かべやすくする読み上げの添え書き（2026-12-01）。純関数のみ（画面・保存に触れない）。
// 画面の文字は変えず、声に出す直前（AudioMode.jsx の applyPronunciation）にだけかける。
// 後読みの正規表現は使わない（古い Safari で読み込みごと落ちる）。

const KANJI = /[一-龥々〆ヶ]/;
const SAFE_PREFIX = '左右両各';
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 言葉の前後が別の漢字につながっている時（「右上腕二頭筋」は前の「右」だけなら可、「心悸亢進」は不可）は添えない
export function standsAlone(str, offset, len) {
  const prev = str[offset - 1] || '';
  const next = str[offset + len] || '';
  if (KANJI.test(next)) return false;
  if (KANJI.test(prev)) {
    if (!SAFE_PREFIX.includes(prev)) return false;
    if (KANJI.test(str[offset - 2] || '')) return false;
  }
  return true;
}

// 添えたあとに句読点が続く時は読点を重ねない
const tailComma = (str, end) => (/^$|[。、・！？!?」』）)]/.test(str.charAt(end)) ? '' : '、');

// ---- 14：長い名前を区切って読む ----
// 「足の少陽胆経」→「足の、少陽、胆経」、「長橈側手根伸筋」→「長橈側、手根、伸筋」
const MERIDIAN_FULL = /(手|足)の(太陰|少陰|厥陰|太陽|少陽|陽明)(心包|三焦|大腸|小腸|膀胱|肺|胃|脾|心|腎|胆|肝)経/g;
const MUSCLE_TAIL = /(伸筋|屈筋|外転筋|内転筋|回内筋|回外筋|対立筋)$/;
export function chunkLongNames(text) {
  let t = String(text || '').replace(MERIDIAN_FULL, (m, a, b, c) => `${a}の、${b}、${c}経`);
  t = t.replace(/[一-龥]{6,}筋/g, (name) => {
    let s = name;
    const i = s.indexOf('手根');
    if (i >= 2) s = `${s.slice(0, i)}、${s.slice(i)}`;
    const tail = s.match(MUSCLE_TAIL);
    if (tail) {
      const at = s.length - tail[0].length;
      const before = s.slice(0, at).replace(/、$/, '');
      if (before.split('、').pop().length >= 2) s = `${before}、${tail[0]}`;
    }
    return s;
  });
  return t;
}

// ---- 33：並んだ言葉の前に数を言う ----
// 「肺・心・肝は」→「3つ、肺、心、肝は」。数字の入った並び（1・2・3）や長すぎる項目は数えない。
const LIST_RE = /[一-龥ぁ-んァ-ヶー]{1,10}(?:・[一-龥ぁ-んァ-ヶー]{1,10}){2,}/g;
export function countLists(text) {
  const str = String(text || '');
  return str.replace(LIST_RE, (m, offset) => {
    const n = m.split('・').length;
    // すでに「3つの」などと書いてある時は言わない
    if (/[0-9０-９一二三四五六七八九十]+(つ|個|種類)/.test(str.slice(Math.max(0, offset - 6), offset))) return m;
    return `${n}${n < 10 ? 'つ' : 'こ'}、${m}`;
  });
}

// ---- 24：原因と結果を「だから」でつなぐ ----
// 目的の「ため」（支えるため、防ぐため）と区別できる形だけ：
// 〜たため／〜いため／〜であるため／〜なため／〜いる・ある・なる・れる・られるため、と「そのため」。
export function causeWords(text) {
  let t = String(text || '');
  t = t.replace(/そのため、/g, 'だから、');
  t = t.replace(/(た|い|である|いる|ある|なる|れる)ため、/g, '$1。だから、');
  t = t.replace(/([一-龥ぁ-ん])なため、/g, '$1だ。だから、');
  return t;
}

// ---- 67：左右がだれから見た向きか（必要な所だけ） ----
export function sideWho(text, rules) {
  let t = String(text || '');
  for (const [re, fn] of rules || []) {
    re.lastIndex = 0;
    t = t.replace(re, fn);
  }
  return t;
}

// ---- 3：略語の正式名 ----
// guard：問題文・選択肢の段で読む時に、正式名が選択肢などに書いてあれば答えになるので添えない
export function expandAbbreviations(text, abbr, guard = '') {
  if (!abbr) return text || '';
  const str = String(text || '');
  const keys = Object.keys(abbr).sort((a, b) => b.length - a.length);
  if (!keys.length) return str;
  const re = new RegExp(`(${keys.map(escRe).join('|')})([0-9]*)`, 'g');
  const done = new Set();
  return str.replace(re, (m, key, digits, offset) => {
    const prev = str[offset - 1] || '';
    const next = str[offset + m.length] || '';
    if (/[A-Za-z0-9]/.test(prev) || /[A-Za-z]/.test(next) || (next === '-' && /[A-Za-z0-9]/.test(str[offset + m.length + 1] || ''))) return m;
    const full = abbr[key];
    if (!full || done.has(key) || str.includes(full) || (guard && guard.includes(full))) return m;
    done.add(key);
    return `${m}、${full}${tailComma(str, offset + m.length)}`;
  });
}

// ---- 13：聞き間違えやすい言葉 ----
// 1つの文で各語の最初の1回だけ。経絡の正式名の中（足の厥陰肝経）・経穴の前（心経の少海）は、
// 前後で何のことか分かるので添えない。
export function hearCautions(text, cautions) {
  if (!cautions) return text || '';
  const str = String(text || '');
  const keys = Object.keys(cautions).sort((a, b) => b.length - a.length);
  if (!keys.length) return str;
  const re = new RegExp(keys.map(escRe).join('|'), 'g');
  const done = new Set();
  return str.replace(re, (term, offset) => {
    if (done.has(term) || !standsAlone(str, offset, term.length)) return term;
    const before = str.slice(Math.max(0, offset - 4), offset);
    if (/経$/.test(term) && (/[陰陽明]、?$/.test(before) || str.charAt(offset + term.length) === 'の')) return term;
    const note = cautions[term] && cautions[term].note;
    if (!note || str.includes(note)) return term;
    done.add(term);
    return `${term}、${note}のほう${tailComma(str, offset + term.length)}`;
  });
}

// ---- 1・7・8・11・20・26・27・28・29・30・46：意味・場所・作用を添える ----
const firstSentence = (s) => String(s || '').split('。')[0].replace(/（[^（）]*）|\([^()]*\)/g, '').trim();

// 経穴カードの部位から、最初の文（かっこを除く）を場所として使う
export function cardLocation(card) {
  const s = firstSentence(card && card.location);
  return s.length > 50 ? s.split('、').slice(0, 2).join('、') : s;
}

// 添える言葉の一覧を作る。種類ごとに設定で切れる（opts のキーが false なら入れない）。
// 強い順：自分で残した言葉 → 筋肉 → 形 → 色 → 痛み → 脈 → 面と向き → 経穴 → 用語の意味
export function buildMeaningMap({ data = {}, toyoRows = [], glossaryTerms = [], cards = [], saved = [], opts = {} } = {}) {
  const map = new Map();
  const put = (term, desc, kind) => {
    if (!term || term.length < 2 || !desc || map.has(term)) return;
    map.set(term, { desc, kind });
  };
  const on = (k) => opts[k] !== false;
  if (on('unknownWords')) for (const w of saved || []) put(w && w.term, w && String(w.meaning || '').trim(), 'saved');
  if (on('muscleAction')) for (const [t, d] of Object.entries(data.MUSCLE_ACTIONS || {})) put(t, d, 'muscle');
  if (on('shapeWords')) for (const [t, d] of Object.entries(data.SHAPE_WORDS || {})) put(t, d, 'shape');
  if (on('colorWords')) for (const [t, d] of Object.entries(data.COLOR_WORDS || {})) put(t, d, 'color');
  if (on('painWords')) for (const [t, d] of Object.entries(data.PAIN_WORDS || {})) put(t, d, 'pain');
  if (on('pulseWords')) for (const [t, d] of Object.entries(data.PULSE_WORDS || {})) put(t, d, 'pulse');
  if (on('planeWords')) for (const [t, d] of Object.entries(data.PLANE_WORDS || {})) put(t, d, 'plane');
  if (on('acuLocation') || on('acuDaily')) {
    const daily = data.ACUPOINT_DAILY || {};
    const common = new Set(data.ACU_COMMON || []);
    for (const c of cards || []) {
      if (!c || !c.name || common.has(c.name)) continue;
      const d = on('acuDaily') && daily[c.name] ? daily[c.name] : (on('acuLocation') ? cardLocation(c) : '');
      if (!d) continue;
      put(c.name, `場所は、${d}${opts.acuPress !== false ? '。押してみてください' : ''}`, 'acupoint');
    }
  }
  if (on('glossMeaning')) {
    const skip = new Set(data.GLOSS_SKIP || []);
    for (const r of toyoRows || []) {
      const d = firstSentence(r && r[2]);
      if (r && !skip.has(r[0]) && d && d.length <= 45) put(r[0], d, 'term');
    }
    for (const g of glossaryTerms || []) {
      const d = firstSentence(g && g.description);
      if (g && !skip.has(g.title) && d && d.length <= 45) put(g.title, d, 'term');
    }
  }
  return map;
}

// 自分で残した言葉の意味を、ほかの一覧から探す（見つからなければ空）
export function lookupMeaning(term, { data = {}, toyoRows = [], glossaryTerms = [], cards = [] } = {}) {
  const map = buildMeaningMap({ data: { ...data, GLOSS_SKIP: [] }, toyoRows, glossaryTerms, cards, opts: { acuPress: false } });
  const hit = map.get(String(term || '').trim());
  return hit ? hit.desc : '';
}

// 文の中の言葉に意味を添える。seen（Set）にある言葉は添えない（同じ束で2回目以降は言わない）。
// 1つの文に添えるのは cap 個まで（長くなりすぎて本文が聞き取れなくなるため）。
export function addMeanings(text, map, { seen = null, cap = 2 } = {}) {
  if (!map || !map.size) return text || '';
  const str = String(text || '');
  const re = meaningRe(map);
  let count = 0;
  return str.replace(re, (term, offset) => {
    if (count >= cap || (seen && seen.has(term)) || !standsAlone(str, offset, term.length)) return term;
    const { desc } = map.get(term) || {};
    if (!desc || str.includes(desc)) return term;
    count++;
    if (seen) seen.add(term);
    // 文の途中に入れるので、説明の中の「。」は読点にする（「…所。押してみてください、は胃経の」と文が切れていた）
    return `${term}、${desc.replace(/。/g, '、')}${tailComma(str, offset + term.length)}`;
  });
}
const reCache = new WeakMap();
function meaningRe(map) {
  let re = reCache.get(map);
  if (!re) {
    re = new RegExp([...map.keys()].sort((a, b) => b.length - a.length).map(escRe).join('|'), 'g');
    reCache.set(map, re);
  }
  re.lastIndex = 0;
  return re;
}
