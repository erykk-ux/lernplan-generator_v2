#!/usr/bin/env python3
"""Baut die Licht-Umgebung (HDRI) für das 3D-Waschbecken: abfluss/src/env.js

Quelle: Poly Haven „photo_studio_loft_hall“ (CC0), geladen mit dem Werkzeug aus
lemo-opuscar:  sh tools/fetch.sh hdri   (landet in core/assets/polyhaven/)

Das 2k-HDR wird auf 512 × 256 verkleinert und logarithmisch in ein normales PNG
gepackt (8 Bit pro Farbe, 16 Blendenstufen). Im Browser wird es wieder zu
Licht-Werten entpackt. So bleibt die HTML-Datei klein und funktioniert offline.

Aufruf (Python mit numpy + pillow, z. B. das .venv von lemo-opuscar):
  LEMO=/pfad/zu/lemo-opuscar python abfluss/tools/make_env.py
"""
import base64
import io
import os
import pathlib
import re

import numpy as np
from PIL import Image

LEMO = pathlib.Path(os.environ.get('LEMO', 'lemo-opuscar'))
SRC = LEMO / 'core/assets/polyhaven/photo_studio_loft_hall_2k.hdr'
OUT = pathlib.Path(__file__).resolve().parent.parent / 'src' / 'env.js'
W, H = 512, 256
LO, HI = -8.0, 8.0


def read_hdr(path):
    """Radiance-RGBE (mit Lauflängen-Kodierung) lesen -> float32 (h, w, 3)."""
    data = path.read_bytes()
    end = data.index(b'\n\n') + 2
    m = re.match(rb'([-+])Y (\d+) ([-+])X (\d+)\n', data[end:end + 64])
    h, w = int(m.group(2)), int(m.group(4))
    pos = end + m.end()
    img = np.zeros((h, w, 4), np.uint8)
    buf = np.frombuffer(data, np.uint8)
    for y in range(h):
        if buf[pos] != 2 or buf[pos + 1] != 2:
            raise ValueError('nur neue RLE-Zeilen werden unterstützt')
        pos += 4
        for c in range(4):
            x = 0
            row = img[y, :, c]
            while x < w:
                n = int(buf[pos]); pos += 1
                if n > 128:
                    n -= 128
                    row[x:x + n] = buf[pos]; pos += 1
                else:
                    row[x:x + n] = buf[pos:pos + n]; pos += n
                x += n
    e = img[..., 3].astype(np.int32)
    f = np.where(e > 0, np.ldexp(1.0, e - 136), 0.0).astype(np.float32)
    return img[..., :3].astype(np.float32) * f[..., None]


def main():
    hdr = read_hdr(SRC)
    h, w, _ = hdr.shape
    small = hdr.reshape(H, h // H, W, w // W, 3).mean(axis=(1, 3))
    v = (np.log2(np.maximum(small, 2.0 ** LO)) - LO) / (HI - LO)
    png = Image.fromarray(np.clip(np.round(v * 255), 0, 255).astype(np.uint8), 'RGB')
    bio = io.BytesIO(); png.save(bio, 'PNG', optimize=True)
    b64 = base64.b64encode(bio.getvalue()).decode('ascii')
    OUT.write_text(
        '// Licht-Umgebung für das 3D-Waschbecken (automatisch erzeugt von tools/make_env.py)\n'
        '// Quelle: Poly Haven „Photo Studio Loft Hall“ – https://polyhaven.com/a/photo_studio_loft_hall\n'
        '// Lizenz: CC0 1.0 (gemeinfrei). Geladen mit tools/fetch.sh aus lemo-opuscar.\n'
        f'const ENV_HDR = {{ w: {W}, h: {H}, lo: {LO}, hi: {HI}, png: "data:image/png;base64,{b64}" }};\n',
        encoding='utf-8')
    print(f'→ {OUT} ({OUT.stat().st_size / 1024:.0f} KB), max {small.max():.1f}, mittel {small.mean():.3f}')


if __name__ == '__main__':
    main()
