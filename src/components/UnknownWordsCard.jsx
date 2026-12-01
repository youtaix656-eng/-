import { useRef, useState } from 'react';
import { addUnknownWord, removeUnknownWord, updateUnknownWord, unknownWordText } from '../lib/unknownWords.js';

// 音声学習の「この言葉が分からない」（2026-12-01）。押した時にだけ読み込む部品（起動時の束を増やさない）。
// mode='pick'：いま聞いている問題の言葉から選んで残す。mode='list'：残した言葉の一覧（長押しでコピー・一部だけコピー）。

// コピー：navigator.clipboard が使えない端末（アプリ版の一部など）では、選んだ文字をコピーする昔の方法に落とす
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* 下の方法へ */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}

export function UnknownWordPicker({ candidates, words, onChange, lookup, onToast }) {
  const saved = new Set((words || []).map((w) => w.term));
  const [typed, setTyped] = useState('');
  const save = (term) => {
    const t = String(term || '').trim();
    if (!t) return;
    const meaning = lookup ? lookup(t) : '';
    onChange(addUnknownWord(words, t, meaning));
    onToast?.(meaning ? `❓「${t}」を残しました。次からは意味を添えて読みます` : `❓「${t}」を残しました（意味は一覧で書き込めます）`);
  };
  return (
    <div className="card" style={{ marginTop: 8 }}>
      <div className="hint" style={{ marginBottom: 6 }}>分からなかった言葉をタップすると残します。次からは、その言葉が出てきた時に意味を添えて読みます。</div>
      <div className="chip-row" style={{ flexWrap: 'wrap' }}>
        {(candidates || []).map((w) => (
          <button key={w} type="button" className={`chip ${saved.has(w) ? 'active' : ''}`} onClick={() => save(w)}>
            {saved.has(w) ? '✓ ' : ''}{w}
          </button>
        ))}
      </div>
      <div className="kw-add" style={{ marginTop: 6 }}>
        <input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="一覧に無い言葉を入力" aria-label="分からない言葉を入力"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { save(typed); setTyped(''); } }} />
        <button type="button" className="btn sm primary" onClick={() => { save(typed); setTyped(''); }}>残す</button>
      </div>
    </div>
  );
}

const LONG_PRESS_MS = 550;

export default function UnknownWordsList({ words, onChange, lookup, onToast }) {
  const [partial, setPartial] = useState(null); // 一部だけコピーする文
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState('');
  const timer = useRef(null);
  const taRef = useRef(null);
  const list = words || [];

  const startPress = (w) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const text = unknownWordText(w);
      const ok = await copyText(text);
      onToast?.(ok ? `📋「${w.term}」をコピーしました。一部だけ欲しい時は、下の枠でなぞって選んでください` : '一部をなぞって選んでからコピーしてください');
      setPartial(text);
      setTimeout(() => { const ta = taRef.current; if (ta) { ta.focus(); ta.select(); } }, 50);
    }, LONG_PRESS_MS);
  };
  const endPress = () => clearTimeout(timer.current);

  const copySelected = async () => {
    const ta = taRef.current;
    if (!ta) return;
    const part = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    if (!part) { onToast?.('コピーしたい所をなぞって選んでください'); return; }
    const ok = await copyText(part);
    onToast?.(ok ? `📋「${part.length > 20 ? `${part.slice(0, 20)}…` : part}」をコピーしました` : 'コピーできませんでした。選んだ所を長押しして端末のコピーを使ってください');
  };

  if (!list.length) return <div className="hint">まだありません。再生中に「❓ 分からない言葉」から残せます。</div>;
  return (
    <div>
      <div className="hint" style={{ marginBottom: 6 }}>
        言葉を長押しすると「言葉：意味」をコピーします。一部だけ欲しい時は、出てきた枠の中をなぞって選び「選んだ所だけコピー」を押してください。
      </div>
      <div className="btn-row" style={{ marginBottom: 6 }}>
        <button type="button" className="btn ghost sm" onClick={async () => {
          const ok = await copyText(list.map(unknownWordText).join('\n'));
          onToast?.(ok ? `📋 ${list.length}語をまとめてコピーしました` : 'コピーできませんでした');
        }}>📋 まとめてコピー</button>
      </div>
      {partial != null && (
        <div className="card" style={{ marginBottom: 8 }}>
          <textarea ref={taRef} value={partial} readOnly rows={3} aria-label="一部だけコピーする文" style={{ width: '100%', userSelect: 'text', WebkitUserSelect: 'text' }} />
          <div className="btn-row" style={{ marginTop: 6 }}>
            <button type="button" className="btn sm primary" onClick={copySelected}>選んだ所だけコピー</button>
            <button type="button" className="btn ghost sm" onClick={() => setPartial(null)}>閉じる</button>
          </div>
        </div>
      )}
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {list.map((w) => (
          <li key={w.term} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
            <div
              role="button"
              tabIndex={0}
              aria-label={`${w.term}。長押しでコピー`}
              onPointerDown={() => startPress(w)}
              onPointerUp={endPress}
              onPointerLeave={endPress}
              onPointerCancel={endPress}
              onContextMenu={(e) => e.preventDefault()}
              onKeyDown={(e) => { if (e.key === 'Enter') { setPartial(unknownWordText(w)); } }}
              style={{ userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none', cursor: 'pointer' }}
            >
              <strong>{w.term}</strong>
              <span className="hint" style={{ marginLeft: 6 }}>{w.meaning || '（意味はまだありません）'}</span>
            </div>
            {editing === w.term ? (
              <div className="kw-add" style={{ marginTop: 4 }}>
                <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={`${w.term}の意味`} placeholder="意味を自分の言葉で" />
                <button type="button" className="btn sm primary" onClick={() => { onChange(updateUnknownWord(list, w.term, { meaning: draft.trim() })); setEditing(null); }}>保存</button>
                <button type="button" className="btn ghost sm" onClick={() => setEditing(null)}>やめる</button>
              </div>
            ) : (
              <div className="btn-row" style={{ marginTop: 4 }}>
                <button type="button" className="btn ghost sm" onClick={() => { setEditing(w.term); setDraft(w.meaning || (lookup ? lookup(w.term) : '')); }}>✏️ 意味を書く</button>
                <button type="button" className="btn ghost sm" onClick={() => { setPartial(unknownWordText(w)); }}>✂️ 一部をコピー</button>
                <button type="button" className="btn ghost sm" onClick={() => { if (window.confirm(`「${w.term}」を一覧から消しますか？`)) onChange(removeUnknownWord(list, w.term)); }}>削除</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
