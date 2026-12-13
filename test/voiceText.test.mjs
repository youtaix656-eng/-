// ダウンロード用の音声（VOICEVOX）で読む前の文字の直し（scripts/audio/voiceText.mjs）
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareForVoice as p } from '../scripts/audio/voiceText.mjs';

test('日本語のあとの英語だけの言い換えは落とし、英語・略語はかなで読む', () => {
  assert.equal(p('エンドフィール（end-feel）と呼び'), 'エンドフィールと呼び');
  assert.equal(p('SはSubjective data（主観的情報）'), 'Sはサブジェクティブ・データ（主観的情報）');
  assert.equal(p('IgEとIgG'), 'アイジーイーとアイジージー');
  assert.equal(p('Na+-K+-ポンプ'), 'ナトリウムイオン、カリウムイオン、ポンプ');
  assert.equal(p('1 gあたり'), '1グラムあたり');
  assert.equal(p('パーフェクトO（Perfect O）サイン'), 'パーフェクトオーサイン');
});

test('＞の連なりは並び、数字の前の＜＞は未満・超、残りは大なり', () => {
  assert.equal(p('程度は昏睡＞半昏睡＞昏迷＞傾眠の順'), '程度は昏睡、半昏睡、昏迷、傾眠の順');
  assert.equal(p('血清アルブミン<3.0g/dL'), '血清アルブミン、3.0g/dL未満');
  assert.equal(p('男性>女性'), '男性、大なり、女性');
});

test('音声ファイル：計算・単位・椎骨・意識レベル・ギリシャ文字を耳で分かる形に（2026-12-14）', async () => {
  const { toSpeechText } = await import('../src/lib/speechText.js');
  const v = (t) => toSpeechText(p(t), {});
  assert.equal(v('血圧178/90mmHg'), '血圧178の90水銀柱ミリメートル');
  assert.equal(v('1日の喫煙本数×喫煙年数'), '1日の喫煙本数かける喫煙年数');
  assert.equal(v('男女比1:3'), '男女比1対3');
  assert.equal(v('高度蛋白尿（3.5g/日以上）'), '高度蛋白尿（1日3.5グラム以上）');
  assert.equal(v('100〜120回/分'), '1分間に100から120回');
  assert.equal(v('C4-C5間'), 'シー4、シー5間');
  assert.equal(v('S2-S4'), 'エス2からエス4');
  assert.equal(v('JCS I-1'), 'ジェーシーエス 1の1');
  assert.equal(v('約−60mV'), '約マイナス60ミリボルト');
  assert.equal(v('糸球体血圧−血漿膠質浸透圧'), '糸球体血圧ひく血漿膠質浸透圧');
  assert.equal(v('γ-GTP'), 'ガンマジーティーピー');
  assert.equal(v('Ⅰa群線維'), 'いちエー群線維');
  assert.equal(v('Th1細胞'), 'ティーエイチワン細胞');
  assert.equal(v('間欠跛行距離300m'), '間欠跛行距離300メートル');
  assert.equal(v('約1,500人'), '約1500人');
});
