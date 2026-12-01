import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/lib/speechGloss.js';
import * as D from '../src/data/speechGlossData.js';
import { KEIKETSU_CARDS } from '../src/data/keiketsuCards.js';
import { TOYO_GLOSSARY_ROWS } from '../src/data/toyoGlossaryTerms.js';
import { GLOSSARY_TERMS } from '../src/data/glossaryTerms.js';

const map = G.buildMeaningMap({ data: D, toyoRows: TOYO_GLOSSARY_ROWS, glossaryTerms: GLOSSARY_TERMS, cards: KEIKETSU_CARDS });

test('意味・作用・場所を添え、同じ束で2回目は言わない', () => {
  const seen = new Set();
  const a = G.addMeanings('正解は、1番、上腕二頭筋。', map, { seen });
  assert.match(a, /上腕二頭筋、肘を曲げて/);
  assert.equal(G.addMeanings('上腕二頭筋の作用。', map, { seen }), '上腕二頭筋の作用。');
  // 長い言葉の一部（上腕二頭筋腱）には添えない
  assert.equal(G.addMeanings('上腕二頭筋腱', map, { seen: new Set() }), '上腕二頭筋腱');
  // 経穴は場所を添え、説明の中の「。」で文を切らない
  const b = G.addMeanings('足三里は胃経の合穴。', map, { seen: new Set() });
  assert.match(b, /足三里、場所は、膝のお皿/);
  assert.ok(!/押してみてください。は/.test(b));
  // 1つの文に2つまで
  const c = G.addMeanings('滑脈・紅舌・黄苔・刺痛', map, { seen: new Set() });
  assert.equal((c.match(/、/g) || []).length >= 2 && !/刺すような/.test(c), true);
});

test('ふつうの言葉と同じ経穴名（水分・中枢）には場所を添えない', () => {
  assert.equal(G.addMeanings('水分の摂取と中枢神経', map, { seen: new Set() }), '水分の摂取と中枢神経');
});

test('設定で切った種類は添えない', () => {
  const m = G.buildMeaningMap({ data: D, cards: KEIKETSU_CARDS, opts: { muscleAction: false } });
  assert.equal(G.addMeanings('上腕二頭筋。', m, { seen: new Set() }), '上腕二頭筋。');
});

test('略語の正式名：選択肢に正式名がある時は問題文で添えない', () => {
  assert.equal(G.expandAbbreviations('ALSの症状', D.ABBREVIATIONS), 'ALS、筋萎縮性側索硬化症、の症状');
  assert.equal(G.expandAbbreviations('ALSの症状', D.ABBREVIATIONS, '筋萎縮性側索硬化症、多発性硬化症'), 'ALSの症状');
  assert.equal(G.expandAbbreviations('MMT2', D.ABBREVIATIONS), 'MMT2、徒手筋力テスト');
  // 長い英字の一部には当てない
  assert.equal(G.expandAbbreviations('IADLとHIVX', D.ABBREVIATIONS), 'IADL、手段的日常生活動作、とHIVX');
});

test('聞き間違えやすい言葉：単独の時だけ添え、経絡の正式名や経穴の前では添えない', () => {
  assert.equal(G.hearCautions('心経に属する。', D.HEAR_CAUTIONS), '心経、心の経絡のほう、に属する。');
  assert.equal(G.hearCautions('手の少陰心経', D.HEAR_CAUTIONS), '手の少陰心経');
  assert.equal(G.hearCautions('心経の少海', D.HEAR_CAUTIONS), '心経の少海');
  assert.match(G.hearCautions('寒邪が侵入', D.HEAR_CAUTIONS), /寒邪、冷えの邪気のほう、が/);
  assert.equal(G.hearCautions('心悸亢進', D.HEAR_CAUTIONS), '心悸亢進');
});

test('長い名前を区切る・並びの数・だから・左右', () => {
  assert.equal(G.chunkLongNames('足の少陽胆経'), '足の、少陽、胆経');
  assert.equal(G.chunkLongNames('長橈側手根伸筋'), '長橈側、手根、伸筋');
  assert.equal(G.chunkLongNames('胸鎖乳突筋'), '胸鎖乳突筋');
  assert.equal(G.countLists('肺・心・肝は陰'), '3つ、肺・心・肝は陰');
  assert.equal(G.countLists('A・Bは'), 'A・Bは');
  assert.equal(G.causeWords('閉塞が起こったため、心不全になる。'), '閉塞が起こった。だから、心不全になる。');
  // 目的の「ため」は変えない
  assert.equal(G.causeWords('重さを支えるため、太い鍼を使う。'), '重さを支えるため、太い鍼を使う。');
  assert.match(G.sideWho('右手寸口の沈', D.SIDE_WHO), /患者さん自身の右の手首/);
});

test('残した言葉の意味は、アプリの一覧から探せる・無ければ空', () => {
  const ctx = { data: D, toyoRows: TOYO_GLOSSARY_ROWS, glossaryTerms: GLOSSARY_TERMS, cards: KEIKETSU_CARDS };
  assert.match(G.lookupMeaning('嗜眠', ctx), /眠気/);
  assert.equal(G.lookupMeaning('あいうえお', ctx), '');
  const m = G.buildMeaningMap({ saved: [{ term: '自分語', meaning: '自分で書いた意味' }] });
  assert.equal(G.addMeanings('自分語です', m, { seen: new Set() }), '自分語、自分で書いた意味、です');
});
