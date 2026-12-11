"""ダウンロード用の音声を VOICEVOX で作る（2026-12-10・ユーザー指定：品質を重視）。

make-text.mjs が作った読み上げ文（同じ読みの言葉の区別を含む）を、VOICEVOX エンジン（HTTP）で読み上げ、
音量をそろえた MP3 にする。GitHub Actions（.github/workflows/audio-voicevox.yml）で動かす前提。
外のサービスへは送らない（同じ runner の中の VOICEVOX エンジンにだけ送る）。

工夫（ユーザー指定の番号）：
  2 VOICEVOX の声で読む（話者は --speaker。声ごとに利用規約があり、「VOICEVOX:声の名前」の表記が要る）
  5 アクセント：読みの辞書で かなに直した言葉を1語として辞書に入れる（途中で区切って読まないように）。
    アクセントは HOMOPHONE_WORDS の確かめた値があればそれ、無ければ VOICEVOX がその言葉1語で推定した値。
  6 音の大きさをそろえる（ffmpeg の loudnorm を2回通す。-16 LUFS・最大 -1.5 dBTP）
  7 48kHz・192kbps（--bitrate）
  9 文ごとに読み、文と文の間に間を置く。読点の間は VOICEVOX の pauseLengthScale で少し長く。

使い方：
  python3 -I scripts/audio/voicevox.py <text.json> <出力フォルダ> --name seiri_ox --per-file 100 --speaker 2
  （VOICEVOX エンジンが http://127.0.0.1:50021 で動いていること）
"""
import argparse, json, os, re, subprocess, sys, time, urllib.parse, urllib.request, wave, io

ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('outdir')
ap.add_argument('--name', default='audio'); ap.add_argument('--per-file', type=int, default=100)
ap.add_argument('--speaker', type=int, default=2); ap.add_argument('--bitrate', default='192k')
ap.add_argument('--host', default='http://127.0.0.1:50021')
ap.add_argument('--repeat', type=int, default=1)  # 2＝1問を最後まで読んだあと「2回目。」と言ってもう一度読む
ap.add_argument('--speed', type=float, default=1.5)  # 話す速さ（ユーザー指定・2026-12-11：1.5倍に固定）
ap.add_argument('--block', type=int, default=0)   # 10・20など＝その問題数をひとかたまりで2回くり返す（1-10▶1-10▶11-20▶11-20）
a = ap.parse_args()

SR = 48000
SENT_GAP, THINK_GAP, NEXT_GAP = 0.45, 3.0, 1.5   # 文と文・問題と正解の間（考える間）・次の問題まで（秒）。速さに合わせて縮めない
REPEAT_THINK, REPEAT_JOIN = 3.0, 0.8   # 2回目の考える間・1回目と2回目のあいだ（ユーザー指定・2026-12-11：問題と解答の間は必ず3秒以上）
BLOCK_THINK2, BLOCK_TURN = 3.0, 4.5     # かたまりで2回くり返す時：2回目の考える間・かたまりの変わり目（合図のあと）
if a.block > 0 and a.per_file % a.block:
    # ファイルの途中でかたまりが切れないように、1ファイルの問題数をかたまりの倍数へそろえる
    a.per_file = max(a.block, a.per_file // a.block * a.block)
    print(f'1つのファイルに入れる問題数を {a.per_file} にしました（{a.block}問ずつのかたまりで割り切れるように）')
os.makedirs(a.outdir, exist_ok=True)
data = json.load(open(a.src, encoding='utf-8'))
items = data['items']

def call(method, path, params=None, body=None, raw=False, tries=4):
    url = a.host + path + ('?' + urllib.parse.urlencode(params) if params else '')
    for k in range(tries):
        try:
            req = urllib.request.Request(url, method=method, data=None if body is None else json.dumps(body).encode(),
                                         headers={'Content-Type': 'application/json'})
            with urllib.request.urlopen(req, timeout=300) as r:
                b = r.read()
                return b if raw else (json.loads(b) if b else None)
        except Exception as e:  # エンジンが一時的に詰まった時だけ待って再試行
            if k == tries - 1: raise
            print(f'  再試行 {path}: {e}', file=sys.stderr); time.sleep(3)

def kata(s):
    return ''.join(chr(ord(c) + 0x60) if 'ぁ' <= c <= 'ゖ' else c for c in s)

# ---- 5 アクセント：1語として辞書に入れる ----
verified = {x['reading']: x['accent'] for x in data.get('accents', [])}
registered, skipped = 0, []
for w in sorted(set(data.get('words', [])) | set(verified)):
    k = kata(w)
    if not re.fullmatch(r'[ァ-ヴー]+', k): continue
    mora = sum(1 for c in k if c not in 'ャュョァィゥェォヮ')
    if mora < 3 and w not in verified: continue   # 短いかなは別の言葉の中にも当たるので入れない
    acc = verified.get(w)
    try:
        if acc is None:
            ph = call('POST', '/accent_phrases', {'text': k, 'speaker': a.speaker}, tries=1)
            if len(ph) != 1: continue  # 1語として読めなかった言葉は無理に入れない
            acc = ph[0]['accent']
        call('POST', '/user_dict_word', {'surface': w, 'pronunciation': k, 'accent_type': acc,
                                         'word_type': 'PROPER_NOUN', 'priority': 7}, tries=1)
        registered += 1
    except Exception as e:  # 入らなかった言葉は辞書なしで読む（止めない）
        skipped.append(f'{w}（{e}）')
print(f'1語として辞書に入れた言葉：{registered}（確かめたアクセント：{len(verified)}・入らなかった：{len(skipped)}）')
for s in skipped[:20]: print('  入らなかった', s)

# ---- 9 文ごとに読む ----
def sentences(text):
    parts = re.findall(r'[^。？！?!]+[。？！?!]*', text)
    out = []
    for p in (s.strip() for s in parts):
        if not p: continue
        if out and len(p) < 4: out[-1] += p      # 「。」の後に残った小さな切れ端は前へ
        else: out.append(p)
    return out

def synth(text):
    q = call('POST', '/audio_query', {'text': text, 'speaker': a.speaker})
    q.update(speedScale=a.speed, outputSamplingRate=SR, outputStereo=False, prePhonemeLength=0.08, postPhonemeLength=0.08,
             pauseLengthScale=1.15)
    wav = call('POST', '/synthesis', {'speaker': a.speaker}, body=q, raw=True)
    with wave.open(io.BytesIO(wav)) as w:
        assert w.getframerate() == SR and w.getnchannels() == 1 and w.getsampwidth() == 2
        return w.readframes(w.getnframes())

sil = lambda s: b'\x00\x00' * int(SR * s)

def chime():
    """かたまりの変わり目の合図（高い音2つ。その場で作る）"""
    import math, struct
    out = bytearray()
    for f in (880, 1320):
        n = int(SR * 0.18)
        for i in range(n):
            env = min(1.0, i / (SR * 0.01)) * (1 - i / n) ** 2
            out += struct.pack('<h', int(9000 * env * math.sin(2 * math.pi * f * i / SR)))
        out += sil(0.06)
    return bytes(out)

def say(text):
    pcm = bytearray()
    for i, s in enumerate(sentences(text)):
        if i: pcm += sil(SENT_GAP)
        pcm += synth(s)
    return bytes(pcm)

# ---- 6・7 音量をそろえて MP3 ----
def encode(raw_path, out_path):
    base = ['ffmpeg', '-hide_banner', '-nostats', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', raw_path]
    target = 'I=-16:TP=-1.5:LRA=11'
    r = subprocess.run(base + ['-af', f'loudnorm={target}:print_format=json', '-f', 'null', '-'],
                       capture_output=True, text=True, check=True)
    # 測った値の JSON だけを取り出す（ffmpeg の版によって後ろに別の行が続くため）
    blocks = re.findall(r'\{[^{}]*"input_i"[^{}]*\}', r.stderr)
    if not blocks: raise RuntimeError('loudnorm の測定結果が読めませんでした:\n' + r.stderr[-800:])
    m = json.loads(blocks[-1])
    meas = (f"measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:"
            f"measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
    subprocess.run(base + ['-af', f'loudnorm={target}:{meas},aresample={SR}', '-ar', str(SR), '-ac', '1',
                           '-c:a', 'libmp3lame', '-b:a', a.bitrate, '-loglevel', 'error', '-y', out_path], check=True)
    return m['input_i']

t0 = time.time()
summary = []
for start in range(0, len(items), a.per_file):
    chunk = items[start:start + a.per_file]
    lo, hi = chunk[0]['n'], chunk[-1]['n']
    stem = os.path.join(a.outdir, f'{a.name}_{lo:03d}-{hi:03d}')
    raw = stem + '.raw'
    index, t = [], 0.0
    with open(raw, 'wb') as f:
        def put(seg):
            nonlocal_t[0] += len(seg) / 2 / SR; f.write(seg)
        nonlocal_t = [0.0]
        if a.block > 0:
            # かたまりで2回くり返す：1-10（1回目）▶ 1-10（2回目）▶ 11-20（1回目）▶ 11-20（2回目）…
            for b0 in range(0, len(chunk), a.block):
                blk = chunk[b0:b0 + a.block]
                bl, bh = blk[0]['n'], blk[-1]['n']
                rows = []
                # 2回目は同じ文なので、1回目に作った音を使い回す（読み上げを2回作らない＝作る時間が約半分）
                memo = {}
                said = lambda text: memo[text] if text in memo else memo.setdefault(text, say(text))
                last_block = b0 + a.block >= len(chunk)
                for k in range(1, max(2, a.repeat) + 1):
                    put(chime()); put(sil(0.4))
                    put(say(f"{bl}問目から{bh}問目、{k}回目。")); put(sil(1.2))
                    for j, it in enumerate(blk):
                        if k == 1: rows.append([it, nonlocal_t[0], None])
                        else: rows[j][2] = nonlocal_t[0]
                        put(said(it['q'])); put(sil(THINK_GAP if k == 1 else BLOCK_THINK2))
                        put(said(it['a'])); put(sil(NEXT_GAP))
                    if not (last_block and k == max(2, a.repeat)): put(sil(BLOCK_TURN))  # ファイルの最後に長い無音を残さない
                    print(f"  {bh}問目まで {k}回目（{(time.time() - t0) / 60:.1f}分経過）", flush=True)
                for it, s1, s2 in rows: index.append((it['n'], s1, it['raw'], it['ans'], s2))
        else:
            for it in chunk:
                index.append((it['n'], nonlocal_t[0], it['raw'], it['ans'], None))
                ans = say(it['a'])
                segs = [say(it['q']), sil(THINK_GAP), ans]
                for k in range(2, a.repeat + 1):
                    segs += [sil(REPEAT_JOIN), say(f"{k}回目。" + it.get('q2', it['q'])), sil(REPEAT_THINK), ans]
                segs.append(sil(NEXT_GAP))
                for seg in segs: put(seg)
                if it['n'] % 10 == 0: print(f"  {it['n']}問目まで（{(time.time() - t0) / 60:.1f}分経過）", flush=True)
    t = nonlocal_t[0]
    before = encode(raw, stem + '.mp3')
    os.remove(raw)
    with open(stem + '_index.txt', 'w', encoding='utf-8') as f:
        hms = lambda s: f'{int(s // 3600)}:{int(s % 3600 // 60):02d}:{int(s % 60):02d}'
        for n, s, q, ans, s2 in index:
            f.write(f'{hms(s)}' + (f'（2回目 {hms(s2)}）' if s2 is not None else '') + f'  {n}問目 [{ans}] {q}\n')
        if data.get('seed') is not None: f.write(f"（ランダムに選んだ問題。元の問題idは上の順に {', '.join(it['id'] for it in chunk)}）\n")
    mb = os.path.getsize(stem + '.mp3') / 1e6
    summary.append(f'{os.path.basename(stem)}.mp3  {lo}〜{hi}問目  {t / 60:.1f}分  {mb:.1f}MB（そろえる前 {before} LUFS）')
    print(summary[-1], flush=True)
open(os.path.join(a.outdir, 'summary.txt'), 'w', encoding='utf-8').write('\n'.join(summary) + '\n')
print(f'全部で {(time.time() - t0) / 60:.1f}分かかりました')
