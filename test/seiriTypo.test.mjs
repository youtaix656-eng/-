// 生理学○×（seiri-ox-）の誤字脱字・表記ゆれの見張り（2026-12-05・ユーザー指定「毎回誤字脱字チェック」）。
// 新しいバッチを足すたびに、ここで機械的に引っかかるものを先に直す（目で読む確認の代わりではない）。
import test from 'node:test';
import assert from 'node:assert/strict';
import seiri from '../src/data/seiriQuestions.js';
import { INDEX_READINGS } from '../src/data/indexReadings.js';
import { SPEECH_READINGS } from '../src/data/speechReadings.js';
import { TERM_READINGS } from '../src/lib/yomi.js';

const OX = seiri.filter((q) => String(q.id).startsWith('seiri-ox-'));
const texts = (q) => [['question', q.question], ['explanation', q.explanation], ['tags', (q.tags || []).join('|')]];
const hits = (re) => OX.flatMap((q) => texts(q).filter(([, t]) => re.test(t || '')).map(([f, t]) => `${q.id}.${f}: ${t}`));

test('形がそろっている（○×・選択肢2つ・解説あり・idの重複なし）', () => {
  assert.ok(OX.length >= 1598);
  const ids = new Set();
  for (const q of OX) {
    assert.equal(q.type, 'ox', q.id);
    assert.deepEqual(q.choices, ['○（正しい）', '×（誤り）'], q.id);
    assert.ok(q.answer === 0 || q.answer === 1, q.id);
    assert.ok((q.explanation || '').length >= 6, q.id);
    assert.ok(/^.+｜.+$/.test(q.genre || ''), q.id);
    assert.ok(!ids.has(q.id), q.id);
    ids.add(q.id);
  }
});

test('同じ問題文を二度入れていない', () => {
  const seen = new Map();
  for (const q of OX) {
    const k = q.question.replace(/[、。\s]/g, '');
    assert.ok(!seen.has(k), `${seen.get(k)} と ${q.id}`);
    seen.set(k, q.id);
  }
});

test('イオン・分子は Na+ / Ca2+ / CO2 の書き方にそろえる（上付き・下付きの字を使わない）', () => {
  assert.deepEqual(hits(/[⁺⁻²³₂₃]/), []);
});

test('群線維・タイプの番号は Ⅰ Ⅱ Ⅲ Ⅳ にそろえる（索引で2つに分かれないように）', () => {
  assert.deepEqual(hits(/(^|[^A-Za-z])(I|II|III|IV)[ab]?群/), []);
});

test('表記ゆれ：かかわる・最も・ほかの・つくられ にそろえる', () => {
  assert.deepEqual(hits(/関わ|もっとも|他の|作られ/), []);
});

test('句読点の重なり・かっこの対応・数字と mV の間', () => {
  assert.deepEqual(hits(/[。、]{2,}|、。|。、/), []);
  assert.deepEqual(hits(/\dmV/), []);
  const bad = OX.flatMap((q) => texts(q).filter(([, t]) => {
    const s = t || '';
    return (s.match(/[（(]/g) || []).length !== (s.match(/[）)]/g) || []).length
      || (s.match(/「/g) || []).length !== (s.match(/」/g) || []).length;
  }).map(([f]) => `${q.id}.${f}`));
  assert.deepEqual(bad, []);
});

test('漢字を含むタグはすべて読みがある（索引の「読み未登録」に落ちない）', () => {
  const R = { ...SPEECH_READINGS, ...TERM_READINGS, ...INDEX_READINGS };
  const tags = new Set(OX.flatMap((q) => q.tags || []));
  const miss = [...tags].filter((t) => /[一-龥々]/.test(t) && !/^[A-Za-z0-9]/.test(t) && !R[t]);
  assert.deepEqual(miss, []);
});
