import { useEffect, useMemo, useState } from 'react';
import { SUBJECT_TAG_NAMES } from '../data/examScope.js';
import { effectiveGlossary } from '../data/glossaryTerms.js';
import { KEIZETSU_INDEX } from '../data/keizetsuIndex.js';
import { KEIKETSU_CARDS } from '../data/keiketsuCards.js';
import { SPEECH_READINGS } from '../data/speechReadings.js';
import { INDEX_READINGS } from '../data/indexReadings.js';
import { loadGlossaryExtra, loadGlossaryRemovedIds } from '../lib/storage.js';
import { buildSubjectIndex, subjectIndexSections, filterSubjectIndex } from '../lib/subjectIndex.js';
import { scrollBehavior } from '../lib/motion.js';
import '../styles/subjectIndex.css';

// 科目別 索引・辞書。中身は lib/subjectIndex.js が元データから毎回導く（手書きの一覧を持たない）。
export default function SubjectIndex({ store, subject, onChangeSubject, onStartCustomQuiz, onOpenGlossaryTerm }) {
  const { questions, links } = store;
  const [extra, setExtra] = useState({ list: [], removed: [] });
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([loadGlossaryExtra(), loadGlossaryRemovedIds()]).then(([list, removed]) => {
      if (alive) setExtra({ list: list || [], removed: removed || [] });
    });
    return () => { alive = false; };
  }, []);
  useEffect(() => { setActive(null); setQuery(''); }, [subject]);

  const no = SUBJECT_TAG_NAMES.indexOf(subject) + 1;
  const { entries, readings } = useMemo(
    () => buildSubjectIndex(subject, {
      questions, links,
      glossary: effectiveGlossary(extra.list, extra.removed),
      keizetsu: KEIZETSU_INDEX, cards: KEIKETSU_CARDS, readings: { ...INDEX_READINGS, ...SPEECH_READINGS },
    }),
    [subject, questions, links, extra]
  );
  const byTerm = useMemo(() => new Map(entries.map((e) => [e.term, e])), [entries]);
  const filtered = useMemo(() => filterSubjectIndex(entries, query), [entries, query]);
  const sections = useMemo(() => subjectIndexSections(filtered, readings), [filtered, readings]);
  const unread = sections.find((s) => s.label === '読み未登録')?.items.length || 0;

  const jump = (label) => {
    const el = document.getElementById(`sidx-${label}`);
    if (!el) return;
    const head = document.querySelector('.app-header');
    const top = el.getBoundingClientRect().top + window.scrollY - (head ? head.getBoundingClientRect().height : 0) - 8;
    window.scrollTo({ top, behavior: scrollBehavior() });
  };
  const open = (term) => {
    setActive(term);
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  };

  const cur = active ? byTerm.get(active) : null;
  const curQs = cur ? cur.questionIds.map((id) => questions.find((q) => q.id === id)).filter(Boolean) : [];

  return (
    <div className="view subject-index">
      <h2 className="view-title">{no > 0 ? `${no}. ` : ''}{subject} 索引・辞書</h2>
      <p className="view-desc">
        この科目の問題のキーワード・用語集{subject === '経絡経穴概論' ? '・教科書の索引・経穴カード' : ''}から自動で作っています。
        問題や資料を追加すると、ここにも自動で入ります。並びは あ〜ん → A〜Z です。
      </p>

      <div className="sidx-shelf" role="tablist" aria-label="科目を選ぶ">
        {SUBJECT_TAG_NAMES.map((s, i) => (
          <button key={s} type="button" className={`sidx-book${s === subject ? ' active' : ''}`} onClick={() => onChangeSubject(s)}>
            <span className="sidx-no">{i + 1}</span>{s}
          </button>
        ))}
      </div>

      {cur && (
        <div className="card sidx-detail">
          <div className="sidx-detail-head">
            <div>
              <div className="sidx-term">{cur.term}</div>
              <div className="sidx-reading">{cur.reading || '（読み未登録）'}</div>
            </div>
            <button type="button" className="btn ghost sm" onClick={() => setActive(null)}>閉じる</button>
          </div>
          {cur.glossary && (
            <div className="sidx-block">
              <div className="section-label">意味（用語集）</div>
              <p>{cur.glossary.description || '※説明未登録'}</p>
              {cur.glossary.descriptionStatus === 'needs_review' && <p className="hint">※要確認</p>}
            </div>
          )}
          {cur.card && (
            <div className="sidx-block">
              <div className="section-label">経穴カード</div>
              <p>{cur.card.meridian}{cur.card.ryaku ? `（${cur.card.ryaku}）` : ''}</p>
              {cur.card.location && <p>部位：{cur.card.location}</p>}
            </div>
          )}
          {cur.pages && (
            <div className="sidx-block">
              <div className="section-label">教科書の索引</div>
              <p>p.{cur.pages.join('、')}</p>
            </div>
          )}
          {!cur.glossary && !cur.card && !cur.pages && curQs.length > 0 && (
            <p className="hint">意味はまだ登録されていません。この言葉が出る問題で確かめられます。</p>
          )}
          <div className="btn-row" style={{ flexWrap: 'wrap' }}>
            {curQs.length > 0 && (
              <button type="button" className="btn sm" onClick={() => onStartCustomQuiz(curQs)}>この言葉の問題を解く（{curQs.length}問）</button>
            )}
            {cur.glossary && (
              <button type="button" className="btn ghost sm" onClick={() => onOpenGlossaryTerm(cur.term)}>用語集で開く</button>
            )}
          </div>
        </div>
      )}

      <div className="card audio-search" style={{ marginBottom: 10 }}>
        <div className="field" style={{ marginBottom: 0 }}>
          <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="言葉・読みで探す" aria-label="この科目の索引を検索" />
        </div>
        <p className="hint" style={{ margin: '6px 0 0' }}>
          {filtered.length}語{unread > 0 ? `（うち読み未登録 ${unread}語：読みが登録されると あ〜ん の行へ移ります）` : ''}
        </p>
      </div>

      {sections.length > 1 && (
        <div className="sidx-kanabar" aria-label="行へ移る">
          {sections.map((s) => (
            <button key={s.label} type="button" onClick={() => jump(s.label)}>{s.label === '読み未登録' ? '未登録' : s.label}</button>
          ))}
        </div>
      )}

      {sections.length === 0 ? (
        <div className="empty"><div className="ico">🔍</div><p>見つかりませんでした。</p></div>
      ) : (
        sections.map((sec) => (
          <div key={sec.label} id={`sidx-${sec.label}`} className="sidx-sec">
            <div className="section-label sidx-row">{sec.label}</div>
            <div className="sidx-items">
              {sec.items.map((t) => {
                const e = byTerm.get(t);
                return (
                  <button key={t} type="button" className={`sidx-item${active === t ? ' active' : ''}`} onClick={() => open(t)}>
                    <span className="sidx-item-term">{t}</span>
                    {e?.reading && <span className="sidx-item-yomi">{e.reading}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
