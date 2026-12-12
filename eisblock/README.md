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

1. **Einstellungen** wie gewohnt: Lernzeit, was eingefroren wird (bis zu 3 Sachen), Texte, Farbstimmung, Ton.
2. **Vorführen**: Die Sachen schweben im Lichtkegel. Unten in der Leiste kannst du noch auswählen,
   was eingefroren wird. Mit **− / +** stellst du die Zeit ein.
3. **„Zum Einfrieren schieben“**: Frost kriecht über die Sachen, Eiskristalle wachsen, der Block
   entsteht, fällt auf den Boden und wird von oben her klar. Danach läuft der Timer.
4. **Während der Session** schmilzt der Block passend zur Zeit:
   - Er wird kleiner und runder, und die Oberfläche wird nass.
   - Tropfen laufen herunter, und die Pfütze wächst.
   - Ab und zu knackt ein feiner Riss.
   - Auf dem eingefrorenen Handy leuchten neue Mitteilungen auf.
   - Unten in der Leiste kannst du jederzeit weitere Sachen **dazulegen**.
   - Herausnehmen geht nicht mehr: Wer es versucht, sieht nur das 🔒.
5. **Zeit um**: Der Rest des Eises fällt zusammen, die Sachen kippen in die Pfütze, das Licht
   kommt zurück. Dazu erscheint eine Karte mit deiner Fokuszeit und den ignorierten Mitteilungen.
6. **Früher aufhören**: „Session beenden“ gedrückt halten. Dann zerspringt das Eis in Brocken.

Die Session läuft weiter, wenn du zwischendurch in die Einstellungen gehst oder die Seite neu lädst.

## Bedienung (MacBook)

**Leertaste** = einfrieren · **+ / −** = Zeit · **1–9** = Gegenstand wählen/dazulegen ·
**X** halten = Session beenden · **F** = Vollbild · **M** = Ton · **H** = Bedienelemente ausblenden ·
**S** = spiegeln · **Esc** = zurück

## Was steckt drin

- **Eis in 3D** mit three.js: echtes durchsichtiges Material (Lichtbrechung, leichte Farbsäume),
  milchige Kanten, Luftbläschen, Kratzer, Raureif beim Einfrieren und ein Wasserfilm beim Schmelzen.
  Die Form des Blocks wird beim Schmelzen laufend neu berechnet.
- **Studio-Licht, Spiegelboden und Nachbearbeitung nach [lemo-opuscar](https://github.com/lemomo-ai/lemo-opuscar)**
  (Stil „glass-product“, `core/three/post.js`): Streifenlichter für die Glanzkanten,
  Bloom, Farbabstimmung und Tone-Mapping. Die Abläufe wurden mit Prüf-Bildern kontrolliert.
- **Gegenstände** sind alle im Code gebaut, ohne fremde Modelle: Handy mit echtem Sperrbildschirm
  (Uhrzeit, Datum, Mitteilungen), Controller, Kopfhörer, Fernbedienung, Smartwatch, Schokolade,
  Energy-Dose, Schlüssel und „Eigenes“ (Emoji oder Wort).
- **Echte Geräusche**: Eis-Knistern, Risse, Aufprall, Tropfen, Plätschern und Zerspringen sind
  echte Aufnahmen. Sie sind leise und natürlich abgemischt. Nur ein kalter Luftzug beim Einfrieren,
  ein dumpfer Aufprall darunter und ein kurzer Glas-Ton am Ende sind synthetisch.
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
