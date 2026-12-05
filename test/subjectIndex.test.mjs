import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSubjectIndex, subjectIndexSections, filterSubjectIndex } from '../src/lib/subjectIndex.js';

const qs = [
  { id: 'a1', subject: '解剖学', tags: ['上腕骨', 'アキレス腱', '※要確認', 'ATP'] },
  { id: 'a2', subject: '解剖学', tags: ['上腕骨'] },
  { id: 'b1', subject: '生理学', tags: ['ホルモン'] },
];

test('その科目の問題のキーワードだけが入る（あとから問題を足すと自動で入る）', () => {
  const { entries } = buildSubjectIndex('解剖学', { questions: qs });
  const terms = entries.map((e) => e.term).sort();
  assert.deepEqual(terms, ['ATP', 'アキレス腱', '上腕骨']);
  assert.equal(entries.find((e) => e.term === '上腕骨').questionIds.length, 2);
  const more = buildSubjectIndex('解剖学', { questions: [...qs, { id: 'a3', subject: '解剖学', tags: ['肩甲骨'] }] });
  assert.ok(more.entries.some((e) => e.term === '肩甲骨'));
});

test('並びは あ〜ん → A〜Z → 読み未登録。漢字の読みは推定しない', () => {
  const { entries, readings } = buildSubjectIndex('解剖学', { questions: qs });
  const labels = subjectIndexSections(entries, readings).map((s) => s.label);
  assert.deepEqual(labels, ['あ', 'A〜Z', '読み未登録']);
  assert.equal(entries.find((e) => e.term === '上腕骨').reading, '');
  const withReading = buildSubjectIndex('解剖学', { questions: qs, readings: { 上腕骨: 'じょうわんこつ' } });
  const labels2 = subjectIndexSections(withReading.entries, withReading.readings).map((s) => s.label);
  assert.deepEqual(labels2, ['あ', 'さ', 'A〜Z']);
});

test('用語集はカテゴリが科目に対応するものと、同じキーワードの言葉が入る', () => {
  const glossary = [
    { id: 'g1', title: '陰陽', reading: 'いんよう', category: 'zangfu' },
    { id: 'g2', title: '上腕骨', reading: 'じょうわんこつ', category: 'anatomy' },
    { id: 'g3', title: '腎臓', reading: 'じんぞう', category: 'anatomy' },
  ];
  const a = buildSubjectIndex('解剖学', { questions: qs, glossary });
  assert.ok(a.entries.find((e) => e.term === '上腕骨').glossary);
  assert.ok(!a.entries.some((e) => e.term === '腎臓' || e.term === '陰陽'));
  const t = buildSubjectIndex('東洋医学概論', { questions: qs, glossary });
  assert.ok(t.entries.some((e) => e.term === '陰陽'));
});

test('検索は言葉と読み（カタカナもひらがなに直して）', () => {
  const { entries } = buildSubjectIndex('解剖学', { questions: qs, readings: { 上腕骨: 'じょうわんこつ' } });
  assert.deepEqual(filterSubjectIndex(entries, 'じょうわん').map((e) => e.term), ['上腕骨']);
  assert.deepEqual(filterSubjectIndex(entries, 'アキレス').map((e) => e.term), ['アキレス腱']);
});
