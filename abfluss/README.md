# Abfluss-Generator

„Der Abfluss entscheidet meine Lernsession“: Zwei Tischtennisbälle fallen in ein Waschbecken.
Der Ball, der zuerst im Abfluss landet, entscheidet die Runde. Gedacht zum Vorführen auf dem
MacBook (oder iPad): Das Waschbecken füllt den ganzen Bildschirm, ohne Texte oben und ohne Videoaufnahme.

| Datei | Wofür |
|---|---|
| `abfluss-macbook.html` | MacBook-Version (einfach doppelklicken) |
| `index.html` | iPad-Version (über GitHub Pages: `…/abfluss/`) |
| `src/` | Quelldateien (siehe unten) |
| `tools/` | Werkzeuge, die die Geräusche, die Musik und das Umgebungslicht erzeugen |
| `LICENSES/` | Lizenztexte der übernommenen Teile |

Beide HTML-Dateien funktionieren offline, ohne Internet und ohne Installation.

## Was steckt drin

- **Waschbecken in 3D** mit three.js. Die Form passt sich dem Bildschirm an
  (quer auf dem MacBook, hoch auf dem iPad), damit es im Vollbild sinnvoll ausgefüllt ist.
- **Bild-Nachbearbeitung aus [lemo-opuscar](https://github.com/lemomo-ai/lemo-opuscar)**
  (`core/three/post.js`): Umgebungsverdeckung (GTAO), Bloom, Farbabstimmung, Tone-Mapping.
  Auch das Umgebungslicht (Poly-Haven-HDRI) kommt über das Werkzeug `tools/fetch.sh hdri` aus diesem Repo,
  und die Abläufe wurden mit dessen Prüf-Werkzeugen (`core/render/still.mjs`, `sheet.py`) kontrolliert.
- **Echte Physik**: hohler 40-mm-Ball, Reibung, Rollen, Drall, Abprallen vom Chromring.
- **Echte Geräusche**: Jeder Aufprall in der Simulation spielt einen echten, aufgenommenen
  Tischtennisball-Aufprall ab, das Rollen kommt aus einer echten Aufnahme (kein künstliches Rauschen).
- **Flüssige Zwischen-Animationen**: Beim Schreiben, Einkreisen und Wegwischen wird nur der
  schmale Streifen der Filzstift-Schrift neu gemalt und zur Grafikkarte geschickt, der sich
  gerade ändert. Physik und Ton der nächsten Runden werden in kleinen Häppchen nach jedem Bild
  berechnet, damit die Animation nie hängt.
- Die Bildqualität stellt sich automatisch ein: Ruckelt das Rollen der Bälle, rechnet der Generator leichter.
- **Dauer pro Runde**: Für jede Runde lässt sich einstellen, wie lange die Bälle rollen, bis der erste
  im Abfluss ist (2,5 bis 12 Sekunden). Der Generator sucht dafür einen passenden echten Wurf aus der Physik.
- **Spiegelverkehrt**: Für das Zeigen in die Frontkamera wird das ganze Bild (und der Stereo-Ton) gespiegelt,
  damit im Video alles richtig herum steht.
- **Hintergrundmusik**: ein ruhiger Lo-fi-„Study Beat“ (80 BPM, Klavier, Kontrabass, Vibraphon, Schlagzeug),
  48 Sekunden als nahtlose Schleife. Startet mit „Start“, wird leiser, solange die Bälle rollen, und lässt sich
  mit Taste **B**, dem ♪-Knopf oder in den Einstellungen ausschalten.

## Bedienung (MacBook)

1. `abfluss-macbook.html` doppelklicken, Runden eintragen.
2. Auf **„▶ Vorführen“** klicken – das Waschbecken geht in den Vollbild-Modus.
3. **Leertaste** = Start / nächster Wurf · **R** = neu · **F** = Vollbild · **M** = Ton · **B** = Musik · **S** = spiegeln · **H** = Knöpfe · **Esc** = zurück.

## Neu bauen (nach Änderungen in `src/`)

```sh
# einmalig: lemo-opuscar holen und dessen Abhängigkeiten (three.js) installieren
git clone https://github.com/lemomo-ai/lemo-opuscar
sh lemo-opuscar/plugin/skills/lemo-opuscar/scripts/setup.sh deps

# beide HTML-Dateien bauen (braucht Node.js für esbuild)
LEMO=$PWD/lemo-opuscar python3 abfluss/src/build.py
```

Optional, nur wenn Geräusche, Musik oder Licht neu erzeugt werden sollen (Python mit numpy, scipy, pillow, z. B. das `.venv` von lemo-opuscar):

```sh
sh lemo-opuscar/tools/fetch.sh hdri
LEMO=$PWD/lemo-opuscar lemo-opuscar/.venv/bin/python abfluss/tools/make_env.py
lemo-opuscar/.venv/bin/python abfluss/tools/make_sounds.py      # braucht zusätzlich ffmpeg
lemo-opuscar/.venv/bin/python abfluss/tools/make_music.py       # lädt die Instrumente, braucht ffmpeg
```

Prüfbilder einer Runde (Prüf-Modus `?review=1`):

```sh
node lemo-opuscar/core/render/still.mjs abfluss --range 0:6:0.5 --q 'review=1&seed=3' --size 1600x1000
```

## Quellen & Lizenzen

| Teil | Quelle | Lizenz |
|---|---|---|
| Bild-Nachbearbeitung `src/vendor/lemo-post.js` | lemo-opuscar `core/three/post.js`, © 2026 SecondFirst Pty Ltd (LemoLab) | MIT (`LICENSES/lemo-opuscar-MIT.txt`) |
| 3D-Bibliothek | three.js r170, © 2010-2024 three.js authors | MIT (`LICENSES/three.js-MIT.txt`) |
| Umgebungslicht `src/env.js` | Poly Haven „Photo Studio Loft Hall“ | CC0 |
| Ball-Geräusche `src/sounds.js` | Freesound: giddster (414461), BrendanSound12 (445164), 14FPanskaBubik_Lukas (418555), qubodup (87374) | CC0 |
| Schrift „Permanent Marker“ | Font Diner | Apache 2.0 |
| Musik `src/music.js`: Klavier, Kontrabass (gezupft), Vibraphon | University of Iowa Electronic Music Studios, [Musical Instrument Samples](https://theremin.music.uiowa.edu/MIS.html) | frei nutzbar ohne Einschränkungen („may be downloaded and used for any projects, without restrictions“) |
| Musik `src/music.js`: Schlagzeug | Freesound: reathance „lo-fi kick 2“ (503776), „lo-fi snare 2“ (503789), „lo-fi hi hat“ (503778) | CC0 |
| Musik: Komposition und Mischung | eigens für diesen Generator (`tools/make_music.py`) | frei nutzbar, auch in Videos |

Für die Musik ist keine Namensnennung nötig, sie darf in TikTok-Videos verwendet werden.
