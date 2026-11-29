import test from 'node:test';
import assert from 'node:assert/strict';
import { clampSpeechRate, MIN_SPEECH_RATE, MAX_SPEECH_RATE } from '../src/lib/speech.js';

test('読み上げの速さは0.5〜4倍に収める', () => {
  assert.equal(MIN_SPEECH_RATE, 0.5);
  assert.equal(MAX_SPEECH_RATE, 4);
  assert.equal(clampSpeechRate(4), 4);
  assert.equal(clampSpeechRate(5), 4);
  assert.equal(clampSpeechRate(0.2), 0.5);
  assert.equal(clampSpeechRate(2.35), 2.35);
  assert.equal(clampSpeechRate(1.1 + 0.1 + 0.1), 1.3);
  assert.equal(clampSpeechRate('abc'), 1);
  assert.equal(clampSpeechRate(undefined), 1);
});
