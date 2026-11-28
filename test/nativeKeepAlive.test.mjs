import test from 'node:test';
import assert from 'node:assert/strict';

test('音声学習とポモドーロが同じサービスを共用し、片方が終わってもサービスを止めない', async () => {
  const calls = [];
  globalThis.window = { Capacitor: { isNativePlatform: () => true, Plugins: { BackgroundAudio: {
    start: (a) => calls.push(['start', a]), update: (a) => calls.push(['update', a]), stop: () => calls.push(['stop']),
  } } } };
  const nb = await import('../src/lib/nativeBridge.js?ka');
  nb.nativeKeepAliveSet('pomo', { title: 'ポモドーロ', body: '勉強中' });
  assert.deepEqual(calls.at(-1), ['start', { title: 'ポモドーロ', body: '勉強中', playing: false }]);
  nb.nativeAudioStart({ title: '音声', body: '1問目' });
  assert.equal(calls.at(-1)[0], 'start');
  nb.nativeKeepAliveSet('pomo', { title: 'ポモドーロ', body: '休憩中' }); // 音声が鳴っている間は見出しを変えない
  assert.equal(calls.at(-1)[0], 'start');
  nb.nativeAudioStop(); // ポモドーロが残っている → 止めずにポモドーロの見出しへ
  assert.deepEqual(calls.at(-1), ['update', { title: 'ポモドーロ', body: '休憩中', playing: false }]);
  nb.nativeKeepAliveClear('pomo');
  assert.deepEqual(calls.at(-1), ['stop']);
  nb.nativeAudioStart({ title: '音声', body: 'x' });
  nb.nativeAudioStop();
  assert.deepEqual(calls.at(-1), ['stop']);
  delete globalThis.window;
});
