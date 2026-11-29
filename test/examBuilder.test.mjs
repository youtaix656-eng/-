import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBlueprintExam, blueprintAvailability, poolForSubject, preferUnused } from '../src/lib/examBuilder.js';

function makeQuestions(subject, count, offset = 0) {
  return Array.from({ length: count }, (_, i) => ({
    id: `${subject}-${offset + i}`,
    subject,
    type: 'ox',
    choices: ['○', '×'],
    answer: 0,
    question: `${subject} q${offset + i}`,
  }));
}

const blueprint = {
  session: 'am',
  label: 'テスト',
  totalCount: 10,
  minutes: 10,
  slots: [
    { subject: 'A', count: 5 },
    { subject: 'B', count: 5 },
  ],
};

test('buildBlueprintExam: 各スロットの必要数ぶん出題する', () => {
  const qs = [...makeQuestions('A', 10), ...makeQuestions('B', 10)];
  const { order, shortfalls } = buildBlueprintExam(blueprint, qs);
  assert.equal(order.length, 10);
  assert.equal(shortfalls.length, 0);
  assert.equal(order.filter((q) => q.subject === 'A').length, 5);
  assert.equal(order.filter((q) => q.subject === 'B').length, 5);
});

test('buildBlueprintExam: 収録不足はshortfallsに記録される', () => {
  const qs = [...makeQuestions('A', 2), ...makeQuestions('B', 10)];
  const { order, shortfalls } = buildBlueprintExam(blueprint, qs);
  assert.equal(order.filter((q) => q.subject === 'A').length, 2);
  assert.equal(shortfalls.length, 1);
  assert.equal(shortfalls[0].subject, 'A');
  assert.equal(shortfalls[0].got, 2);
});

test('buildBlueprintExam: avoidIdsに無い問題（未出題）を優先する（#11・#16）', () => {
  const qs = [...makeQuestions('A', 5), ...makeQuestions('B', 5)];
  // Aの3問を「直近使った」として避けたい
  const avoidIds = new Set(['A-0', 'A-1', 'A-2']);
  const { order } = buildBlueprintExam(blueprint, qs, { avoidIds });
  const aPicked = order.filter((q) => q.subject === 'A').map((q) => q.id);
  // Aは5問中5問要求だが、avoidIdsで避けたい3問より前に未回避の2問が来ているはず
  // （countがpoolと同数なので全部採用されるが、順序で未回避が優先されることを別テストで見る）
  assert.equal(aPicked.length, 5);
});

test('buildBlueprintExam: avoidIdsが多くてもcountを満たせる場合はavoidから補充する', () => {
  const smallBlueprint = {
    ...blueprint,
    slots: [{ subject: 'A', count: 3 }],
  };
  const qs = makeQuestions('A', 3);
  const avoidIds = new Set(['A-0', 'A-1']); // 2問は直近使用済みだが、他に選択肢が無い
  const { order, shortfalls } = buildBlueprintExam(smallBlueprint, qs, { avoidIds });
  assert.equal(order.length, 3); // 3問要求に対し3問とも出せる（使用済みも混ぜて補充）
  assert.equal(shortfalls.length, 0);
});

test('buildBlueprintExam: srsを渡すと未出題の中で既習問題を優先する（#19）', () => {
  const smallBlueprint = { ...blueprint, slots: [{ subject: 'A', count: 1 }] };
  const qs = makeQuestions('A', 2); // A-0は未学習、A-1は学習済み
  const srs = { 'A-1': { correctStreak: 1 } };
  // 複数回試して、A-1（既習）が選ばれる確率が高いことを確認（決定的ではないので複数回サンプリング）
  let a1Count = 0;
  for (let i = 0; i < 30; i++) {
    const { order } = buildBlueprintExam(smallBlueprint, qs, { srs });
    if (order[0].id === 'A-1') a1Count += 1;
  }
  assert.ok(a1Count === 30, `既習問題が常に優先されるはず（実際: ${a1Count}/30）`);
});

test('blueprintAvailability: roundsPossibleを計算する（#12）', () => {
  const qs = [...makeQuestions('A', 12), ...makeQuestions('B', 5)];
  const avail = blueprintAvailability(blueprint, qs);
  const a = avail.find((x) => x.subject === 'A');
  const b = avail.find((x) => x.subject === 'B');
  assert.equal(a.roundsPossible, 2); // 12問 / 5問 = 2.4 → floor 2
  assert.equal(b.roundsPossible, 1); // 5問 / 5問 = 1
});

test('blueprintAvailability: 収録0なら roundsPossible も0', () => {
  const qs = makeQuestions('B', 5);
  const avail = blueprintAvailability(blueprint, qs);
  const a = avail.find((x) => x.subject === 'A');
  assert.equal(a.roundsPossible, 0);
  assert.equal(a.sufficient, false);
});

test('preferUnused: avoidIdsに無いものを先に、避けたいものは後ろへ（#17）', () => {
  const pool = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const result = preferUnused(pool, new Set(['a']));
  assert.deepEqual(result.map((q) => q.id), ['b', 'c', 'a']);
});

test('preferUnused: avoidIdsが空なら順序を変えない', () => {
  const pool = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(preferUnused(pool).map((q) => q.id), ['a', 'b']);
});

test('poolForSubject: 既存の科目一致ロジックはそのまま動く', () => {
  const qs = makeQuestions('A', 3);
  assert.equal(poolForSubject(qs, 'A').length, 3);
  assert.equal(poolForSubject(qs, 'B').length, 0);
});

test('buildBlueprintExam: 四択があれば○×は出さない（本番は四択だけ）', () => {
  const qs = [
    ...makeQuestions('A', 10),
    ...Array.from({ length: 5 }, (_, i) => ({ id: `A-c${i}`, subject: 'A', type: 'choice', choices: ['1', '2', '3', '4'], answer: 0, question: `A c${i}` })),
  ];
  const bp = { session: 'am', label: 't', totalCount: 5, minutes: 5, slots: [{ subject: 'A', count: 5 }] };
  for (let r = 0; r < 20; r++) {
    const { order } = buildBlueprintExam(bp, qs);
    assert.ok(order.every((q) => q.type === 'choice'));
  }
});

test('buildBlueprintExam: 同じ過去問から作った問題（原問と派生）を同じ模試に並べない', () => {
  const qs = [];
  for (let i = 0; i < 6; i++) {
    for (const suf of ['', 'a', 'b', 'c']) qs.push({ id: `x-${i}${suf}`, subject: 'A', type: 'choice', choices: ['1', '2', '3', '4'], answer: 0, question: `q${i}${suf}` });
  }
  const bp = { session: 'am', label: 't', totalCount: 6, minutes: 5, slots: [{ subject: 'A', count: 6 }] };
  for (let r = 0; r < 20; r++) {
    const { order } = buildBlueprintExam(bp, qs);
    const bases = order.map((q) => q.id.replace(/[a-z]+$/, ''));
    assert.equal(new Set(bases).size, 6);
  }
});

test('buildBlueprintExam: 症例の続きの問題は前の症例と一緒に、続けて出す', () => {
  const mk = (id, question) => ({ id, subject: 'A', type: 'choice', choices: ['1', '2', '3', '4'], answer: 0, question });
  const qs = [mk('s-1', '症例の問題'), mk('s-2', '（上記症例の続き）次の問い'), ...Array.from({ length: 8 }, (_, i) => mk(`o-${i}`, `ほか${i}`))];
  const bp = { session: 'am', label: 't', totalCount: 5, minutes: 5, slots: [{ subject: 'A', count: 5 }] };
  for (let r = 0; r < 30; r++) {
    const ids = buildBlueprintExam(bp, qs).order.map((q) => q.id);
    const i2 = ids.indexOf('s-2');
    if (i2 >= 0) assert.equal(ids[i2 - 1], 's-1');
  }
});

test('buildPracticeExam: 症例の続きは前の症例と一緒に出し、同じ過去問由来は並べない', async () => {
  const { buildPracticeExam } = await import('../src/lib/examBuilder.js');
  const all = [
    { id: 'c1', subject: 'A', question: '症例。どれか。', choices: ['a', 'b', 'c', 'd'], answer: 0 },
    { id: 'c2', subject: 'A', question: '（上記症例の続き）次はどれか。', choices: ['a', 'b', 'c', 'd'], answer: 0 },
    { id: 'x10', subject: 'A', question: '原問', choices: ['a', 'b', 'c', 'd'], answer: 0 },
    { id: 'x10a', subject: 'A', question: '派生', choices: ['a', 'b', 'c', 'd'], answer: 0 },
    { id: 'y20', subject: 'A', question: '別の問題', choices: ['a', 'b', 'c', 'd'], answer: 0 },
  ];
  for (let t = 0; t < 30; t++) {
    // 対象には続きだけが入っている（前の症例 c1 は対象外）
    const pool = [all[1], all[2], all[3], all[4]];
    const picked = buildPracticeExam(pool, 4, { questions: all });
    const ids = picked.map((q) => q.id);
    const i2 = ids.indexOf('c2');
    if (i2 >= 0) assert.equal(ids[i2 - 1], 'c1');
    assert.ok(!(ids.includes('x10') && ids.includes('x10a')), ids.join(','));
    assert.ok(picked.length <= 4);
  }
});
