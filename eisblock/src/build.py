#!/usr/bin/env python3
"""Baut aus den Quelldateien zwei fertige, eigenständige HTML-Dateien:

  eisblock/index.html              -> iPad (für GitHub Pages)
  eisblock/eisblock-macbook.html   -> MacBook (Doppelklick genügt)

Aufruf:  python3 eisblock/src/build.py

Der 3D-Teil (src/3d/*.js + three.js + Nachbearbeitung aus lemo-opuscar) wird
mit esbuild zu einem einzigen Skript gebündelt. Dafür braucht es Node.js und
three.js – am einfachsten die Installation von lemo-opuscar:
  LEMO=/pfad/zu/lemo-opuscar python3 eisblock/src/build.py
"""
import base64
import os
import pathlib
import shutil
import subprocess

SRC = pathlib.Path(__file__).resolve().parent
OUT = SRC.parent

TITLE = 'Eisblock-Generator'


def read(name):
    return (SRC / name).read_text(encoding='utf-8')


def icon_svg():
    # kleines App-Symbol: Handy in einem Eiswürfel auf dunkelblauem Grund
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180">'
            '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
            '<stop offset="0" stop-color="#eefaff"/><stop offset=".55" stop-color="#9fdcf7"/><stop offset="1" stop-color="#4aa7e0"/></linearGradient>'
            '<radialGradient id="b" cx=".5" cy=".3" r=".9"><stop offset="0" stop-color="#1a3f9e"/><stop offset="1" stop-color="#040b26"/></radialGradient></defs>'
            '<rect width="180" height="180" rx="40" fill="url(#b)"/>'
            '<rect x="38" y="34" width="104" height="116" rx="20" fill="url(#g)" opacity=".92"/>'
            '<rect x="72" y="52" width="36" height="72" rx="8" fill="#1d222b" stroke="#59606b" stroke-width="3"/>'
            '<rect x="76" y="60" width="28" height="56" rx="4" fill="#22407a"/>'
            '<path d="M48 48 L80 40" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".8"/>'
            '<ellipse cx="90" cy="156" rx="58" ry="8" fill="#4fe3ff" opacity=".28"/>'
            '</svg>')


def bundle_3d():
    """src/3d/main.js mit three.js zu einem Skript bündeln (esbuild)."""
    lemo = pathlib.Path(os.environ.get('LEMO', 'lemo-opuscar'))
    nm = lemo / 'node_modules'
    if not (nm / 'three').exists():
        raise SystemExit(f'three.js nicht gefunden in {nm} – LEMO=/pfad/zu/lemo-opuscar setzen '
                         '(dort: sh plugin/skills/lemo-opuscar/scripts/setup.sh deps)')
    exe = os.environ.get('ESBUILD') or shutil.which('esbuild')
    cmd = [exe] if exe else ['npx', '--yes', 'esbuild@0.24.2']
    cmd += [str(SRC / '3d' / 'main.js'), '--bundle', '--format=iife', '--minify', '--target=es2020',
            '--legal-comments=none', '--log-level=warning']
    env = dict(os.environ, NODE_PATH=str(nm))
    out = subprocess.run(cmd, env=env, check=True, capture_output=True, text=True).stdout
    ver = (nm / 'three' / 'package.json').read_text()
    ver = ver.split('"version"')[1].split('"')[1]
    head = ('/* 3D: three.js r' + ver.split('.')[1] + ' (MIT, © 2010-2024 three.js authors) · '
            'Nachbearbeitung und Studio-Licht nach lemo-opuscar (MIT, © 2026 SecondFirst Pty Ltd, trading as LemoLab) */\n')
    return head + out


def build(device, filename, js3d):
    css = read('style.css')
    body = read('body.html')
    js = '\n'.join([read('sounds.js'), read('app.js')])
    icon = 'data:image/svg+xml;base64,' + base64.b64encode(icon_svg().encode()).decode('ascii')
    viewport = ('width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover'
                if device == 'ipad' else 'width=device-width, initial-scale=1, viewport-fit=cover')
    html = f'''<!DOCTYPE html>
<html lang="de" data-device="{device}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="{viewport}">
<meta name="theme-color" content="#070d1f">
<meta name="description" content="Lernen, bis der Eisblock geschmolzen ist – deine Ablenkung wird in 3D eingefroren und taut mit der Lernzeit auf.">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Eisblock">
<meta name="format-detection" content="telephone=no">
<title>{TITLE}</title>
<link rel="icon" href="{icon}">
<link rel="apple-touch-icon" href="{icon}">
<style>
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
    build('mac', 'eisblock-macbook.html', js3d)
