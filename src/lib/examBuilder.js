// 模擬試験「午前」「午後」の科目別配分（examBlueprint.js）から、
// 実際に出題する問題列を組み立てる純粋関数群。

import { subjectMatches } from '../data/examScope.js';
import { buildCaseLinkMap, chainOf, isCaseContinuation } from './casePairs.js';

// 同じ過去問から作った問題（原問と一問一答の派生 A/B/C/D）は id の末尾の英字だけが違う。
// 同じ模試に並ぶと、片方の選択肢・解説がもう片方の答えになってしまう。
export const baseIdOf = (id) => String(id || '').replace(/^(.*\d)[a-z]+$/, '$1');

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// #17：得意/苦手/選択式モードでも、直近の模試で使った問題（avoidIds）を後回しにする。
// 足りなければ使用済みも混ぜて埋める（安定ソート相当。呼び出し前にshuffleしておくこと）。
export function preferUnused(pool, avoidIds = new Set()) {
  const fresh = pool.filter((q) => !avoidIds.has(q.id));
  const usedRecently = pool.filter((q) => avoidIds.has(q.id));
  return [...fresh, ...usedRecently];
}

// 得意・苦手・選択式（演習）の出題列。対象の問題から最大 count 問を選ぶ。
//   ・症例の続き（「（上記◯◯の続き）」）は、つながる問題ごと出す（前の症例が対象外でも足す。
//     続きだけが出ると、どの症例の話か分からない）
//   ・同じ過去問から作った問題（原問と派生）は、足りる限り同じ回に並べない（片方が答えになる）
//   ・直近の模試で使った問題は後回し（preferUnused と同じ考え方）
export function buildPracticeExam(pool, count, opts = {}) {
  const { avoidIds = new Set(), questions = pool } = opts;
  const caseLink = opts.caseLink || buildCaseLinkMap(questions);
  const byId = new Map(questions.map((q) => [q.id, q]));
  pool.forEach((q) => { if (!byId.has(q.id)) byId.set(q.id, q); });
  const seen = new Set();
  const units = [];
  for (const q of shuffle(pool)) {
    if (seen.has(q.id)) continue;
    const ids = chainOf(q.id, caseLink.linkOf, caseLink.pairOf);
    const members = ids.map((id) => byId.get(id)).filter(Boolean);
    if (!members.length) members.push(q);
    members.forEach((m) => seen.add(m.id));
    units.push(members);
  }
  const ordered = units
    .map((u, i) => ({ u, i, s: u.some((q) => avoidIds.has(q.id)) ? 1 : 0 }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.u);
  const picked = [];
  const used = new Set();
  const usedBase = new Set();
  for (const allowSameBase of [false, true]) {
    for (const u of ordered) {
      if (picked.length >= count) break;
      if (u.some((q) => used.has(q.id))) continue;
      if (u.length > count - picked.length && picked.length > 0) continue;
      if (!allowSameBase && u.some((q) => usedBase.has(baseIdOf(q.id)))) continue;
      u.forEach((q) => { picked.push(q); used.add(q.id); usedBase.add(baseIdOf(q.id)); });
    }
  }
  return picked;
}

export function poolForSubject(questions, subjectName, excludeTags) {
  const pool = questions.filter((q) => subjectMatches(q.subject, { name: subjectName }));
  if (!excludeTags || !excludeTags.length) return pool;
  return pool.filter((q) => !(q.tags || []).some((t) => excludeTags.includes(t)));
}

// 総合問題（連問）を caseId ごとにまとめる
export function groupIntegratedCases(questions, examSession) {
  const list = questions.filter((q) => q.subject === '総合問題' && (q.examSession || '') === examSession);
  const byCase = new Map();
  for (const q of list) {
    const key = q.caseId || q.id;
    if (!byCase.has(key)) byCase.set(key, []);
    byCase.get(key).push(q);
  }
  for (const arr of byCase.values()) {
    arr.sort((a, b) => (a.caseOrder || 0) - (b.caseOrder || 0));
  }
  return [...byCase.values()];
}

// 1つのスロット（科目）から count 問を選ぶ。used に選んだ id を積む。
//   avoidIds：直近の模試で使った問題（#11・#16。あれば後回しにして使い回しを減らす）。
//   srs：あれば「通常学習で解いたことがある問題」を未出題の中でも優先する（#19。
//   まったくの初見をいきなり模試で出すより、定着確認に使う方が測定として意味がある）。
function pickFromSlot(questions, slot, used, avoidIds = new Set(), srs = null, usedBase = new Set(), caseLink = null) {
  if (slot.integrated) {
    const cases = shuffle(groupIntegratedCases(questions, slot.integratedSession));
    // 未出題のケースを優先し、足りなければ直近で使ったケースも混ぜる（#16）。
    const freshCases = cases.filter((g) => !g.some((q) => avoidIds.has(q.id)));
    const usedCases = cases.filter((g) => g.some((q) => avoidIds.has(q.id)));
    const orderedCases = [...freshCases, ...usedCases];
    const picked = [];
    for (const group of orderedCases) {
      if (picked.length >= slot.count) break;
      if (group.some((q) => used.has(q.id))) continue;
      picked.push(...group);
    }
    const truncated = picked.slice(0, slot.count);
    truncated.forEach((q) => { used.add(q.id); usedBase.add(baseIdOf(q.id)); });
    let shortfall = slot.count - truncated.length;
    const fallbackPicked = [];
    if (shortfall > 0 && slot.fallbackSubjects && slot.fallbackSubjects.length) {
      const fallbackPool = shuffle(
        slot.fallbackSubjects.flatMap((s) => poolForSubject(questions, s, null))
      )
        // 代わりの問題も、続きだけの問題を出さない・○×は後回し・直近に使った問題は後回し
        .filter((q) => !used.has(q.id) && !isCaseContinuation(q) && !(caseLink && caseLink.pairOf.has(q.id)))
        .sort((a, b) => (avoidIds.has(a.id) ? 2 : 0) + (a.type === 'ox' ? 1 : 0) - ((avoidIds.has(b.id) ? 2 : 0) + (b.type === 'ox' ? 1 : 0)));
      for (const allowSameBase of [false, true]) {
        for (const q of fallbackPool) {
          if (fallbackPicked.length >= shortfall) break;
          if (used.has(q.id)) continue;
          if (!allowSameBase && usedBase.has(baseIdOf(q.id))) continue;
          fallbackPicked.push(q);
          used.add(q.id);
          usedBase.add(baseIdOf(q.id));
        }
      }
    }
    return {
      picked: [...truncated, ...fallbackPicked],
      requested: slot.count,
      got: truncated.length + fallbackPicked.length,
      fromIntegrated: truncated.length,
      fromFallback: fallbackPicked.length,
    };
  }
  const pool = poolForSubject(questions, slot.subject, slot.excludeTags).filter((q) => !used.has(q.id));
  // 症例の連問（「（上記◯◯の続き）」）は、つながる問題ごと1つのまとまりとして選ぶ
  // （続きだけが出ると、どの症例の話か分からない）。
  const inPool = new Map(pool.map((q) => [q.id, q]));
  const seen = new Set();
  const units = [];
  for (const q of pool) {
    if (seen.has(q.id)) continue;
    const ids = caseLink ? chainOf(q.id, caseLink.linkOf, caseLink.pairOf) : [q.id];
    const members = ids.map((id) => inPool.get(id)).filter(Boolean);
    if (!members.length) members.push(q);
    members.forEach((m) => seen.add(m.id));
    units.push(members);
  }
  // 並べ方（シャッフルしたあと安定ソート＝同じ条件の中ではランダムのまま）：
  //   ①直近の模試で使っていない ②続きの問題が前の症例なしで出ない
  //   ③○×を含まない（本番は四択だけ）④通常学習で解いたことがある（#19）
  const score = (u) =>
    (u.some((q) => avoidIds.has(q.id)) ? 8 : 0)
    + (isCaseContinuation(u[0]) ? 4 : 0)
    + (u.some((q) => q.type === 'ox') ? 2 : 0)
    + (srs && !u.some((q) => srs[q.id]) ? 1 : 0);
  const ordered = shuffle(units).sort((a, b) => score(a) - score(b));
  const picked = [];
  const takeUnits = (allowSameBase) => {
    for (const u of ordered) {
      if (picked.length >= slot.count) break;
      if (u.some((q) => used.has(q.id))) continue;
      if (u.length > slot.count - picked.length) continue;
      if (!allowSameBase && u.some((q) => usedBase.has(baseIdOf(q.id)))) continue;
      u.forEach((q) => { picked.push(q); used.add(q.id); usedBase.add(baseIdOf(q.id)); });
    }
  };
  takeUnits(false);
  if (picked.length < slot.count) takeUnits(true); // 足りない時だけ同じ過去問由来も使う
  return { picked, requested: slot.count, got: picked.length, fromIntegrated: 0, fromFallback: 0 };
}

// ブループリント（午前 or 午後）から出題列を組み立てる。
// 通常科目のブロックはシャッフルして先頭に、総合問題（連問）は最後にケース単位でまとめて出す。
//   opts.avoidIds：直近の模試で使った問題id（Set）。opts.srs：通常学習のSRS状態（#19用、任意）。
export function buildBlueprintExam(blueprint, questions, opts = {}) {
  const { avoidIds = new Set(), srs = null } = opts;
  const caseLink = opts.caseLink || buildCaseLinkMap(questions);
  const used = new Set();
  const usedBase = new Set();
  const regularBlocks = [];
  const integratedBlocks = [];
  const shortfalls = [];

  for (const slot of blueprint.slots) {
    const result = pickFromSlot(questions, slot, used, avoidIds, srs, usedBase, caseLink);
    if (result.got < result.requested) {
      shortfalls.push({
        subject: slot.subject,
        note: slot.note || slot.subject,
        requested: result.requested,
        got: result.got,
      });
    }
    if (slot.integrated) integratedBlocks.push(...result.picked);
    else regularBlocks.push(...result.picked);
  }

  // 連問はまとまりのまま並べ替える（1問ずつシャッフルすると続きが離れる）
  const unitOrder = [];
  const placed = new Set();
  for (const q of regularBlocks) {
    if (placed.has(q.id)) continue;
    const ids = chainOf(q.id, caseLink.linkOf, caseLink.pairOf);
    const u = regularBlocks.filter((x) => ids.includes(x.id));
    const members = u.length ? u : [q];
    members.forEach((m) => placed.add(m.id));
    unitOrder.push(members);
  }
  const order = [...shuffle(unitOrder).flat(), ...integratedBlocks];
  return { order, shortfalls };
}

// セットアップ画面用：実際に抽選せず、各スロットの必要数に対する収録数を確認する。
//   roundsPossible（#12）：この収録数だと理論上何回ぶんユニークな模試が組めるか（floor(available/requested)）。
export function blueprintAvailability(blueprint, questions) {
  return blueprint.slots.map((slot) => {
    if (slot.integrated) {
      const cases = groupIntegratedCases(questions, slot.integratedSession);
      const available = cases.reduce((sum, g) => sum + g.length, 0);
      const fallbackAvailable = (slot.fallbackSubjects || []).reduce(
        (sum, s) => sum + poolForSubject(questions, s, null).length,
        0
      );
      return {
        subject: slot.subject,
        note: slot.note || slot.subject,
        requested: slot.count,
        available,
        fallbackAvailable,
        sufficient: available >= slot.count,
        roundsPossible: slot.count > 0 ? Math.floor((available + fallbackAvailable) / slot.count) : 0,
      };
    }
    const available = poolForSubject(questions, slot.subject, slot.excludeTags).length;
    return {
      subject: slot.subject,
      note: slot.note || slot.subject,
      requested: slot.count,
      available,
      fallbackAvailable: 0,
      sufficient: available >= slot.count,
      roundsPossible: slot.count > 0 ? Math.floor(available / slot.count) : 0,
    };
  });
}
