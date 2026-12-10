import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { homophoneNotesFor, appendHomophoneNotes } from '../src/lib/homophoneNotes.js';
import { HOMOPHONE_WORDS } from '../src/data/homophoneNotes.js';
import { buildReadingDict } from '../src/lib/speechText.js';
import { SPEECH_READINGS } from '../src/data/speechReadings.js';
import { INDEX_READINGS } from '../src/data/indexReadings.js';
import { TERM_READINGS } from '../src/lib/yomi.js';
import { KEIKETSU_CARDS } from '../src/data/keiketsuCards.js';
import { KEIZETSU_INDEX } from '../src/data/keizetsuIndex.js';

// アプリより広い読みの一覧（教科書の索引・索引の読みも足す）で全問題を調べる
const dict = buildReadingDict({
  cards: KEIKETSU_CARDS,
  termReadings: { ...TERM_READINGS, ...INDEX_READINGS, ...Object.fromEntries(KEIZETSU_INDEX.map((e) => [e.term, e.reading])) },
  common: SPEECH_READINGS,
});

test('1問の中に同じ読みが2つ以上ある時だけ、区別の言い方を出す', () => {
  const q = { type: 'choice', question: '井穴はどれか。', choices: ['少沢', '少衝', '少商', '中衝'] };
  const n = homophoneNotesFor(q, dict);
  assert.deepEqual([...n.keys()].sort(), ['少商', '少衝']);
  assert.equal(homophoneNotesFor({ type: 'choice', question: '井穴はどれか。', choices: ['少沢', '少商', '中衝', '関衝'] }, dict).size, 0);
  // ○×は問題文だけ
  assert.equal(homophoneNotesFor({ type: 'ox', question: '少海は心経である。', choices: ['小海', '照海'] }, dict).size, 0);
  const t = appendHomophoneNotes('1番、少衝。2番、少商。3番、中衝。', n, new Set(), dict);
  assert.equal(t, '1番、少衝、すくないつくのしょうしょう。2番、少商、すくないあきないのしょうしょう。3番、中衝。');
});

test('同じ段では同じ言葉を1回だけ・長い言葉の一部には当てない', () => {
  const n = homophoneNotesFor({ type: 'choice', question: '舌苔はどれか。', choices: ['薄苔', '白苔', '黄苔', '剥苔'] }, dict);
  assert.equal(n.size, 3);
  const said = new Set();
  assert.equal(appendHomophoneNotes('薄白苔がみられる。', n, said, dict), '薄白苔がみられる。');
  const a = appendHomophoneNotes('正解は、4番、剥苔。解説。剥苔は…。', n, said, dict);
  assert.equal(a, '正解は、4番、剥苔、はがれるこけのはくたい。解説。剥苔は…。');
  // 文の途中は、その言葉のすぐあとに入れる
  assert.equal(appendHomophoneNotes('白苔は寒、剥苔は陰虚。', n, new Set(), dict), '白苔、しろいこけのはくたい、は寒、剥苔、はがれるこけのはくたい、は陰虚。');
});

test('全問題：1問の中で同じ読みになる言葉には、すべて区別の言い方がある', async () => {
  const dir = new URL('../src/data/', import.meta.url);
  const missing = [];
  let hits = 0;
  for (const f of fs.readdirSync(dir).filter((x) => /Questions\.js$/.test(x))) {
    const m = await import(new URL(f, dir));
    const arr = m.default || Object.values(m).find(Array.isArray) || [];
    for (const q of arr) {
      if (!q || !q.question) continue;
      const n = homophoneNotesFor(q, dict);
      if (n.size) hits += 1;
      // HOMOPHONE_WORDS に無い言葉（区別の言い方が決まっていない）を集める
      const all = homophoneNotesFor(q, dict, new Proxy({}, { get: (_, w) => `?${String(w)}` }));
      for (const w of all.keys()) if (!HOMOPHONE_WORDS[w]) missing.push(`${q.id}:${w}`);
    }
  }
  assert.ok(hits >= 5);
  assert.deepEqual(missing, []);
});
