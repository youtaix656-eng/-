// ダウンロード用の音声（VOICEVOX）で読む前の文字の直し（scripts/audio/voiceText.mjs）
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareForVoice as p } from '../scripts/audio/voiceText.mjs';

test('日本語のあとの英語だけの言い換えは落とし、英語・略語はかなで読む', () => {
  assert.equal(p('エンドフィール（end-feel）と呼び'), 'エンドフィールと呼び');
  assert.equal(p('SはSubjective data（主観的情報）'), 'Sはサブジェクティブ・データ（主観的情報）');
  assert.equal(p('IgEとIgG'), 'アイジーイーとアイジージー');
  assert.equal(p('Na+-K+-ポンプ'), 'ナトリウムイオン-カリウムイオン-ポンプ');
  assert.equal(p('1 gあたり'), '1グラムあたり');
  assert.equal(p('パーフェクトO（Perfect O）サイン'), 'パーフェクトオーサイン');
});

test('＞の連なりは並び、数字の前の＜＞は未満・超、残りは大なり', () => {
  assert.equal(p('程度は昏睡＞半昏睡＞昏迷＞傾眠の順'), '程度は昏睡、半昏睡、昏迷、傾眠の順');
  assert.equal(p('血清アルブミン<3.0g/dL'), '血清アルブミン、3.0g/dL未満');
  assert.equal(p('男性>女性'), '男性、大なり、女性');
});
