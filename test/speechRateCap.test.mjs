import test from 'node:test';
import assert from 'node:assert/strict';

test('2倍を超えて失敗した声だけ2倍に抑え、別の声では抑えない', async () => {
  const spoken = [];
  globalThis.document = { hidden: false };
  globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  globalThis.window = {
    dispatchEvent() {},
    speechSynthesis: {
      speaking: false, pending: false, paused: false,
      cancel() {}, resume() {}, getVoices: () => [],
      speak(u) {
        spoken.push(`${u.voice?.voiceURI}:${u.rate}`);
        setTimeout(() => (u.voice?.voiceURI === 'A' && u.rate > 2 ? u.onerror({ error: 'synthesis-failed' }) : u.onend()), 1);
      },
    },
  };
  const m = await import('../src/lib/speech.js');
  const A = { voiceURI: 'A' }; const B = { voiceURI: 'B' };
  await m.speak('あ', { rate: 4, voice: A });
  assert.deepEqual(spoken, ['A:4', 'A:2']);
  assert.equal(m.speechRateCapFor(A), 2);
  assert.equal(m.speechRateCapFor(B), null);
  await m.speak('い', { rate: 4, voice: A });
  assert.equal(spoken.at(-1), 'A:2'); // 同じ声は最初から2倍
  await m.speak('う', { rate: 4, voice: B });
  assert.equal(spoken.at(-1), 'B:4'); // 別の声は4倍のまま
  delete globalThis.window; delete globalThis.document; delete globalThis.SpeechSynthesisUtterance;
});

test('速く読む時は1回に読む量を増やす（区切りの途切れを減らす）', async () => {
  const spoken = [];
  globalThis.document = { hidden: false };
  globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  globalThis.window = { dispatchEvent() {}, speechSynthesis: { speaking: false, pending: false, paused: false, cancel() {}, resume() {}, getVoices: () => [], speak(u) { spoken.push(u.text.length); setTimeout(() => u.onend(), 1); } } };
  const m = await import('../src/lib/speech.js');
  const text = ('あいうえおかきくけこ'.repeat(3) + '。').repeat(10); // 310字
  await m.speak(text, { rate: 1 });
  const at1 = spoken.length; spoken.length = 0;
  await m.speak(text, { rate: 3 });
  assert.ok(at1 >= 3);
  assert.equal(spoken.length, 1);
  delete globalThis.window; delete globalThis.document; delete globalThis.SpeechSynthesisUtterance;
});
