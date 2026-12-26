# Dead Zone

Ein 3D-Zombie-Survival-Shooter aus der Ego-Perspektive, der direkt im Browser läuft (PC, Handy, Gamepad). Die Spielsprache ist Englisch.

**Spielen:** https://deb4eck-cmd.github.io/dead-zone/

Der erste Start lädt etwa 53 MB. Der Spielstand wird im Browser gespeichert.

## Steuerung am PC

Beim Start eines neuen Spiels wird diese Übersicht auch im Spiel gezeigt; im Hauptmenü steht sie unter **Controls**.

| Taste | Aktion |
|---|---|
| W A S D | Bewegen |
| Maus | Umsehen |
| Pfeiltasten | Umsehen (auch ohne Maus) |
| X oder kurzer Rechtsklick | Zielen an / aus |
| Enter | Schießen |
| E | In ein Auto oder das Flugzeug ein- und aussteigen |
| Auto | W Gas, S Bremse / rückwärts, A D lenken, Leertaste Handbremse |
| Flugzeug | W Gas, A D lenken, Leertaste hoch (ab 55 km/h), Shift runter |
| Linke / rechte Maustaste | Schießen / Zielen |
| Alt | Maus ausblenden und damit umsehen / wieder freigeben |
| Pausenmenü | Vollbild an / aus |
| Shift | Sprinten |
| Leertaste / C | Springen / Ducken |
| R | Nachladen |
| 1–4, Mausrad, Q | Waffe wechseln |
| E | Benutzen (zum Durchsuchen halten) |
| F / V / G / H | Taschenlampe / Schlag / Rohrbombe / Heilen |
| B | Feuermodus |
| 5–8 | Schnellzugriff |
| Tab / M / J | Rucksack / Karte / Aufgaben |
| Esc | Pause |

**Steuerkreis:** Wenn sich die Maus nicht einfangen lässt (etwa auf dem iPad), dreht sich die Ansicht je nach Abstand der Maus zur Bildschirmmitte; in der Mitte steht sie still. Am PC lässt er sich im Pausenmenü auch selbst einschalten.

**Autos und Flugzeug:** Ein Jeep steht vor dem Tor der Farm. Der Feldweg führt nach Osten zur Startbahn mit dem Mini-Flugzeug.

## Lokal starten

Ein beliebiger Webserver in diesem Ordner genügt, zum Beispiel `python3 -m http.server 8000`, dann `http://localhost:8000` öffnen. Ein Doppelklick auf `index.html` funktioniert nicht.

Tests: `node --test tests/*.test.mjs`

## Quellen und Lizenzen

Siehe [CREDITS.md](CREDITS.md). Lizenztexte für three.js und die Schriften liegen in `vendor/` und `css/fonts/`.
