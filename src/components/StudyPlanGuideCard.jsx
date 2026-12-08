// 音声学習の回し方（1日の量・聞き方・週の回し方）を、タップで開いて読めるようにまとめたもの。
// ユーザーと決めた内容（2026-12-08）。数字は目安・経験則で、研究で決まった数ではない（画面にもそう書く）。
// 見た目は耳学ガイド（EarGuideCard.jsx）と同じ部品（.ear-guide-*）を使う。

const AMOUNT = [
  ['新しく覚える問題', '1日20〜30問まで'],
  ['復習を含めた合計', '1日200〜300問くらいまで'],
];

const DAY = [
  ['朝（起きて1〜2時間）', '新しい問題 1回目・10問', '録音学習の型「新しい問題」・自分で答える'],
  ['昼・移動中', '期限が来た復習・50〜100問', '箱の復習・苦手（誤答・△✕）'],
  ['夕方', '新しい問題 2回目（朝と同じ10問）', '同じトラックをもう一度'],
  ['仕事中・家事中', '聞き流しの総復習（記録には数えないつもりで）', 'まず60問・長く聞く'],
  ['寝る前（30分以内）', '新しい問題 3回目＋今日の間違い', '就寝前まとめ復習'],
];

const HOW = [
  ['25分で区切る', '集中は長く続かない。2時間コース（25分＋5分休憩×4）が向いている。休憩中は何も聞かず、目を閉じるか体を動かす'],
  ['速さ', '新しい問題は等速〜1.25倍、2回目以降の復習は1.5〜2倍。速すぎて思い出す時間が無くなるなら、考える間は残す'],
  ['○△✕は正直に', '「たぶん」は△、「勘」は✕。甘く○にすると復習に戻ってこなくなり、本番で落とす'],
  ['わからなかった問題は「なぜ」を一言', '✕のあとに自分の言葉で理由を言う・録音すると記憶が太くなる（自己説明）'],
  ['似たものはまとめて比べる', '少海と小海、陽陵泉と陰陵泉など。比較読みで並べて聞くと違いが際立つ'],
];

const DONT = [
  ['聞き流しを「勉強した」に数える', 'BGM状態ではほとんど残らない'],
  ['1日900問を毎日', '思い出す質が落ち、疲れて続かない'],
  ['耳だけで完結させる', '経穴の位置・図の問題は、図を見てから音声で（二重符号化）。体の場所法で自分の体を触りながら聞く'],
  ['睡眠を削って聞く', '覚えたことを固める時間が無くなり逆効果'],
  ['運転中・危ない作業中に考える間つきで聞く', '思い出すことに注意が向く。聞き流しだけにするか、聞かない'],
];

const CHECK = [
  '新しい10問を、間を空けて3回思い出した',
  '期限が来た復習をゼロにした（箱・苦手）',
  '○△✕を正直に付けた',
  '寝る前に今日の間違いを聞いた',
  '25分ごとに休んだ',
];

export default function StudyPlanGuideCard() {
  return (
    <div className="ear-guide">
      <p className="ear-guide-lead">
        大原則は<strong>「聞く」ではなく「思い出す」</strong>。覚えたことが残るのは、聞いた回数より
        <strong>自分で思い出そうとした回数</strong>（想起練習）。答えが出る前に口の中で答えを言う。
        間違えてもかまわない——間違えたあとに正解を聞くと、むしろ残りやすい。
      </p>

      <details className="ear-guide-sec" open>
        <summary>📏 1日の量（目安）</summary>
        <ul className="ear-guide-list">
          {AMOUNT.map(([k, v]) => (<li key={k}><strong>{k}</strong>：{v}</li>))}
        </ul>
        <p className="hint">
          新しい問題の数で、その後の復習の量が決まる（今日覚えた問題が翌日・3日後・1週間後…に戻ってくる）。
          新しい問題を足しすぎると、数日後に復習を回しきれなくなる。300問を超える日は新しい問題をお休みにして、
          復習だけにする（録音学習の型の「復習だけの日」）。
        </p>
      </details>

      <details className="ear-guide-sec">
        <summary>🗓️ 1日の流れ（例）</summary>
        <ul className="ear-guide-list">
          {DAY.map(([when, what, app]) => (
            <li key={when}><strong>{when}</strong>：{what}<br /><span className="ear-guide-how">→ {app}</span></li>
          ))}
        </ul>
        <p className="hint">
          同じ10問を1日3回、間を空けて聞く（分散学習）——すぐ2回より、少し忘れかけた頃に思い出すほうが残る。
          寝る前は新しいことを詰め込まず、今日の分の見直しにする（眠っている間に固まりやすいとされている）。
        </p>
      </details>

      <details className="ear-guide-sec">
        <summary>🎧 1回の聞き方</summary>
        <ul className="ear-guide-list">
          {HOW.map(([k, v]) => (<li key={k}><strong>{k}</strong>：{v}</li>))}
        </ul>
        <p className="hint">「考える間：答えに合わせる」をオン。余裕がある日は「自分で答える」にする。</p>
      </details>

      <details className="ear-guide-sec">
        <summary>🔀 科目の混ぜ方・週の回し方</summary>
        <ul className="ear-guide-list">
          <li><strong>新しく覚える時は1テーマに絞る</strong>（例：生理学・血液だけ）。混ぜると最初は覚えにくい</li>
          <li><strong>復習は科目を混ぜる</strong>（交互学習）。本番は科目が混ざって出る<br /><span className="ear-guide-how">→ 複数科目ローテーション・混同しやすい科目の組</span></li>
          <li><strong>平日</strong>：上の1日の流れ</li>
          <li><strong>週末</strong>：文字で模試かハーフ模試（耳だけで覚えたものが目で見て解けるかの確認）→ 分析画面と週次ジャーナルで苦手な科目を1つ決める → 来週の新しい問題はその科目から</li>
        </ul>
      </details>

      <details className="ear-guide-sec">
        <summary>🚫 やらないほうがいいこと</summary>
        <ul className="ear-guide-list">
          {DONT.map(([k, v]) => (<li key={k}><strong>{k}</strong><br /><span className="ear-guide-how">→ {v}</span></li>))}
        </ul>
      </details>

      <details className="ear-guide-sec">
        <summary>✅ 1日分のチェック（これだけ守れば十分）</summary>
        <ol className="ear-guide-list">
          {CHECK.map((c) => (<li key={c}>{c}</li>))}
        </ol>
      </details>

      <p className="hint">
        研究でくり返し確かめられているのは、思い出す練習・時間を空けた復習・睡眠中の記憶の固定・交互学習。
        数字（25分・1日3回・1日20〜30問・300問など）は目安・経験則で、研究で決まった数ではありません。
        合わないと感じたら続けやすい量に調整してかまいません。合格を約束するものではないので、
        週末の模試の点数でこの回し方が合っているかを確かめながら進めてください。
      </p>
    </div>
  );
}
