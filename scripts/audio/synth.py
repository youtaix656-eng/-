"""前もって作るダウンロード用の音声（MP3）を作る（2026-12-10）。

make-text.mjs が作った読み上げ文（同じ読みの区別を含む）を、端末の外で読み上げて1つの音声にする。
読み上げは Open JTalk（pyopenjtalk-plus）。外のサービスへは何も送らない。

使い方:
  python -m venv .venv && .venv/bin/pip install pyopenjtalk-plus numpy   # 初回だけ
  node scripts/audio/make-text.mjs out/text.json --prefix seiri-ox- --from 1 --count 300
  .venv/bin/python -I scripts/audio/synth.py out/text.json out/seiri_001-300.mp3
  （ffmpeg が要る。index.txt＝各問題の始まる時刻と正解、も同じ場所に作る）

アクセント：src/data/homophoneNotes.js の accent（確かめた値だけ）をユーザー辞書に入れて読む。推定はしない。
"""
import json, os, subprocess, sys, tempfile
import numpy as np
import pyopenjtalk

src, out = sys.argv[1], sys.argv[2]
data = json.load(open(src, encoding='utf-8'))
items, accents = data['items'], data.get('accents', [])

def kata(s):
    return ''.join(chr(ord(c) + 0x60) if 'ぁ' <= c <= 'ゖ' else c for c in s)

if accents:
    tmp = tempfile.mkdtemp()
    csv = os.path.join(tmp, 'user.csv')
    with open(csv, 'w', encoding='utf-8') as f:
        for a in accents:
            r = kata(a['reading'])
            # モーラ数（小さいャュョァィゥェォは前と合わせて1つ）
            mora = sum(1 for c in r if c not in 'ャュョァィゥェォ')
            f.write(f"{a['word']},,,1,名詞,固有名詞,一般,*,*,*,{a['word']},{r},{r},{a['accent']}/{mora},*\n")
            # 読み上げ文は読みをかなに直してあるので、かなの形でも当てる
            f.write(f"{a['reading']},,,1,名詞,固有名詞,一般,*,*,*,{a['reading']},{r},{r},{a['accent']}/{mora},*\n")
    dic = os.path.join(tmp, 'user.dic')
    pyopenjtalk.mecab_dict_index(csv, dic)
    pyopenjtalk.update_global_jtalk_with_user_dict(dic)

SR = 48000
GAP_SEC, NEXT_SEC = 3.0, 1.5
sil = lambda s: np.zeros(int(SR * s))
parts, index, t = [], [], 0.0
for it in items:
    index.append((it['n'], t, it['raw'], it['ans']))
    for seg in (pyopenjtalk.tts(it['q'])[0], sil(GAP_SEC), pyopenjtalk.tts(it['a'])[0], sil(NEXT_SEC)):
        parts.append(seg)
        t += len(seg) / SR
x = np.clip(np.concatenate(parts), -32768, 32767).astype(np.int16)
raw = out + '.raw'
x.tofile(raw)
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', raw,
                '-ar', '22050', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '40k', out], check=True)
os.remove(raw)
with open(os.path.splitext(out)[0] + '_index.txt', 'w', encoding='utf-8') as f:
    for n, s, q, a in index:
        f.write(f'{int(s // 3600)}:{int(s % 3600 // 60):02d}:{int(s % 60):02d}  {n}問目 [{a}] {q}\n')
print(f'{len(items)}問・{t / 60:.1f}分 → {out}')
