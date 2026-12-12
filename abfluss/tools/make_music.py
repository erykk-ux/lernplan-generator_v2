#!/usr/bin/env python3
"""Baut die Hintergrundmusik des Abfluss-Generators: ein ruhiger Lo-fi-„Study Beat“.

Idee: Die Musik soll nach Lernen klingen (Lo-fi-Hip-Hop, wie in den bekannten
„beats to study to“-Streams), leise und warm bleiben und den Klang der Bälle nicht
überdecken. 80 BPM, 16 Takte (48 s) als nahtlose Schleife:

  Takt 1–4   Intro:  Klavier-Akkorde, Kontrabass, leise Hi-Hats
  Takt 5–8   Beat:   dazu Kick und Snare
  Takt 9–16  Melodie: Vibraphon spielt eine kleine Melodie über den Beat

Harmonie (je 4 Takte): Dm9 – G13 – Cmaj9 – A7(b9,b13)

Alle Klänge sind echte Aufnahmen, frei nutzbar ohne Namensnennung:
  * Klavier (Steinway), Kontrabass (gezupft), Vibraphon:
    University of Iowa Electronic Music Studios, Musical Instrument Samples –
    „may be downloaded and used for any projects, without restrictions“
    https://theremin.music.uiowa.edu/MIS.html
  * Schlagzeug: „lo-fi kick/snare/hi hat“ von reathance, Freesound, CC0 1.0
    https://freesound.org/people/reathance/

Schreibt  abfluss/src/music.js  (MP3, Base64) mit Schleifenpunkten.

Aufruf (Python mit numpy + scipy, dazu ffmpeg), z. B. mit der .venv von lemo-opuscar:
    python abfluss/tools/make_music.py
"""
import base64, os, pathlib, subprocess, tempfile, urllib.request
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve, resample

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE.parent / 'src' / 'music.js'
CACHE = pathlib.Path(os.environ.get('ABFLUSS_CACHE', tempfile.gettempdir())) / 'abfluss-music'
SR = 44100
BPM = 80
BEAT = 60 / BPM
BAR = 4 * BEAT
BARS = 16
LOOP = BARS * BAR            # 48 s
PAD = 1.0                    # Vor- und Nachlauf in der Datei (für nahtlose Schleife)

IOWA = 'https://theremin.music.uiowa.edu/sound files/'
FS = 'https://cdn.freesound.org/previews/503/'
DRUMS = {   # Freesound, CC0 1.0 – reathance „lo-fi …“
    'kick': FS + '503776_9637845-hq.mp3',     # lo-fi kick 2.wav   https://freesound.org/s/503776/
    'snare': FS + '503789_9637845-hq.mp3',    # lo-fi snare 2.wav  https://freesound.org/s/503789/
    'hat': FS + '503778_9637845-hq.mp3',      # lo-fi hi hat.wav   https://freesound.org/s/503778/
}
NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']


def midi(n):
    """'Db4' -> 61"""
    name, octv = n[:-1], int(n[-1])
    return 12 * (octv + 1) + NAMES.index(name)


# ---------------------------------------------------------------- Laden ----
def fetch(url, name):
    CACHE.mkdir(parents=True, exist_ok=True)
    p = CACHE / name
    if not p.exists():
        print('↓', url)
        req = urllib.request.Request(url.replace(' ', '%20'), headers={'User-Agent': 'abfluss-generator-build'})
        p.write_bytes(urllib.request.urlopen(req, timeout=180).read())
    return p


def decode(path, ch=1):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', str(ch), '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    return x.reshape(-1, ch).T if ch > 1 else x


def trim(x, db=-42, pre=0.003, lead=-20, back=0.05):
    """Stille vor dem Anschlag abschneiden: Einsatz = erster Punkt 20 dB unter dem Maximum,
    von dort höchstens 50 ms zurück, solange noch etwas zu hören ist"""
    e = envelope(x if x.ndim == 1 else np.sqrt(np.mean(x ** 2, axis=0)), 110)
    mx = e.max()
    i = int(np.argmax(e > mx * 10 ** (lead / 20)))
    j, lim = i, max(0, i - int(back * SR))
    while j > lim and e[j] > mx * 10 ** (db / 20):
        j -= 1
    return x[..., max(0, j - int(pre * SR)):]


def envelope(x, w=441):
    return np.sqrt(np.convolve(x * x, np.ones(w) / w, 'same'))


def pitch(seg):
    seg = seg[int(0.05 * SR): int(0.45 * SR)]
    seg = seg - seg.mean()
    n = len(seg)
    f = np.fft.rfft(seg * np.hanning(n), 8 * n)
    ac = np.fft.irfft(np.abs(f) ** 2)[:n]
    lo, hi = int(SR / 400), int(SR / 35)
    return SR / (lo + np.argmax(ac[lo:hi]))


def split_scale(x, notes):
    """Datei mit einer chromatischen Tonleiter (je Ton ein Zupfer) in Einzeltöne zerlegen"""
    e = envelope(x)
    edb = 20 * np.log10(e / e.max() + 1e-9)
    above = edb > -30
    ons = [i for i in range(1, len(x)) if above[i] and not above[i - 1]]
    want = [midi(n) for n in notes]
    groups = []                                  # Anschläge mit gleicher Tonhöhe zusammenfassen
    for o in ons:
        f = pitch(x[o:o + int(0.6 * SR)])
        m = 69 + 12 * np.log2(f / 440)
        pc = int(round(m)) % 12
        if groups and (pc == groups[-1][1] or not (30 <= f <= 160)):
            continue
        groups.append((o, pc))
    out, gi = {}, 0
    for n, m in zip(notes, want):                # der Reihe nach den erwarteten Tönen zuordnen
        while gi < len(groups) and groups[gi][1] != m % 12:
            gi += 1
        if gi >= len(groups):
            raise RuntimeError('Ton nicht gefunden: ' + n)
        start = groups[gi][0]
        end = groups[gi + 1][0] if gi + 1 < len(groups) else len(x)
        out[n] = trim(x[start:end - int(0.03 * SR)])
        gi += 1
    return out


def cents_off(x, n, K=6):
    """Wie viele Cent liegt der Ton neben der Sollhöhe? (Summe über die Obertöne, langes Messfenster)"""
    x = x if x.ndim == 1 else x.mean(axis=0)
    a, b = int(0.12 * SR), min(len(x), int(2.0 * SR))
    P = np.abs(np.fft.rfft(x[a:b] * np.hanning(b - a), 1 << 22))
    fe = 440 * 2 ** ((midi(n) - 69) / 12)
    cs = np.arange(-70, 70.5, 0.5)
    k = np.arange(1, K + 1)
    score = [np.sum(np.log(np.interp(k * fe * 2 ** (c / 1200) * (1 << 22) / SR, np.arange(len(P)), P) + 1e-6 * P.max()))
             for c in cs]
    return cs[int(np.argmax(score))]


def retune(x, c):
    """Ton um c Cent verschieben (durch Umrechnen der Abspielgeschwindigkeit)"""
    if abs(c) < 2:
        return x
    n = int(round(x.shape[-1] * 2 ** (-c / 1200)))
    return resample(x, n, axis=-1)


def fade_end(x, ms=20):
    n = int(ms / 1000 * SR)
    x = x.copy()
    x[..., -n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    return x


def load_samples():
    S = {'piano': {}, 'vib': {}, 'bass': {}}
    for n in ['E3', 'F3', 'G3', 'A3', 'Bb3', 'B3', 'C4', 'Db4', 'D4', 'E4', 'F4']:
        p = fetch(IOWA + f'MIS/Piano_Other/piano/Piano.pp.{n}.aiff', f'piano_pp_{n}.aiff')
        S['piano'][n] = trim(hp(decode(p), 90))[: int(6 * SR)]   # Raumbrummen unter 80 Hz weg
    for n in ['G4', 'A4', 'B4', 'C5', 'Db5', 'D5', 'E5', 'F5', 'G5']:
        p = fetch(IOWA + f'MIS Pitches - 2014/Percussion/Vibraphone/Vibraphone.shortsustain.ff.{n}.stereo.aif', f'vib_{n}.aif')
        S['vib'][n] = trim(hp(decode(p), 150))[..., : int(3 * SR)]
    low = decode(fetch(IOWA + 'MIS/Strings/doublebass/Bass.pizz.mf.sulE.E1B1.aiff', 'bass_sulE_E1B1.aiff'))
    S['bass'].update(split_scale(low, ['E1', 'F1', 'Gb1', 'G1', 'Ab1', 'A1', 'Bb1', 'B1']))
    mid = decode(fetch(IOWA + 'MIS/Strings/doublebass/Bass.pizz.mf.sulA.C2B2.aiff', 'bass_sulA_C2B2.aiff'))
    S['bass'].update(split_scale(mid, ['C2', 'Db2', 'D2', 'Eb2', 'E2', 'F2', 'Gb2', 'G2', 'Ab2', 'A2', 'Bb2', 'B2']))
    for k, url in DRUMS.items():
        S[k] = fade_end(trim(decode(fetch(url, url.rsplit('/', 1)[1])), db=-40, pre=0.001))
    # Bass und Vibraphon auf die Stimmung des Klaviers bringen (gezupfte Basstöne streuen etwas)
    ref = float(np.median([cents_off(x, n) for n, x in S['piano'].items()]))
    for inst, K in (('bass', 6), ('vib', 1)):
        for n, x in S[inst].items():
            S[inst][n] = retune(x, cents_off(x, n, K) - ref)
    # alle Töne auf gleiche Lautheit bringen (die Aufnahmen sind unterschiedlich laut)
    for inst in ['piano', 'vib', 'bass']:
        for n, x in S[inst].items():
            e = x[..., : int(0.4 * SR)]
            S[inst][n] = x / (np.sqrt(np.mean(e ** 2)) + 1e-9) * 0.1
    for k in DRUMS:
        S[k] = S[k] / np.abs(S[k]).max()
    return S


# ------------------------------------------------------------ Komposition ----
PROG = [  # Akkord je Takt (4 Takte), Klavier-Griff ohne Grundton (der kommt vom Bass)
    ['F3', 'A3', 'C4', 'E4'],            # Dm9
    ['F3', 'A3', 'B3', 'E4'],            # G13
    ['E3', 'G3', 'B3', 'D4'],            # Cmaj9
    ['G3', 'Bb3', 'Db4', 'F4'],          # A7(b9,b13)
]
BASS = [  # (Schlag, Ton, Dauer in Schlägen)
    [(0, 'D2', 1.3), (1.5, 'A1', 0.9), (2.5, 'C2', 0.9), (3.5, 'Gb1', 0.45)],
    [(0, 'G1', 1.3), (1.5, 'D2', 0.9), (2.5, 'F2', 0.9), (3.5, 'B1', 0.45)],
    [(0, 'C2', 1.3), (1.5, 'G1', 0.9), (2.5, 'E2', 0.9), (3.5, 'Bb1', 0.45)],
    [(0, 'A1', 1.3), (1.5, 'E2', 0.9), (2.5, 'G2', 0.9), (3.5, 'Db2', 0.45)],
]
MELODY = {  # Takt -> (Schlag, Ton, Dauer)
    8: [(0, 'A4', 0.9), (1, 'C5', 0.5), (1.5, 'D5', 1.5), (3.5, 'E5', 0.5)],
    9: [(0, 'D5', 1.0), (1.5, 'B4', 0.5), (2, 'A4', 2.0)],
    10: [(0.5, 'G4', 0.5), (1, 'B4', 0.5), (1.5, 'D5', 0.5), (2, 'E5', 1.5), (3.5, 'D5', 0.5)],
    11: [(0, 'Db5', 1.0), (1.5, 'E5', 0.5), (2, 'F5', 1.0), (3, 'E5', 1.0)],
    12: [(0, 'F5', 0.5), (0.5, 'E5', 0.5), (1, 'D5', 1.0), (2.5, 'A4', 0.5), (3, 'C5', 1.0)],
    13: [(0, 'B4', 0.5), (0.5, 'D5', 0.5), (1, 'E5', 1.0), (2.5, 'G5', 0.5), (3, 'F5', 1.0)],
    14: [(0, 'E5', 1.5), (1.5, 'D5', 0.5), (2, 'B4', 0.5), (2.5, 'G4', 1.5)],
    15: [(0.5, 'A4', 0.5), (1, 'Db5', 0.5), (1.5, 'E5', 0.5), (2, 'G5', 0.5), (2.5, 'F5', 0.5), (3, 'E5', 0.5), (3.5, 'Db5', 0.5)],
}


# Lautstärke je Instrument (gemessen auf gleiche gefühlte Lautheit: Klavier = Basis,
# Melodie etwas darüber, Bass −4 dB, Kick −2 dB, Snare −3 dB, Hi-Hat −8 dB)
GAINS = {'piano': 0.55, 'bass': 1.75, 'vib': 0.6, 'kick': 0.33, 'snare': 0.36, 'hat': 0.09}


def swing(pos):
    """Achtel leicht verschleppt (Lo-fi-Groove)"""
    b = np.floor(pos)
    f = pos - b
    if abs(f - 0.5) < 1e-6:
        return b + 0.6
    if abs(f - 0.75) < 1e-6:
        return b + 0.8
    if abs(f - 0.25) < 1e-6:
        return b + 0.3
    return pos


def events():
    """Liste (Zeit in s, Instrument, Ton/None, Dauer in s, Stärke, Panorama) für einen Durchlauf"""
    ev = []

    def rnd(*key):  # gleiche Zufallsabweichung in jedem Durchlauf -> nahtlose Schleife
        return np.random.default_rng(abs(hash(key)) % (2 ** 32))

    for bar in range(BARS):
        t0 = bar * BAR
        chord = PROG[bar % 4]
        intro = bar < 4
        # Klavier: weicher Anschlag, Töne leicht nacheinander (wie mit der Hand)
        hits = [(0, 3.7, 0.78)] if intro else [(0, 2.3, 0.78), (2.5, 1.3, 0.5)]
        for hi, (pos, dur, vel) in enumerate(hits):
            r = rnd('p', bar, hi)
            roll = r.uniform(0.008, 0.02)
            for j, n in enumerate(chord):
                ev.append((t0 + swing(pos) * BEAT + j * roll + r.normal(0, 0.004), 'piano', n, dur * BEAT,
                           vel * r.uniform(0.85, 1.0) * (1.0 if j == len(chord) - 1 else 0.85), (j - 1.5) * 0.12))
        # Kontrabass
        line = BASS[bar % 4]
        if intro:
            line = [(0, line[0][1], 3.4), line[3]]
        for k, (pos, n, dur) in enumerate(line):
            r = rnd('b', bar, k)
            ev.append((t0 + swing(pos) * BEAT + 0.012 + r.normal(0, 0.005), 'bass', n, dur * BEAT,
                       (0.95 if pos == 0 else 0.75) * r.uniform(0.9, 1.0), 0.0))
        # Schlagzeug
        for k in range(8):                       # Hi-Hat auf Achteln
            pos = k * 0.5
            if intro and k % 2 == 0:
                continue
            r = rnd('h', bar, k)
            vel = (0.5 if k % 2 == 0 else 0.34) * r.uniform(0.8, 1.05) * (0.7 if intro else 1)
            ev.append((t0 + swing(pos) * BEAT + r.normal(0, 0.004), 'hat', None, 0, vel, -0.25))
        if not intro or bar >= 2:
            kicks = [0] if intro else [0, 2.5] + ([1.75] if bar % 4 == 3 else [])
            for k, pos in enumerate(kicks):
                r = rnd('k', bar, k)
                ev.append((t0 + swing(pos) * BEAT + r.normal(0, 0.003), 'kick', None, 0,
                           (0.9 if pos == 0 else 0.7) * (0.6 if intro else 1), 0.0))
        if not intro:
            for k, pos in enumerate([1, 3]):
                r = rnd('s', bar, k)
                ev.append((t0 + pos * BEAT + 0.018 + r.normal(0, 0.004), 'snare', None, 0, 0.75 * r.uniform(0.9, 1.0), 0.03))
            if bar == BARS - 1:                  # kleiner Übergang zurück zum Anfang
                for k, (pos, v) in enumerate([(3.5, 0.22), (3.75, 0.32)]):
                    ev.append((t0 + swing(pos) * BEAT + 0.015, 'snare', None, 0, v, 0.03))
        # Vibraphon-Melodie
        for k, (pos, n, dur) in enumerate(MELODY.get(bar, [])):
            r = rnd('v', bar, k)
            ev.append((t0 + swing(pos) * BEAT + r.normal(0, 0.006), 'vib', n, dur * BEAT,
                       (0.8 if pos % 1 == 0 else 0.66) * r.uniform(0.9, 1.0), 0.22))
    return ev


# ------------------------------------------------------------- Rendern ----
def place(buf, t, x, gain, pan, dur=None, rel=0.25):
    i = int(round(t * SR))
    if dur is not None:                          # Ton loslassen: weich ausklingen lassen
        n = int((dur + rel) * SR)
        x = x[..., :n].copy()
        k = int(dur * SR)
        if x.shape[-1] > k:
            fade = np.ones(x.shape[-1])
            m = x.shape[-1] - k
            fade[k:] = np.exp(-np.arange(m) / (rel * SR / 4))
            x = x * fade
    if x.ndim == 1:
        lg, rg = np.cos((pan + 1) * np.pi / 4) * 1.414, np.sin((pan + 1) * np.pi / 4) * 1.414
        x = np.stack([x * lg, x * rg])
    else:
        x = x * np.array([[1 - max(0, pan)], [1 + min(0, pan)]])
    n = min(x.shape[1], buf.shape[1] - i)
    if n > 0 and i >= 0:
        buf[:, i:i + n] += x[:, :n] * gain


def lp(x, f, order=2):
    return sosfilt(butter(order, f, 'low', fs=SR, output='sos'), x, axis=-1)


def hp(x, f, order=2):
    return sosfilt(butter(order, f, 'high', fs=SR, output='sos'), x, axis=-1)


def reverb_ir(sec=1.8, seed=5):
    r = np.random.default_rng(seed)
    n = int(sec * SR)
    t = np.arange(n) / SR
    ir = r.standard_normal((2, n)) * np.exp(-t / (sec / 6.9))
    ir = lp(ir, 5200)
    ir[:, : int(0.012 * SR)] = 0                 # kurze Vorverzögerung
    return ir / np.sqrt(np.sum(ir ** 2) / 2)


def render():
    S = load_samples()
    total = int((3 * LOOP + 6) * SR)
    bus = {k: np.zeros((2, total)) for k in ['piano', 'bass', 'vib', 'drums']}
    kicks = []
    ev = events()
    for c in range(3):                           # drei Durchläufe, der mittlere wird benutzt
        for (t, inst, n, dur, vel, pan) in ev:
            t += c * LOOP + 2.0
            g = GAINS[inst] * vel ** 1.4
            if inst in ('kick', 'snare', 'hat'):
                place(bus['drums'], t, S[inst], g, pan)
                if inst == 'kick':
                    kicks.append(t)
            else:
                place(bus[inst], t, S[inst][n], g, pan, dur, rel={'piano': 0.35, 'bass': 0.12, 'vib': 0.5}[inst])
    # Klangfarben: warm und etwas „alt“
    bus['piano'] = lp(hp(bus['piano'], 140), 3800)
    bus['vib'] = lp(hp(bus['vib'], 200), 5200)
    bus['bass'] = lp(hp(bus['bass'], 38), 1800)
    bus['drums'] = np.tanh(lp(hp(bus['drums'], 35), 7500) * 1.6) / 1.6
    # leichtes „Pumpen“ der Instrumente bei jedem Kick (typisch Lo-fi)
    duck = np.ones(total)
    for t in kicks:
        i = int(t * SR)
        m = min(int(0.32 * SR), total - i)
        duck[i:i + m] = np.minimum(duck[i:i + m], 1 - 0.22 * np.exp(-np.arange(m) / (0.09 * SR)))
    for k in ['piano', 'vib', 'bass']:
        bus[k] *= duck
    # Hall für Klavier und Vibraphon
    ir = reverb_ir()
    send = bus['piano'] * 0.28 + bus['vib'] * 0.4 + bus['drums'] * 0.06
    wet = np.stack([fftconvolve(send[0], ir[0])[:total], fftconvolve(send[1], ir[1])[:total]])
    mix = bus['piano'] + bus['bass'] + bus['vib'] + bus['drums'] + wet * 0.5
    # Bandmaschine: leichtes Leiern (periodisch mit der Schleife, damit sie nahtlos bleibt)
    t = np.arange(total) / SR
    fw, ff = round(LOOP * 0.45) / LOOP, round(LOOP * 5.5) / LOOP
    d = 0.0011 * np.sin(2 * np.pi * fw * t) + 0.00008 * np.sin(2 * np.pi * ff * t + 1.3)
    mix = np.stack([np.interp(t + d, t, mix[0]), np.interp(t + d, t, mix[1])])
    mix = lp(hp(mix, 30), 11000)
    # mittleren Durchlauf (mit Vor-/Nachlauf) ausschneiden
    a = int((2.0 + LOOP - PAD) * SR)
    b = int((2.0 + 2 * LOOP + PAD) * SR)
    out = mix[:, a:b]
    rms = np.sqrt(np.mean(out ** 2))
    out *= 10 ** (-19 / 20) / rms
    out = np.tanh(out * 1.15) / 1.15             # sanfte Sättigung statt hartem Begrenzen
    out *= 10 ** (-1 / 20) / max(1e-9, np.abs(out).max()) if np.abs(out).max() > 10 ** (-1 / 20) else 1
    return out


def encode(out):
    with tempfile.TemporaryDirectory() as td:
        wav = pathlib.Path(td) / 'm.f32'
        out.T.astype(np.float32).tofile(wav)
        mp3 = pathlib.Path(td) / 'm.mp3'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', str(wav),
                        '-ar', '32000', '-c:a', 'libmp3lame', '-b:a', '80k', str(mp3)], check=True)
        return mp3.read_bytes()


def main():
    out = render()
    if os.environ.get('MUSIC_WAV'):
        import wave
        with wave.open(os.environ['MUSIC_WAV'], 'wb') as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((np.clip(out.T, -1, 1) * 32767).astype('<i2').tobytes())
    data = encode(out)
    head = ('// music.js – Hintergrundmusik (Lo-fi „Study Beat“, 80 BPM, 16 Takte), erzeugt von tools/make_music.py\n'
            '// Klavier, Kontrabass, Vibraphon: University of Iowa Electronic Music Studios, Musical Instrument Samples\n'
            '//   („may be downloaded and used for any projects, without restrictions“) – https://theremin.music.uiowa.edu/MIS.html\n'
            '// Schlagzeug: reathance „lo-fi kick 2 / lo-fi snare 2 / lo-fi hi hat“, Freesound, CC0 1.0\n'
            '//   https://freesound.org/s/503776/ · https://freesound.org/s/503789/ · https://freesound.org/s/503778/\n'
            '// Komposition und Mischung: Teil des Abfluss-Generators (frei nutzbar, auch in Videos).\n')
    js = head + 'const MUSIC = { start: %.6f, len: %.6f, bpm: %d, mp3: "data:audio/mpeg;base64,%s" };\n' % (
        PAD, LOOP, BPM, base64.b64encode(data).decode())
    OUT.write_text(js)
    print('music.js: %.0f KB (MP3 %.0f KB), Schleife %.1f s' % (len(js) / 1024, len(data) / 1024, LOOP))


if __name__ == '__main__':
    main()
