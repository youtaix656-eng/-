import { useEffect, useState } from 'react';

// 読み上げを整える部品（speechText.js）と、よく誤読される言葉の一覧（speechReadings.js）は、
// 音声の画面を開いた時にだけ読み込む（AudioMode.jsx は起動時に読む画面なので、
// 静的に読むと起動時の束が増える。keiketsuCardsLoader.js と同じ考え方）。
// 読み込みが済むまでは null を返し、画面側は本人の手動補正だけで読む（今までどおり）。
let promise = null;
export function loadSpeechText() {
  if (!promise) {
    promise = Promise.all([
      import('./speechText.js'), import('../data/speechReadings.js'),
      // 耳で分かる説明（2026-12-01）：意味・場所・作用を添える部品と、その元データ
      import('./speechGloss.js'), import('../data/speechGlossData.js'),
      import('../data/toyoGlossaryTerms.js'), import('../data/glossaryTerms.js'),
    ])
      .then(([st, sr, gl, gd, toyo, gt]) => ({
        ...st, SPEECH_READINGS: sr.SPEECH_READINGS, HOMOPHONE_KANJI_HINTS: sr.HOMOPHONE_KANJI_HINTS, TOYO_HOMOPHONE_NOTES: sr.TOYO_HOMOPHONE_NOTES || {},
        gloss: gl, glossData: gd, toyoRows: toyo.TOYO_GLOSSARY_ROWS || [], glossaryTerms: gt.GLOSSARY_TERMS || [],
      }));
  }
  return promise;
}

export function useSpeechText(trigger = true) {
  const [mod, setMod] = useState(null);
  useEffect(() => {
    if (mod || !trigger) return;
    let cancelled = false;
    loadSpeechText().then((m) => { if (!cancelled) setMod(m); }).catch(() => {});
    return () => { cancelled = true; };
  }, [trigger, mod]);
  return mod;
}
