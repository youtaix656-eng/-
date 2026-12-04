import test from 'node:test';
import assert from 'node:assert/strict';
import { answerGapKind, answerGapSec } from '../src/lib/answerGap.js';

test('答えの種類で考える間を決める', () => {
  assert.equal(answerGapKind({ type: 'ox', choices: ['○', '×'], answer: 0 }), 'ox');
  assert.equal(answerGapSec({ type: 'ox', choices: ['○', '×'], answer: 0 }), 2);
  assert.equal(answerGapKind({ choices: ['a', '神門', 'c', 'd'], answer: 1 }), 'word');
  assert.equal(answerGapKind({ choices: ['肺・心・肝', 'b'], answer: 0 }), 'list');
  assert.equal(answerGapKind({ choices: ['肺、心、肝', 'b'], answer: 0 }), 'list');
  assert.equal(answerGapKind({ choices: ['肘関節を屈曲させ、前腕を回外させる働きがある。', 'b'], answer: 0 }), 'sentence');
  assert.equal(answerGapSec({ choices: ['肺、心、肝', 'b'], answer: 0 }), 10);
  assert.equal(answerGapKind({ question: 'x' }), null);
  assert.equal(answerGapKind(null), null);
});
