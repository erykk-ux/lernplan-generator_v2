#!/usr/bin/env python3
"""Baut aus den Quelldateien zwei fertige, eigenständige HTML-Dateien:

  abfluss/index.html            -> iPad (für GitHub Pages)
  abfluss/abfluss-macbook.html  -> MacBook (Doppelklick genügt)

Aufruf:  python3 abfluss/src/build.py
"""
import base64
import pathlib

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


def build(device, filename):
    font = base64.b64encode((SRC / 'permanent-marker.woff2').read_bytes()).decode('ascii')
    css = read('style.css')
    body = read('body.html')
    js = '\n'.join([read('core.js'), read('gfx.js'), read('app.js')])
    icon = 'data:image/svg+xml;base64,' + base64.b64encode(icon_svg().encode()).decode('ascii')
    viewport = ('width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover'
                if device == 'ipad' else 'width=device-width, initial-scale=1, viewport-fit=cover')
    html = f'''<!DOCTYPE html>
<html lang="de" data-device="{device}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="{viewport}">
<meta name="theme-color" content="#0b0f17">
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
"use strict";
{js}
</script>
</body>
</html>
'''
    (OUT / filename).write_text(html, encoding='utf-8')
    print(f'{filename}: {len(html.encode()) / 1024:.0f} KB')


if __name__ == '__main__':
    build('ipad', 'index.html')
    build('mac', 'abfluss-macbook.html')
