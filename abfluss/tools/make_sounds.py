#!/usr/bin/env python3
"""Baut die Ball-Geräusche des Abfluss-Generators aus echten Aufnahmen (alle CC0, gemeinfrei).

  1. lädt die Aufnahmen von Freesound (Vorschau-Dateien, CC0),
  2. schneidet einzelne Aufpralle und Roll-Stücke heraus,
  3. gleicht den Klang vorsichtig an ein echtes Waschbecken an (Spektrum aus dem Beispielvideo),
  4. schreibt alles als  abfluss/src/sounds.js  (16-Bit-PCM, 32 kHz, Base64).

Aufruf (Python mit numpy, scipy, soundfile, z. B. die .venv von lemo-opuscar):
    python abfluss/tools/make_sounds.py
"""
import base64, json, os, pathlib, subprocess, sys, tempfile, urllib.request
import numpy as np
from scipy.signal import sosfilt, butter, resample_poly

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE.parent / 'src' / 'sounds.js'
CACHE = pathlib.Path(os.environ.get('ABFLUSS_CACHE', tempfile.gettempdir())) / 'abfluss-sounds'
SR = 32000

# Freesound, alle unter CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/)
SOURCES = {
    'drop_a': ('https://cdn.freesound.org/previews/414/414461_1738686-hq.mp3', 'giddster – Dropping ping pong ball on table 2', 'https://freesound.org/s/414461/'),
    'drop_b': ('https://cdn.freesound.org/previews/445/445164_8418796-hq.mp3', 'BrendanSound12 – Ping Pong Ball.wav', 'https://freesound.org/s/445164/'),
    'tick':   ('https://cdn.freesound.org/previews/418/418555_8333239-hq.mp3', '14FPanskaBubik_Lukas – Ping pong impact the table.WAV', 'https://freesound.org/s/418555/'),
    'roll':   ('https://cdn.freesound.org/previews/87/87374_71257-hq.mp3', 'qubodup – tabletennisballBathroom.flac', 'https://freesound.org/s/87374/'),
}

# Spektrum eines Ball-Aufpralls im Waschbecken (gemessen am Beispielvideo, dB relativ)
BANDS = [100, 160, 250, 400, 630, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500]
REF_HIT = [-2.7, -1.0, 0, -1.3, -1.6, -4.1, -1.5, -4.1, -5.6, -9.9, -7.8, -10.6, -16.3, -17.3, -4.6, -3.2, -5.0]
REF_ROLL = [-9.3, -3.4, 0, -4.1, -6.9, -6.8, -4.4, -6.3, -8.5, -13.6, -11.2, -14.2, -19.5, -21.8, -9.4, -8.1, -11.5]


def load(name):
    url = SOURCES[name][0]
    CACHE.mkdir(parents=True, exist_ok=True)
    mp3 = CACHE / (name + '.mp3')
    if not mp3.exists():
        print('↓', url)
        req = urllib.request.Request(url, headers={'User-Agent': 'abfluss-generator-build'})
        mp3.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    wav = CACHE / (name + '.wav')
    if not wav.exists():
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(mp3), '-ac', '1', '-ar', str(SR), '-f', 'f32le', str(wav)], check=True)
    x = np.fromfile(wav, dtype=np.float32).astype(np.float64)
    return sosfilt(butter(2, 45, 'high', fs=SR, output='sos'), x)


def band_db(seg):
    N = 8192
    F = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), N)) ** 2
    f = np.fft.rfftfreq(N, 1 / SR)
    return np.array([10 * np.log10(F[(f >= b / 2 ** (1 / 6)) & (f < b * 2 ** (1 / 6))].mean() + 1e-20) for b in BANDS])


def peaking(f0, gain_db, q):
    A = 10 ** (gain_db / 40); w = 2 * np.pi * f0 / SR; al = np.sin(w) / (2 * q)
    b = [1 + al * A, -2 * np.cos(w), 1 - al * A]; a = [1 + al / A, -2 * np.cos(w), 1 - al / A]
    return np.array([b[0] / a[0], b[1] / a[0], b[2] / a[0], 1, a[1] / a[0], a[2] / a[0]])


def eq_towards(segs, ref, amount, measure, lim=8):
    """Peaking-Filter je Band (minimalphasig, kein Vorecho), iterativ an das Ziel angenähert."""
    ref = np.array(ref)
    gains = np.zeros(len(BANDS))
    for _ in range(4):
        sos = np.array([peaking(b, g, 1.6) for b, g in zip(BANDS, gains) if abs(g) > 0.05] or [peaking(1000, 0, 1)])
        m = np.mean([10 ** (band_db(measure(sosfilt(sos, s))) / 10) for s in segs], 0)
        cur = 10 * np.log10(m); cur -= cur.max()
        gains += np.clip((ref - cur) * amount, -3, 3)
        gains = np.clip(gains, -lim, lim)
    print('   EQ dB:', ' '.join(f'{g:+.0f}' for g in gains))
    return np.array([peaking(b, g, 1.6) for b, g in zip(BANDS, gains) if abs(g) > 0.05])


def find_hits(x, rel=0.035, min_gap=0.012):
    e = np.convolve(np.abs(x), np.ones(16) / 16, 'same')
    hop = 8; ed = e[::hop]
    thr_g = ed.max() * rel
    on = []
    for i in range(40, len(ed) - 40):
        if ed[i] < thr_g or ed[i] != ed[i - 30:i + 30].max():
            continue
        loc = np.median(ed[max(0, i - 600):i + 600])
        if ed[i] < 8 * loc:
            continue
        j = i * hop
        k = j                                 # Beginn: rückwärts bis 8 % des Gipfels
        while k > j - int(0.004 * SR) and e[k] > e[j] * 0.08:
            k -= 1
        if on and k - on[-1] < min_gap * SR:
            continue
        on.append(k)
    return on


def cut_grains(x, onsets, max_len, min_len, pre=0.0006):
    grains = []
    for n, k in enumerate(onsets):
        a = max(0, k - int(pre * SR))
        b = min(len(x), k + int(max_len * SR))
        if n + 1 < len(onsets):
            b = min(b, onsets[n + 1] - int(0.002 * SR))
        if (b - a) < min_len * SR:
            continue
        g = x[a:b].copy()
        fo = min(len(g) // 3, int(0.018 * SR))
        g[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
        fi = int(pre * SR)
        g[:fi] *= np.linspace(0, 1, fi)
        grains.append(g)
    return grains


def hit_measure(s):
    j = int(np.argmax(np.abs(s[:int(0.01 * SR)])))
    return s[max(0, j - 40):j + int(0.005 * SR)]


def main():
    hits, ticks = [], []
    for name in ('drop_a', 'drop_b'):
        x = load(name)
        on = find_hits(x)
        g = cut_grains(x, on, 0.09, 0.045)
        peaks = [np.abs(s).max() for s in g]
        top = max(peaks)
        keep = np.linspace(0, len(g) - 1, min(len(g), 16)).round().astype(int)
        print(f'{name}: {len(on)} Aufpralle, {len(g)} brauchbar, {len(keep)} genommen')
        for i in keep:
            hits.append((g[i], peaks[i] / top, name))
    x = load('tick')
    on = find_hits(x, rel=0.02)
    g = cut_grains(x, on, 0.045, 0.025)
    g = [g[i] for i in np.linspace(0, len(g) - 1, min(len(g), 18)).round().astype(int)]
    print(f'tick: {len(g)} kurze Klicks')
    top = max(np.abs(s).max() for s in g)
    for s in g:
        ticks.append((s, np.abs(s).max() / top, 'tick'))

    # an das Waschbecken angleichen (zur Hälfte: der natürliche Klang bleibt erhalten)
    print('Aufpralle →', end='')
    sos_hit = eq_towards([s for s, _, _ in hits], REF_HIT, 0.55, hit_measure)
    hits = [(sosfilt(sos_hit, s), lv, n) for s, lv, n in hits]
    print('Klicks →', end='')
    sos_tick = eq_towards([s for s, _, _ in ticks], REF_HIT, 0.35, hit_measure)
    ticks = [(sosfilt(sos_tick, s), lv, n) for s, lv, n in ticks]

    # Rollen: ruhige Abschnitte der Badewannen-Aufnahme (wenig einzelne Spitzen)
    x = load('roll')
    B = int(0.25 * SR); parts = []
    for i in range(len(x) // B):
        s = x[i * B:(i + 1) * B]
        r = np.sqrt((s ** 2).mean()) + 1e-12; crest = np.abs(s).max() / r; db = 20 * np.log10(r)
        if -44 < db < -29 and crest < 8.5:
            parts.append((crest, s / r))
    parts = [p for c, p in sorted(parts, key=lambda t: t[0])[:18]]   # die gleichmäßigsten Stücke
    print(f'Rollen: {len(parts)} Abschnitte à 0,25 s')
    roll = np.zeros(0); xf = int(0.02 * SR)
    for p in parts:
        if len(roll) == 0:
            roll = p.copy(); continue
        w = np.linspace(0, 1, xf)
        roll[-xf:] = roll[-xf:] * (1 - w) + p[:xf] * w
        roll = np.concatenate([roll, p[xf:]])
    print('Rollen →', end='')
    sos_roll = eq_towards([roll[i:i + 4096] for i in range(0, len(roll) - 4096, 4096)], REF_ROLL, 0.35, lambda s: s, lim=5)
    roll = sosfilt(sos_roll, roll)
    roll /= np.sqrt((roll ** 2).mean()) * 4          # RMS = 0.25
    roll = np.clip(roll, -1, 1)

    # normieren und packen
    pcm, meta = [], {'hits': [], 'ticks': []}
    off = 0
    def put(arr):
        nonlocal off
        q = np.clip(np.round(arr * 32767), -32768, 32767).astype('<i2')
        pcm.append(q); o = off; off += len(q); return o
    for key, items in (('hits', hits), ('ticks', ticks)):
        for s, lv, n in items:
            s = s / (np.abs(s).max() + 1e-9) * 0.98
            o = put(s)
            meta[key].append([o, len(s), round(float(lv), 3)])
    o = put(roll); meta['roll'] = [o, len(roll)]
    blob = base64.b64encode(np.concatenate(pcm).tobytes()).decode('ascii')
    credits = [{'what': SOURCES[k][1], 'url': SOURCES[k][2], 'license': 'CC0 1.0'} for k in SOURCES]
    js = ('// Automatisch erzeugt von abfluss/tools/make_sounds.py – nicht von Hand ändern.\n'
          '// Echte Aufnahmen von Tischtennisbällen (Freesound, alle CC0 1.0 / gemeinfrei):\n'
          + ''.join(f'//   {c["what"]} – {c["url"]}\n' for c in credits) +
          f'const SAMPLES = {{ rate: {SR}, hits: {json.dumps(meta["hits"])}, ticks: {json.dumps(meta["ticks"])}, roll: {json.dumps(meta["roll"])},\n'
          f'  pcm: "{blob}" }};\n')
    OUT.write_text(js, encoding='utf-8')
    print(f'→ {OUT} ({len(js) / 1024:.0f} KB): {len(meta["hits"])} Aufpralle, {len(meta["ticks"])} Klicks, Rollen {len(roll) / SR:.1f} s')


if __name__ == '__main__':
    main()
