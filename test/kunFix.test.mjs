import test from 'node:test';
import assert from 'node:assert/strict';
import { fixKunReadings, KUN_FIX_WORDS } from '../scripts/audio/kunFix.mjs';
import { buildReadingDict, toSpeechText } from '../src/lib/speechText.js';
import { SPEECH_READINGS } from '../src/data/speechReadings.js';

test('ダウンロード用の音声：1字ずつ訓読みされる医学の言葉をかなに直す', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(f('骨格筋と平滑筋'), '骨格きんと平滑きん');
  assert.equal(f('屈筋・腹筋・筋肉'), '屈筋・腹筋・筋肉');
  assert.equal(f('筋紡錘'), 'きん紡錘');
  assert.equal(f('足の少陽胆経'), '足のしょうよう胆経');
  assert.equal(f('手の太陰肺経'), '手のたいいんけい肺経'.replace('たいいんけい肺経', '太陰肺経'));
  assert.equal(f('太陰経'), 'たいいんけい');
  assert.equal(f('糸球体'), 'しきゅうたい');
  assert.equal(f('上腕骨外側上顆炎'), 'じょうわんこつがいそくじょうかえん');
  assert.equal(f('尺側手根屈筋'), 'しゃくそくしゅこん屈筋');
  assert.equal(f('第5指'), '第5し');
  assert.equal(f('外方3寸'), 'がいほう3寸');
});

test('長い言葉の頭の経穴名で読みが崩れない', () => {
  const dict = buildReadingDict({ common: SPEECH_READINGS });
  assert.equal(toSpeechText('変形性膝関節の痛み', dict), '変形性しつかんせつの痛み');
  assert.equal(toSpeechText('加水分解酵素', dict), 'かすいぶんかい酵素');
});

test('W5作成時に見つけた「末端穴」の誤読（郄穴・兪穴などと同じ「穴＝けつ」、画面上はこちら、アプリ内音声・ダウンロード音声の両方に効く）', () => {
  const dict = buildReadingDict({ common: SPEECH_READINGS });
  assert.equal(toSpeechText('経脈の末端穴から2番目にある', dict), '経脈のまったんけつから2番目にある');
});

test('第10回：W6作成時に見つけた穴の誤読（主治穴・七穴・合土穴・八会穴）', () => {
  const dict = buildReadingDict({ common: SPEECH_READINGS });
  assert.equal(toSpeechText('督脈の主治穴の部位', dict), '督脈のしゅじけつの部位');
  assert.equal(toSpeechText('ちゅうふう七穴はどれか', dict), 'ちゅうふうななけつはどれか');
  assert.equal(toSpeechText('足の陽明経の合土穴で', dict), '足の陽明経のごうどけつで');
  assert.equal(toSpeechText('八総穴・八会穴・中風七穴・五要穴', dict), 'はちそうけつ・はちえけつ・ちゅうふうななけつ・ごようけつ');
});

test('直しの一覧に同じ言葉が2回無い・読みはひらがな', () => {
  const seen = new Set();
  for (const [k, r] of KUN_FIX_WORDS) {
    assert.ok(!seen.has(k), k); seen.add(k);
    assert.match(r, /^[ぁ-んー]+$/, k);
  }
});

test('第4回：外・内・前・後・骨・脈・邪などの読み直し（長い言葉を崩さない）', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(f('外頸動脈と内頸静脈'), 'がいけいどうみゃくとないけいじょうみゃく');
  assert.equal(f('総末梢血管抵抗'), '総まっしょうけっかん抵抗');
  assert.equal(f('末梢血の検査'), 'まっしょうけつの検査');
  assert.equal(f('肺陰虚と脾気虚'), 'はいいんきょとひききょ');
  assert.equal(f('寒邪による痛み'), 'かんじゃによる痛み');
  assert.equal(f('肩甲棘の中点'), 'けんこうきょくの中点');
  assert.equal(f('前鋸筋と骨間筋'), 'ぜんきょきんとこっかんきん');
  assert.equal(f('破骨細胞と骨芽細胞'), 'はこつさいぼうとこつがさいぼう');
  assert.equal(f('蔵血の一側面'), 'ぞうけつのいちそくめん');
  assert.equal(f('長母指屈筋'), 'ちょうぼしくっきん');
  assert.equal(f('第5中足骨'), '第5ちゅうそくこつ');
});

test('第5回：W1作成時に見つけた腔・端・側などの読み直し', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(f('口腔内の粘膜'), 'こうくうないの粘膜');
  assert.equal(f('副鼻腔炎と腹腔内出血'), 'ふくびくうえんとふくくうないしゅっけつ');
  assert.equal(f('死腔と関節腔'), '死腔と関節腔'); // 辞書にあり、もともと「くう」で問題ない
  assert.equal(f('橈骨遠位端骨折'), 'とうこつえんいたんこっせつ');
  assert.equal(f('先端巨大症'), '先端巨大症'); // 辞書にあり、もともと「たん」で問題ない
  assert.equal(f('肘窩横紋外端の上方'), '肘窩おうもんがいたんのじょうほう');
  assert.equal(f('第11肋骨端下縁'), '第11肋骨たんかえん');
  assert.equal(f('遊脚側（左）の振り出し'), 'ゆうきゃくそく（左）の振り出し');
  assert.equal(f('切断端の処置'), 'せつだんたんの処置');
  assert.equal(f('鼻中隔前下端'), 'びちゅうかくぜんかたん');
});

test('第6回：W2作成時に見つけた孔・刺・屈などの読み直し', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(f('外耳孔近くで'), 'がいじこう近くで');
  assert.equal(f('椎間孔狭小化'), 'ついかんこう狭小化');
  assert.equal(f('卵円孔'), 'らんえんこう'); // 既存の辞書で確認（今回は直していない）
  assert.equal(f('梨状筋上孔と梨状筋下孔'), '梨状きんじょうこうと梨状きんかこう');
  assert.equal(f('肌肉のしびれに対して用いる五刺は合谷刺'), '肌肉のしびれに対して用いるごしはごうこくし');
  assert.equal(f('検査側の大腿'), 'けんさそくの大腿');
  assert.equal(f('頸椎を後側屈して'), '頸椎をこうそっくつして');
  assert.equal(f('頭部後屈側屈と回転'), 'とうぶこうくつそっくつと回転');
});

test('第7回：W3作成時に見つけた肩・頭・様・側などの読み直し', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(f('肩上部のつまった感じ'), 'けんじょうぶのつまった感じ');
  assert.equal(f('右肩への放散痛'), '右肩への放散痛'); // 日常語の「肩」はそのまま（直していない）
  assert.equal(f('梅核気様の症状'), 'ばいかくきようの症状');
  assert.equal(f('腓骨頭前下方'), 'ひこつとう前下方');
  assert.equal(f('頸肩部の動作時痛'), 'けいけんぶの動作時痛');
  assert.equal(f('右頸肩上肢に痛み'), '右けいけんじょうしに痛み');
  assert.equal(f('左側頭部痛。'), 'ひだりそくとうぶつう。');
  assert.equal(f('屈筋側なので'), 'くっきんそくなので');
  assert.equal(f('脱臼側の膝'), 'だっきゅうそくの膝');
  assert.equal(f('下肢後側に坐骨神経'), 'かしこうそくに坐骨神経');
  assert.equal(f('右側の強い痛み'), '右側の強い痛み'); // 日常語の「右側」はそのまま（直していない）
});

test('第8回：W4作成時に見つけた側（断裂側・掌屈側・母指側など）の読み直し', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(f('断裂側では底屈がみられない'), 'だんれつそくでは底屈がみられない');
  assert.equal(f('掌屈側に抵抗を加えたとき'), 'しょうくつそくに抵抗を加えたとき');
  assert.equal(f('1は母指側、2は小指側'), '1はぼしそく、2はしょうしそく');
  assert.equal(f('3番、前腕前側。'), '3番、ぜんわんぜんそく。');
  assert.equal(f('屈側に抵抗'), 'くっそくに抵抗');
  assert.equal(f('虚血側では蒼白になる'), 'きょけつそくでは蒼白になる');
  assert.equal(f('非投球側の下肢と投球側の肩'), 'ひとうきゅうそくの下肢ととうきゅうそくの肩');
});

test('第12回：W8作成時に見つけた読み（非麻痺側・利き手側・パーキンソン病様）', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(
    f('利き手側に重度の片麻痺が続く場合、非麻痺側の手で動作できるようにする「利き手交換」の訓練が適切。'),
    'ききてそくに重度のへんまひが続く場合、ひまひそくの手で動作できるようにする「利き手交換」の訓練が適切。'
  );
  assert.equal(
    f('重度麻痺で利き手の機能回復が難しいとき、非麻痺側で日常動作を獲得する訓練。'),
    '重度麻痺で利き手の機能回復が難しいとき、ひまひそくで日常動作を獲得する訓練。'
  );
  assert.equal(
    f('パーキンソニズムはパーキンソン病様の運動症状の総称'),
    'パーキンソニズムはパーキンソンびょうようの運動症状の総称'
  );
  assert.equal(f('多くは左側の無視'), '多くは左側の無視'); // 日常語の「左側」はそのまま（直していない）
});

test('第13回：W9作成時に見つけた読み（末梢側）', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(
    f('右上肺野の末梢側に2センチメートル大の結節影があり'),
    '右上肺野のまっしょうそくに2センチメートル大の結節影があり'
  );
  assert.equal(f('針刺しの既往があり'), '針刺しの既往があり'); // もともと正しく読めている（直していない）
});

test('第15回：W12作成時に見つけた読み（脊髄側角）', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(
    f('節前ニューロンの細胞体は脊髄側角にある'),
    '節前ニューロンの細胞体はせきずいそくかくにある'
  );
  // 「左側半」（視野の左側半分、の意）は日常語の「左側」と同じ扱いでそのまま（直していない）
  assert.equal(f('視野の左側半からの情報は右脳へ'), '視野の左側半からの情報は右脳へ');
  // 「播種性」は候補抽出の見かけ上のヒット（はしゅせい＝もともと正しく読めている。直していない）
  assert.equal(f('播種性血管内凝固'), '播種性血管内凝固');
});

test('第16回：W14作成時に見つけた読み（損傷側・非切断側・頭相）', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(
    f('ブラウン・セカール症候群では損傷側の運動麻痺と反対側の温痛覚障害'),
    'ブラウン・セカール症候群ではそんしょうそくの運動麻痺と反たいそくの温痛覚障害'
  );
  assert.equal(f('健側（非切断側）の血流障害を評価する'), 'けんそく（ひせつだんそく）の血流障害を評価する');
  // 頭相（とうそう）は既存の咽頭相・食道相・口腔相と同じグループの「〜相」
  assert.equal(
    f('迷走神経を介して胃液分泌が促進される（頭相）'),
    '迷走神経を介して胃液分泌が促進される（とうそう）'
  );
  // 「ボタン穴変形」は「穴＝あな」が正しい（経穴の「穴＝けつ」とは別。直していない）
  assert.equal(f('ボタン穴変形'), 'ボタン穴変形');
});

test('第17回：W15作成時に見つけた読み（酸性側）', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(
    f('血液のpHが7.35より酸性側に傾いた状態をアシドーシスという'),
    '血液のpHが7.35よりさんせいそくに傾いた状態をアシドーシスという'
  );
});

test('第18回：W19作成時に見つけた読み（神経終末側）', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(
    f('ワーラー変性は切断端から神経終末側へ起こり、順行性変性ともいう'),
    'ワーラー変性はせつだんたんからしんけいしゅうまつそくへ起こり、順行性変性ともいう'
  );
  // 「神経終末の側へ」は「の」が入る日常語の言い回しなので、そのまま（直していない）
  assert.equal(f('切れた所から神経終末の側へ変性が進む'), '切れた所から神経終末の側へ変性が進む');
});

test('第19回：W22作成時に見つけた読み（効果器側・足底側）', () => {
  const f = (t) => fixKunReadings(t);
  assert.equal(
    f('副交感神経の節後ニューロンから効果器への伝達は、おもにニコチン受容体を介する。効果器側にあるのはムスカリン受容体である。'),
    '副交感神経の節後ニューロンから効果器への伝達は、おもにニコチン受容体を介する。こうかきそくにあるのはムスカリン受容体である。'
  );
  assert.equal(
    f('足の裏の外側を強くこすると足の指が足底側へ曲がる反射で、皮膚反射である。'),
    '足の裏のがいそくを強くこすると足の指がそくていそくへ曲がる反射で、皮膚反射である。'
  );
});
