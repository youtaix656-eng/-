// ホーム画面：左＝速読（青）、真ん中＝想起練習（黄）、右＝速聴（赤）。
// 中身（各練習の画面）はまだ作らない（ユーザー指定）。並びと色は MODES が単一の正。
const MODES = [
  { id: 'reading', label: '速読', color: 'blue' },
  { id: 'recall', label: '想起練習', color: 'yellow' },
  { id: 'listening', label: '速聴', color: 'red' },
];

export default function App() {
  return (
    <main className="home">
      {MODES.map((m) => (
        <section key={m.id} className={`panel panel-${m.color}`} aria-label={m.label}>
          <span className="panel-label">{m.label}</span>
        </section>
      ))}
    </main>
  );
}
