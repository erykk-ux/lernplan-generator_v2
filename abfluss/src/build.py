#!/usr/bin/env python3
"""Baut aus den Quelldateien zwei fertige, eigenständige HTML-Dateien:

  abfluss/index.html            -> iPad (für GitHub Pages)
  abfluss/abfluss-macbook.html  -> MacBook (Doppelklick genügt)

Aufruf:  python3 abfluss/src/build.py

Der 3D-Teil (render3d.js + three.js + Nachbearbeitung aus lemo-opuscar) wird
mit esbuild zu einem einzigen Skript gebündelt. Dafür braucht es Node.js und
three.js – am einfachsten die Installation von lemo-opuscar:
  LEMO=/pfad/zu/lemo-opuscar python3 abfluss/src/build.py
"""
import base64
import os
import pathlib
import shutil
import subprocess

SRC = pathlib.Path(__file__).resolve().parent
OUT = SRC.parent

TITLE = 'Abfluss-Generator'


def read(name):
    return (SRC / name).read_text(encoding='utf-8')


def icon_svg():
    # kleines App-Symbol: Waschbecken von oben mit zwei Bällen
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180">'
            '<rect width="180" height="180" rx="40" fill="#0b0f17"/>'
            '<rect x="22" y="28" width="136" height="128" rx="56" fill="#f4f5f6"/>'
            '<circle cx="90" cy="94" r="17" fill="#c5cbd1"/><circle cx="90" cy="94" r="11" fill="#15171a"/>'
            '<circle cx="58" cy="70" r="15" fill="#3fd88f"/><circle cx="124" cy="118" r="15" fill="#ff8a1f"/>'
            '<circle cx="53" cy="65" r="4" fill="#fff" opacity=".7"/><circle cx="119" cy="113" r="4" fill="#fff" opacity=".7"/>'
            '</svg>')


def bundle_3d():
    """render3d.js mit three.js zu einem Skript bündeln (esbuild)."""
    lemo = pathlib.Path(os.environ.get('LEMO', 'lemo-opuscar'))
    nm = lemo / 'node_modules'
    if not (nm / 'three').exists():
        raise SystemExit(f'three.js nicht gefunden in {nm} – LEMO=/pfad/zu/lemo-opuscar setzen '
                         '(dort: sh plugin/skills/lemo-opuscar/scripts/setup.sh deps)')
    exe = os.environ.get('ESBUILD') or shutil.which('esbuild')
    cmd = [exe] if exe else ['npx', '--yes', 'esbuild@0.24.2']
    cmd += [str(SRC / 'render3d.js'), '--bundle', '--format=iife', '--minify', '--target=es2020',
            '--legal-comments=none', '--log-level=warning']
    env = dict(os.environ, NODE_PATH=str(nm))
    out = subprocess.run(cmd, env=env, check=True, capture_output=True, text=True).stdout
    ver = (nm / 'three' / 'package.json').read_text()
    ver = ver.split('"version"')[1].split('"')[1]
    head = ('/* 3D: three.js r' + ver.split('.')[1] + ' (MIT, © 2010-2024 three.js authors) · '
            'Nachbearbeitung aus lemo-opuscar core/three/post.js (MIT, © 2026 SecondFirst Pty Ltd, trading as LemoLab) */\n')
    return head + out


def build(device, filename, js3d):
    font = base64.b64encode((SRC / 'permanent-marker.woff2').read_bytes()).decode('ascii')
    css = read('style.css')
    body = read('body.html')
    js = '\n'.join([read('sounds.js'), read('music.js'), read('env.js'), read('core.js'), read('ink.js'), read('app.js')])
    icon = 'data:image/svg+xml;base64,' + base64.b64encode(icon_svg().encode()).decode('ascii')
    viewport = ('width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover'
                if device == 'ipad' else 'width=device-width, initial-scale=1, viewport-fit=cover')
    html = f'''<!DOCTYPE html>
<html lang="de" data-device="{device}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="{viewport}">
<meta name="theme-color" content="#0b0f17">
<meta name="description" content="Zwei Tischtennisbälle im Waschbecken entscheiden die Lernsession – 3D, echte Physik, echte Ball-Geräusche.">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Abfluss">
<meta name="format-detection" content="telephone=no">
<title>{TITLE}</title>
<link rel="icon" href="{icon}">
<link rel="apple-touch-icon" href="{icon}">
<style>
@font-face {{ font-family: "Abfluss Marker"; src: url(data:font/woff2;base64,{font}) format("woff2"); font-display: block; }}
{css}
</style>
</head>
<body>
{body}
<script>
{js3d}
</script>
<script>
"use strict";
{js}
</script>
</body>
</html>
'''
    (OUT / filename).write_text(html, encoding='utf-8')
    print(f'{filename}: {len(html.encode()) / 1024:.0f} KB')


if __name__ == '__main__':
    js3d = bundle_3d()
    build('ipad', 'index.html', js3d)
    build('mac', 'abfluss-macbook.html', js3d)
