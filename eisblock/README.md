# Eisblock-Generator

„Lernen, bis der Eisblock geschmolzen ist“: Deine Ablenkung (Handy, Controller, Kopfhörer …)
wird in 3D in einen Eisblock eingefroren. Das Eis schmilzt genau so lange wie deine Lernzeit.
Erst wenn der Timer abgelaufen ist, liegt alles wieder frei in der Pfütze.

| Datei | Wofür |
|---|---|
| `eisblock-macbook.html` | MacBook-Version (einfach doppelklicken) |
| `index.html` | iPad-Version (über GitHub Pages: `…/eisblock/`) |
| `src/` | Quelldateien (siehe unten) |
| `tools/` | Werkzeug, das die Geräusche zuschneidet und einpackt |
| `LICENSES/` | Lizenztexte der übernommenen Teile |

Beide HTML-Dateien funktionieren offline, ohne Internet und ohne Installation.

## Ablauf

1. **Einstellungen** wie gewohnt: Lernzeit, Texte, Farbstimmung, Ton – und wie im Vorführ-Modus
   ausgewählt wird, was eingefroren wird:
   - **🎰 Leiste drehen** (Standard): Du legst fest, welche Sachen durch die Leiste laufen und was
     herauskommt – **Zufall** oder eine feste Reihenfolge (1. Dreh, 2. Dreh, 3. Dreh).
   - **👆 Selbst antippen**: wie bisher, bis zu 3 Sachen auswählen.
2. **Vorführen**: Ein leerer Lichtkegel, darunter die Zeit (**− / +**) und die Dreh-Leiste.
3. **Leiste ziehen** (Finger, Apple Pencil oder Maus) nach links oder rechts und loslassen:
   Die Leiste dreht sich mit Schwung aus, leise klickend, und bleibt auf einer Karte stehen –
   wie beim Öffnen einer Kiste. Die Karte leuchtet auf, der Gegenstand erscheint funkelnd im
   Lichtkegel und wird sofort eingefroren. (Bei „Selbst antippen“: **„Zum Einfrieren schieben“**.)
4. **Fokus**: Sobald das Eis friert, verschwinden Leiste, Knöpfe und Text. Nur Eisblock und Timer
   bleiben – größer, die Kamera fährt näher heran und folgt dem Block beim Schmelzen.
5. **Während der Session** schmilzt der Block passend zur Zeit:
   - Er wird kleiner und runder, und die Oberfläche wird nass.
   - Tropfen laufen herunter, und die Pfütze wächst.
   - Ab und zu knackt ein feiner Riss.
   - Auf dem eingefrorenen Handy leuchten neue Mitteilungen auf.
   - **Einmal antippen** holt die Knöpfe für ein paar Sekunden zurück: Mit der Leiste kannst du
     weitere Sachen **dazulegen** (bis zu 3), danach geht es von selbst zurück in den Fokus.
   - Herausnehmen geht nicht mehr: Wer es versucht, sieht nur das 🔒.
6. **Zeit um**: Der Rest des Eises fällt zusammen, die Sachen kippen in die Pfütze, das Licht
   kommt zurück. Dazu erscheint eine Karte mit deiner Fokuszeit und den ignorierten Mitteilungen.
7. **Früher aufhören**: Antippen, dann „Session beenden“ gedrückt halten. Das Eis zerspringt in Brocken.

Die Session läuft weiter, wenn du zwischendurch in die Einstellungen gehst oder die Seite neu lädst.

## Bedienung (MacBook)

**Leertaste** = Leiste drehen (vor dem Start) bzw. Knöpfe zeigen (während der Session) ·
**N** = nachlegen (drehen) · **+ / −** = Zeit · **1–9** = Gegenstand wählen/dazulegen (bei „Selbst antippen“) ·
**X** halten = Session beenden · **F** = Vollbild · **M** = Ton · **H** = Bedienelemente ausblenden ·
**S** = spiegeln · **Esc** = zurück

## Was steckt drin

- **Eis in 3D** mit three.js: echtes durchsichtiges Material (Lichtbrechung, leichte Farbsäume),
  milchig-weiße Kanten, ein heller Rand und ein leichter Schleier, damit sich das Eis auch auf Video
  klar vom blauen Hintergrund abhebt. Dazu Luftbläschen, Kratzer, Raureif beim Einfrieren und ein
  Wasserfilm beim Schmelzen.
  Die Form des Blocks wird beim Schmelzen laufend neu berechnet.
- **Studio-Licht, Spiegelboden und Nachbearbeitung nach [lemo-opuscar](https://github.com/lemomo-ai/lemo-opuscar)**
  (Stil „glass-product“, `core/three/post.js`): Streifenlichter für die Glanzkanten,
  Bloom, Farbabstimmung und Tone-Mapping. Die Abläufe wurden mit Prüf-Bildern kontrolliert.
- **Gegenstände** sind alle im Code gebaut, ohne fremde Modelle: Handy mit echtem Sperrbildschirm
  (Uhrzeit, Datum, Mitteilungen), Controller, Kopfhörer, Fernbedienung, Smartwatch, Schokolade,
  Energy-Dose, Schlüssel und „Eigenes“ (Emoji oder Wort).
- **Echte Geräusche**: Eis-Knistern, Risse, Aufprall, Tropfen, Plätschern und Zerspringen sind
  echte Aufnahmen. Sie sind leise und natürlich abgemischt. Nur ein kalter Luftzug beim Einfrieren,
  ein dumpfer Aufprall darunter, das leise Klicken der Dreh-Leiste und ein kurzer Glas-Ton
  (Ende, Ergebnis der Leiste) sind synthetisch.
- Die Bildqualität stellt sich automatisch ein: Ruckelt es, rechnet der Generator leichter.
  Beim ruhigen Schmelzen zeichnet er nur 30 Bilder pro Sekunde, das schont den Akku.

## Neu bauen (nach Änderungen in `src/`)

```sh
# einmalig: lemo-opuscar holen und dessen Abhängigkeiten (three.js) installieren
git clone https://github.com/lemomo-ai/lemo-opuscar
sh lemo-opuscar/plugin/skills/lemo-opuscar/scripts/setup.sh deps

# beide HTML-Dateien bauen (braucht Node.js für esbuild)
LEMO=$PWD/lemo-opuscar python3 eisblock/src/build.py
```

Geräusche neu erzeugen (optional, braucht Python mit numpy + scipy, z. B. das `.venv` von lemo-opuscar, und ffmpeg):

```sh
lemo-opuscar/.venv/bin/python eisblock/tools/make_sounds.py
```

Prüf-Modus für Testbilder: `eisblock-macbook.html?review=1&items=phone,headphones` stellt
`window.render(t)` (0–14 s: einfrieren, schmelzen, Ende) bereit.

## Quellen & Lizenzen

| Teil | Quelle | Lizenz |
|---|---|---|
| Bild-Nachbearbeitung `src/vendor/lemo-post.js` | lemo-opuscar `core/three/post.js`, © 2026 SecondFirst Pty Ltd (LemoLab) | MIT (`LICENSES/lemo-opuscar-MIT.txt`) |
| Studio-Licht & Spiegelboden (Teile von `src/3d/studio.js`, `src/3d/ice.js`) | angelehnt an lemo-opuscar `styles/glass-product` | MIT (`LICENSES/lemo-opuscar-MIT.txt`) |
| 3D-Bibliothek | three.js r170, © 2010-2024 three.js authors | MIT (`LICENSES/three.js-MIT.txt`) |
| Geräusche `src/sounds.js` | Freesound: ahill86 (206156), Wigglesworth (838106), j_p_higgins (262635), timbreknight (342546), getwecked (764657), ecfike (177222), florianreichelt (683102), hybu (139748), erkanozan (51754), Vrymaa (770033), Aurelon (422633) | CC0 |
