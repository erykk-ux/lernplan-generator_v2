#!/usr/bin/env python3
"""Baut die Geräusche des Eisblock-Generators aus echten Aufnahmen (alle CC0 1.0, gemeinfrei).

  1. lädt die Aufnahmen von Freesound (Vorschau-Dateien, CC0),
  2. schneidet einzelne Knackser, Tropfen, Aufschläge und Platscher heraus,
  3. säubert sie vorsichtig (Brummen unten weg, weiche Ein-/Ausblendung, gleiche Lautheit je Gruppe),
  4. schreibt jeden Schnipsel als kleine MP3 (Base64) in  eisblock/src/sounds.js.
     Der Browser entpackt sie beim Start (decodeAudioData) – so bleibt die HTML-Datei klein.

Aufruf (Python mit numpy + scipy, z. B. das .venv von lemo-opuscar; braucht ffmpeg):
    python eisblock/tools/make_sounds.py
Optional: SHEET=/pfad/bild.png schreibt zusätzlich ein Spektrogramm aller Schnipsel (zum Prüfen).
"""
import base64, os, pathlib, subprocess, tempfile, urllib.request
import numpy as np
from scipy.signal import butter, sosfilt

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE.parent / 'src' / 'sounds.js'
CACHE = pathlib.Path(os.environ.get('EIS_CACHE', tempfile.gettempdir())) / 'eisblock-sounds'
SR = 32000

# Freesound, alle unter CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/)
SOURCES = {
    'pour':    ('https://cdn.freesound.org/previews/206/206156_2568776-hq.mp3', 'ahill86 – IceCrackonPour44.wav (Eis knistert, wenn Flüssigkeit darüber läuft)', 'https://freesound.org/s/206156/'),
    'press':   ('https://cdn.freesound.org/previews/838/838106_6775466-hq.mp3', 'Wigglesworth – Ice crackles under pressure', 'https://freesound.org/s/838106/'),
    'block':   ('https://cdn.freesound.org/previews/262/262635_3175560-hq.mp3', 'j_p_higgins – Ice Crack 1 (Kontaktmikrofon in einem schmelzenden Eisblock)', 'https://freesound.org/s/262635/'),
    'cracks':  ('https://cdn.freesound.org/previews/342/342546_3562222-hq.mp3', 'timbreknight – Ice cracking', 'https://freesound.org/s/342546/'),
    'tray':    ('https://cdn.freesound.org/previews/764/764657_16538157-hq.mp3', 'getwecked – ice cracking', 'https://freesound.org/s/764657/'),
    'hits':    ('https://cdn.freesound.org/previews/177/177222_2337290-hq.mp3', 'ecfike – Ice Hit 1.wav', 'https://freesound.org/s/177222/'),
    'drop':    ('https://cdn.freesound.org/previews/683/683102_6253486-hq.mp3', 'florianreichelt – water drop', 'https://freesound.org/s/683102/'),
    'plate':   ('https://cdn.freesound.org/previews/139/139748_491394-hq.mp3', 'hybu – water dripping 1', 'https://freesound.org/s/139748/'),
    'drip1':   ('https://cdn.freesound.org/previews/51/51754_616218-hq.mp3', 'erkanozan – Water Drip 01.wav', 'https://freesound.org/s/51754/'),
    'shallow': ('https://cdn.freesound.org/previews/770/770033_13973196-hq.mp3', 'Vrymaa – Water - Shallow, splash', 'https://freesound.org/s/770033/'),
    'shatter': ('https://cdn.freesound.org/previews/422/422633_8455865-hq.mp3', 'Aurelon – Break something (ice/glass/...)', 'https://freesound.org/s/422633/'),
}


def load(name):
    url = SOURCES[name][0]
    CACHE.mkdir(parents=True, exist_ok=True)
    mp3 = CACHE / (name + '.mp3')
    if not mp3.exists():
        print('↓', url)
        req = urllib.request.Request(url, headers={'User-Agent': 'eisblock-generator-build'})
        mp3.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(mp3), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         check=True, capture_output=True).stdout
    x = np.frombuffer(raw, np.float32).astype(np.float64)
    return sosfilt(butter(2, 70, 'high', fs=SR, output='sos'), x)


def env(x, win=64):
    return np.convolve(np.abs(x), np.ones(win) / win, 'same')


def onsets(x, rel=0.08, gap=0.06, local=6.0):
    """Einsätze: lokale Gipfel der Hüllkurve, deutlich über dem Umfeld."""
    e = env(x, 48)
    hop = 16
    ed = e[::hop]
    thr = ed.max() * rel
    out = []
    w = int(0.012 * SR / hop)
    for i in range(w, len(ed) - w):
        if ed[i] < thr or ed[i] != ed[i - w:i + w].max():
            continue
        loc = np.median(ed[max(0, i - 400):i + 400]) + 1e-9
        if ed[i] < local * loc:
            continue
        j = i * hop
        k = j
        while k > j - int(0.006 * SR) and e[k] > e[j] * 0.1:
            k -= 1
        if out and k - out[-1] < gap * SR:
            continue
        out.append(k)
    return out


def grain(x, a, length, pre=0.002, fade_in=0.0015, fade_out=None):
    a0 = max(0, int(a - pre * SR))
    b = min(len(x), a0 + int(length * SR))
    g = x[a0:b].copy()
    fi = max(1, int(fade_in * SR))
    g[:fi] *= np.linspace(0, 1, fi)
    fo = int((fade_out if fade_out is not None else min(0.06, length * 0.4)) * SR)
    fo = min(fo, len(g) // 2)
    if fo > 1:
        g[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    return g


def trim_tail(g, floor_db=-46):
    """Leises Ende abschneiden (spart Platz), danach kurz ausblenden."""
    e = env(g, 256)
    lim = e.max() * 10 ** (floor_db / 20)
    idx = np.nonzero(e > lim)[0]
    end = min(len(g), idx[-1] + int(0.02 * SR)) if len(idx) else len(g)
    g = g[:end].copy()
    fo = min(len(g) // 3, int(0.03 * SR))
    if fo > 1:
        g[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    return g


def expand(g, below_db=-32, ratio=2.5):
    """Leises Rauschen zwischen den Ereignissen herunterregeln (sanfter Expander)."""
    e = env(g, 160)
    # schnelle Attacke, langsames Loslassen
    sm = np.empty_like(e)
    a_att, a_rel = 1 - np.exp(-1 / (0.001 * SR)), 1 - np.exp(-1 / (0.035 * SR))
    v = 0.0
    for i, x in enumerate(e):
        v += (x - v) * (a_att if x > v else a_rel)
        sm[i] = v
    thr = sm.max() * 10 ** (below_db / 20)
    gain = np.where(sm < thr, (np.maximum(sm, 1e-9) / thr) ** (ratio - 1), 1.0)
    return g * gain


def loudness(g):
    """Lautheit eines kurzen Schnipsels: Mittel der lautesten 50 ms (RMS)."""
    w = int(0.05 * SR)
    if len(g) <= w:
        return np.sqrt(np.mean(g ** 2)) + 1e-9
    c = np.convolve(g ** 2, np.ones(w) / w, 'valid')
    return np.sqrt(c.max()) + 1e-9


def norm_group(gs, target):
    out = []
    for g in gs:
        g = g * (target / loudness(g))
        pk = np.abs(g).max()
        if pk > 0.97:
            g *= 0.97 / pk
        out.append(g)
    return out


def pick(x, ons, n, length, rng_seed=1, min_level=0.15):
    lv = [loudness(x[k:k + int(0.08 * SR)]) for k in ons]
    top = max(lv)
    good = [k for k, l in zip(ons, lv) if l >= top * min_level]
    if len(good) > n:
        idx = np.linspace(0, len(good) - 1, n).round().astype(int)
        good = [good[i] for i in idx]
    return [trim_tail(grain(x, k, length)) for k in good]


def main():
    groups = {}

    # --- Knistern beim Einfrieren: dichter Teppich aus feinen Knacksern -----------------
    x = load('pour')
    seg = x[int(0.25 * SR):int(4.65 * SR)].copy()
    seg = sosfilt(butter(2, 160, 'high', fs=SR, output='sos'), seg)
    fi, fo = int(0.25 * SR), int(0.6 * SR)
    seg[:fi] *= np.linspace(0, 1, fi) ** 2
    seg[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    seg *= 0.5 / (np.sqrt(np.mean(seg ** 2)) * 4 + 1e-9)
    seg *= min(1, 0.92 / np.abs(seg).max())
    groups['crackle'] = [seg]

    x = load('press')
    g = x.copy()
    g = sosfilt(butter(2, 220, 'high', fs=SR, output='sos'), g)
    fi, fo = int(0.15 * SR), int(0.4 * SR)
    g[:fi] *= np.linspace(0, 1, fi)
    g[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    g *= min(1, 0.85 / np.abs(g).max())
    groups['frost'] = [g]

    # --- einzelne Risse im Eis --------------------------------------------------------
    cracks = []
    x = load('block')
    cracks += pick(x, onsets(x, rel=0.05, gap=0.12), 3, 0.32)
    x = load('cracks')
    cracks += [expand(g, -36) for g in pick(x, onsets(x, rel=0.12, gap=0.15), 5, 0.34, min_level=0.3)]
    x = load('tray')
    ons = onsets(x, rel=0.2, gap=0.3)
    if ons:
        cracks += [trim_tail(grain(x, ons[0], 0.75, pre=0.25, fade_in=0.08))]
    groups['crack'] = norm_group(cracks, 0.22)

    # --- Aufschläge (Eisblock setzt auf, Gegenstand klickt gegen Eis) -------------------
    x = load('hits')
    kn = [expand(g, -36) for g in pick(x, onsets(x, rel=0.06, gap=0.12), 8, 0.3, min_level=0.08)]
    kn = [g for g in kn if np.argmax(np.abs(g)) < 0.03 * SR][:4]          # nur saubere Einzel-Aufschläge
    groups['knock'] = norm_group(kn, 0.25)

    # --- Tropfen in die Pfütze ----------------------------------------------------------
    drips = []
    x = load('drop')
    ons = onsets(x, rel=0.1, gap=0.3)
    drips += [trim_tail(grain(x, ons[0], 0.62, fade_out=0.15), -50)]
    x = load('plate')
    drips += [trim_tail(expand(g), -40) for g in pick(x, onsets(x, rel=0.12, gap=0.15), 8, 0.2, min_level=0.45)]
    x = load('drip1')
    drips += [trim_tail(expand(grain(x, 0, 0.3, pre=0)), -40)]
    drips = [d for d in drips if len(d) > 0.08 * SR]
    groups['drip'] = norm_group(drips, 0.2)

    # --- kleiner Platscher (Eis fällt in sich zusammen, Gegenstand landet in der Pfütze) -----
    x = load('shallow')
    sp = [trim_tail(expand(g, -38), -44) for g in pick(x, onsets(x, rel=0.25, gap=0.4), 4, 0.6, min_level=0.4)]
    groups['splash'] = norm_group(sp[:3], 0.22)

    # --- Zerspringen (Session vorzeitig beenden) ---------------------------------------
    x = load('shatter')
    ons = onsets(x, rel=0.2, gap=0.3)
    groups['shatter'] = norm_group([trim_tail(grain(x, ons[0] if ons else 0, 1.1, pre=0.004, fade_out=0.25), -50)], 0.3)

    # --- schreiben: jeder Schnipsel als kleine MP3 ------------------------------------------
    index, total, nbytes = {}, 0, 0
    tmp = CACHE / 'enc'
    tmp.mkdir(exist_ok=True)
    for name, gs in groups.items():
        lst = []
        for i, g in enumerate(gs):
            # 60 ms Stille davor: MP3-Kodierer verschieben den Anfang ein wenig, so geht nichts verloren
            a = np.concatenate([np.zeros(int(0.06 * SR)), g, np.zeros(int(0.03 * SR))])
            raw = np.clip(np.round(a * 32767), -32768, 32767).astype('<i2').tobytes()
            mp3 = subprocess.run(['ffmpeg', '-v', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-',
                                  '-c:a', 'libmp3lame', '-b:a', '112k', '-f', 'mp3', '-'],
                                 input=raw, check=True, capture_output=True).stdout
            lst.append(base64.b64encode(mp3).decode('ascii'))
            nbytes += len(mp3)
            total += len(g)
        index[name] = lst
        print(f'{name:8s} {len(gs):2d} Schnipsel, {sum(len(g) for g in gs) / SR:5.2f} s')
    credits = '\n'.join(f'//   {v[1]} – {v[2]}' for v in SOURCES.values())
    body = ',\n'.join(f'  {k}: [' + ', '.join(f'"{b}"' for b in v) + ']' for k, v in index.items())
    OUT.write_text(
        '// Automatisch erzeugt von eisblock/tools/make_sounds.py – nicht von Hand ändern.\n'
        '// Echte Aufnahmen (Freesound, alle CC0 1.0 / gemeinfrei), je Schnipsel eine MP3 (Base64):\n'
        f'{credits}\n'
        f'const SAMPLES = {{\n{body}\n}};\n',
        encoding='utf-8')
    print(f'→ {OUT} ({OUT.stat().st_size / 1024:.0f} KB, {total / SR:.1f} s Ton, {nbytes / 1024:.0f} KB MP3)')

    sheet = os.environ.get('SHEET')
    if sheet:
        from PIL import Image, ImageDraw
        rows = []
        for name, gs in groups.items():
            for i, g in enumerate(gs):
                n, hop = 512, 128
                fr = max(1, (len(g) - n) // hop)
                S = np.array([np.abs(np.fft.rfft(g[k * hop:k * hop + n] * np.hanning(n))) for k in range(fr)]).T
                S = 20 * np.log10(S + 1e-6)
                S = np.clip((S + 70) / 70, 0, 1)
                im = Image.fromarray((S[::-1] * 255).astype(np.uint8)).resize((max(40, int(len(g) / SR * 600)), 70))
                lab = Image.new('L', (im.width + 120, 70))
                lab.paste(im, (120, 0))
                ImageDraw.Draw(lab).text((4, 28), f'{name} {i} {loudness(g):.2f}', fill=255)
                rows.append(lab)
        W = max(r.width for r in rows)
        S = Image.new('L', (W, 72 * len(rows)))
        for i, r in enumerate(rows):
            S.paste(r, (0, i * 72))
        S.save(sheet)
        print('→', sheet)


if __name__ == '__main__':
    main()
