# Debriefing GB26 — gb26debrief.wicki.aero

**App 0.7.2 · README Dok. 261216-02**

**Umstellung 0.3.0 (01.12.2026, Rückmeldungen des Command Centers):** Teil B mit getrennten Themenfeldern
«Lufträume & Freigaben» / «Operations» und «Sicherheit & Terrain» / «Konkurrenz & Race Center», ohne Landephase;
Zeitstrahl und Retrospektive in Teil C vereint, nach Fahrtphasen und Notion-Einträgen gegliedert, mit Karte;
Runbooks mit Einstiegsfrage. Sichtbar heissen die Teile jetzt A–G (siehe «Teile und Buchstaben»).

Begriffe ab 0.2.9: «Persönliche Vorbereitung» (vorher «Hausaufgabe») und «Links und Infos zum Debriefing» (vorher
«Gemeinsam»); die Adresse `#gemeinsam` bleibt, damit bestehende Links funktionieren.

Persönliche Vorbereitung sowie Links und Infos für das Debriefing Gordon Bennett 2026 des Teams SUI-2 am 18.12.2026
(Universität Bern und Zoom). Zugang nur mit persönlichem Link, den der Admin je Person erstellt und per WhatsApp
versendet. Grundlage: Konzept v1.2 (Dropbox «047 Debriefing GB26\01_Konzept»).

**Live:** https://gb26debrief.wicki.aero · **Repository:** https://github.com/bwicki/gb26debrief
**Stack:** HTML/CSS/JS ohne Build-Schritt (GitHub Pages aus dem Repository-Stamm), Cloudflare Worker
`gb26debrief-api` mit D1 `gb26debrief`, IBM Plex. Gestaltung wie krt2.wicki.aero / analyze.wicki.aero; oben links
das Logo Gas Balloon Team Switzerland (`img/logo-gbts.png`), rechts das Wicki-Partners-Ballonteam-Logo. Favicon und
Vorschaubild beim Teilen (WhatsApp: `og:*`-Tags in `index.html`, `img/og-gb26.jpg`, 1200 × 630, 77 KB) zeigen das
GB26-Logo; `robots.txt` sperrt Suchmaschinen, lässt aber WhatsApp und facebookexternalhit zu.

## Seiten

| Seite | Inhalt | Stand |
|---|---|---|
| `#start` | Übersicht, Status der Teile A–G (inkl. «geändert – bitte prüfen» / «Nachtrag möglich»), hervorgehobener Hinweis (`texte.start_hinweis`), «Persönliche Vorbereitung als abgeschlossen melden», Regeln zur Anonymität, Hinweis zum Protokoll | 0.3.0 |
| `#teil-A` … `#teil-G` | Persönliche Vorbereitung: A Person & Funktion, B Gesamtteam, C Zeitstrahl & Retrospektive (mit Karte), D Fachbereich, E Runbooks, F Ausblick GB27, G vertraulich. Die Adresse trägt den sichtbaren Buchstaben | 0.3.0 |
| `#gemeinsam` | «Links und Infos zum Debriefing» (bis 0.2.8 «Gemeinsam»): Unterlagen (Admin und Redaktion fügen hinzu und entfernen), Ablauf 18.12.; Ergebnisse ab 15.12. und Live-Ansicht am 18.12. folgen | 0.2.9 |
| `#admin` | Teilnehmende, Rolle Redaktion, persönliche Links (WhatsApp, Kopieren, bestehenden Link nochmals verschicken, Widerrufen), Frist, Auswertung als JSON, Bilder für das Polaroid | 0.2.6 |
| `#protokoll` | nur Admin: Stand je Person (Link erstmals geöffnet, zuletzt aktiv, Teile mit Namen, «prüfen: …» für seit 0.3.0 nicht geprüfte Teile, abgeschlossen), «Erinnern» per WhatsApp mit den Vorlagen «Erinnerung» und «Hinweis Anpassungen», Ereignisse und Systemmeldungen. Stand nach Kalendertagen: heute / gestern / vorgestern / diese Woche / letzte Woche / vor n Wochen aktiv (Woche Montag–Sonntag, Ortszeit); ab 4 Tagen gelb | 0.2.8 |
| `#texte` | Admin und Redaktion: alle Texte und Listen der Oberfläche bearbeiten | 0.1.2 |

## Teile und Buchstaben (seit 0.3.0)

Die Daten hängen an internen Kennungen, die gleich bleiben. Sichtbar (Navigation, Titel, Adresse, Protokoll):

| intern | sichtbar | Teil |
|---|---|---|
| A, B, C, D | A, B, C, D | Person & Funktion, Gesamtteam, Zeitstrahl & Retrospektive, Fachbereich |
| E | – | Retrospektive bis 0.2.9; seit 0.3.0 in C übernommen |
| F, G, H | E, F, G | Runbooks, Ausblick GB27, vertraulich |

`src/app.js` (`SHOWN`, `FROM_SHOWN`, `ltr()`) und `worker/src/index.js` (`SHOWN`, nur für die Protokollmeldungen).

## Umstellung 0.3.0: alte und neue Fassung

* Antworten tragen ab 0.3.0 `v: 3`. Mit Namen gespeicherte Teile B, C, E (intern F) ohne `v: 3` gelten als
  «geändert – bitte prüfen»: Hinweis in der Schrittleiste und oben im Teil; nach dem nächsten Speichern weg. Das
  Protokoll zeigt sie je Person als «prüfen: …» (Worker: `review` in `GET /api/admin/participants`).
* **Teil B:** Felder `4`, `5`, `6` sind ausgeblendet (`aus`), ihre Antworten bleiben. Neu `4a` Lufträume & Freigaben,
  `4b` Operations, `5a` Sicherheit & Terrain, `5b` Konkurrenz & Race Center. Unter 4a/4b bzw. 5a/5b steht die
  bisherige Bewertung des zusammengefassten Felds als Hinweis; die Bewertung der Landephase (`6`) erscheint in Teil C
  bei der Phase L. Die Auswertung muss alte (4, 5, 6) und neue Felder getrennt führen.
* **Teil C** (`d.eintraege`: Phase, Kategorie, Bereich, Notion-Eintrag `bez`, Zeitpunkt, Text, optional `pos`):
  Beim Öffnen werden alte Markierungen übernommen (grün → «Beibehalten», rot → «Vermeiden», mit `pruefen`) und
  Einträge der bisherigen Retrospektive (Entwurf oder mit Namen) unter «Ganze Fahrt / übergreifend» (`mergedE`).
  Nach dem Speichern oder anonymen Absenden von C wird die namentliche Retrospektive (intern E) gelöscht.
  Kategorien und Bereiche sind die bisherigen Listen der Retrospektive (unter «Texte»).
* **Runbooks:** Einstiegsfrage «genutzt? ja / einzelne / nein», bei «nein»/«einzelne» Gründe und Ergänzung, immer
  «was hätte gefehlt»; bei «nein» ist die Tabelle eingeklappt. Texte unter «Texte → Teil E: Runbooks» (`rb`).
* **Anonym abgeschickt:** bleibt gesperrt (keine Verbindung zur Person). Nur der Browser, mit dem abgeschickt wurde,
  zeigt «geändert – Nachtrag möglich» (Abgabe ohne `sentv`); der Nachtrag ist ein weiterer anonymer Eintrag.
* Hinweistexte: `texte.start_hinweis` (Startseite, bis zur Frist) und `texte.anpassung` (WhatsApp, Protokoll →
  «Erinnern» → «Hinweis Anpassungen»).

## Karte in Teil C

* Trajektorie `data/track-gb26.json`: aus analyze.wicki.aero (Ansicht `5SSK3D2U`), alle 120 s vom Start
  (29.08.2026 01:31 MESZ) bis zur Landung (30.08.2026 18:34 MESZ), 1'233 Punkte als Encoded Polyline (8 KB).
* Phasengrenzen (MESZ, in derselben Datei, frei anpassbar): Startnacht bis Sa 06:30, Sa 29.08. bis 20:00, Nacht bis
  So 05:30, So 30.08. bis 17:00, danach Schlussphase & Landung. Die Bezugspunkte aus Notion werden über ihre Uhrzeit
  («LT» = MESZ) auf die Trajektorie gesetzt; ohne Uhrzeit oder ausserhalb der Fahrt erscheinen sie nur in der Liste.
* Leaflet 1.9.4 liegt in `vendor/leaflet/` (BSD-2-Clause) und wird nur in Teil C geladen. Kartenkacheln von
  OpenStreetMap (tile.openstreetmap.org, Quellenangabe in der Karte): Der Browser der Person lädt sie direkt; an
  unseren Server geht dabei nichts, und anonyme Einträge bleiben ohne IP-Adresse gespeichert.
* OpenStreetMap sperrt Kachelabrufe ohne Referer («Access blocked», Nutzungsrichtlinie). Die Seite sendet sonst
  keinen Referer (`no-referrer` in `index.html`); seit 0.3.1 erhalten nur die Kacheln `referrerPolicy: 'strict-origin'`,
  also den Ursprung `https://gb26debrief.wicki.aero/` ohne Pfad. CARTO-Kacheln gehen nicht mehr ohne API-Schlüssel.
* Klick nahe der Trajektorie (30 px) legt einen Eintrag mit Phase, Zeit und Ort an; Klick auf einen weissen Punkt
  einen Eintrag zum Notion-Eintrag. Eigene Einträge mit Ort erscheinen als Punkt in der Farbe ihrer Kategorie.

## Gestaltung

* Teil C: Kategorie als farbiger Rand je Eintrag (Beibehalten/Kudos grün, Vermeiden rot, Weiter tun blau, Ideen grau). Umschalter (`.seg`) werden nie zusammengequetscht – vor 0.2.7
  rutschte «rot» in schmalen Fenstern (Firefox schon bei üblicher Breite) unter das Feld «Zeitpunkt» und war nicht
  anklickbar.
* Symbole der Teile im Zweiton-Stil (Linie auf versetztem gelbem Feld, aktiver Teil rötlich), in `src/app.js` (`GLYPH`).
* Polaroid: Start, Teile A–G und «Links und Infos» zeigen oben rechts ein Zufallsbild als schräg aufgelegtes Polaroid, das
  über den Kasten darüber und darunter reicht; dort ist rechts Platz freigehalten, damit es keine Schrift verdeckt.
  Das Bild wechselt bei jedem Seitenwechsel (z. B. «weiter» oder Klick auf einen Teil) und sonst alle 2.5 Minuten,
  mit Überblenden und jedes Mal anderem Winkel (2–6°, mindestens 2.5° Unterschied); das nächste Bild ist vorgeladen.
  Auf dem Handy steht es klein neben dem Titel. Bildlegende = Ort und Aufnahmezeit, nur wo Aufnahmedaten vorliegen.
* Bilder liegen in D1 (`images`, Base64, 480 × 480 px) und kommen nur über `GET /api/images/:id` mit gültigem Link;
  im öffentlichen Repository liegen keine Fotos. Verwaltung unter `#admin` (Hochladen mit quadratischem Zuschnitt
  im Browser, Bildlegende, Entfernen; eine mitgewählte `bildlegenden.json` setzt Kennung, Reihenfolge und Legende).
  Erstbestand: 40 GB26-Bilder aus der Diashow «GB26 Epilogium FINAL» (Dropbox `047 …\03_Illustrationen\Polaroid_480`).
* Meldungen stehen in der Seite (bei den Teilen über den Knöpfen, im Texteditor in der Leiste). Bestätigungen
  verschwinden nach 2 Sekunden; die Änderung selbst steht im Protokoll. Warnungen und Fehler bleiben stehen und sind
  kopierbar; Fehler stehen zusätzlich im Protokoll.

## Protokoll

* Tabelle `events`: `teilnahme` = Link erstmals geöffnet, Seite geöffnet (höchstens alle 30 Minuten je Person),
  Teil mit Namen gespeichert, Teil G (vertraulich) gespeichert, Abschluss gemeldet/zurückgenommen; `system` = Texte gespeichert
  (mit geänderten Abschnitten), Unterlagen, Bilder, Personen, Links, Redaktion, Frist – jeweils mit Name;
  `fehler` = Fehlermeldungen der Oberfläche mit Name (`POST /api/log`; gleiche Meldung höchstens einmal pro Minute,
  bei fehlender Verbindung später nachgereicht; Fehler beim anonymen Absenden werden nicht gemeldet).
* Tabelle `seen`: erster und letzter Seitenaufruf je Person.
* **Anonymes Absenden wird nicht protokolliert**, auch nicht ohne Teil. Das Löschen der namentlichen Fassung beim
  anonymen Absenden ebenfalls nicht.
* API: `GET /api/admin/events?before=<id>` (Admin), Teilnehmerliste mit `first_seen`, `last_seen`.

## Rollen

| Rolle | `participants.is_admin` | darf |
|---|---|---|
| Admin | 1 | alles: Teilnehmende, Links, Frist, Auswertung (auch Teil G, vertraulich), Unterlagen, Texte |
| Redaktion | 2 | persönliche Vorbereitung wie alle, dazu `#texte` (alle Texte, Listen, Ablauf) und Unterlagen unter «Links und Infos zum Debriefing» (`POST /api/docs`, `DELETE /api/docs/:id`); keine Antworten, keine Links, keine Admin-Seite |
| Teilnehmende | 0 | eigene persönliche Vorbereitung, «Links und Infos zum Debriefing» |

Die Redaktion vergibt und entzieht der Admin in der Teilnehmerliste («Redaktion geben»). Die Admin-Rolle lässt sich
dort nicht ändern.

## Texte und Listen

* Standard: `src/content.js` (`GB26_DEFAULT`). Unter `#texte` bearbeitet der Admin Texte, WhatsApp-Vorlage,
  Titel und Beschreibung der Teile A–G, Funktionen, Themenfelder, Phasen, Bezugspunkte, Fragenblöcke mit Fragen,
  Kategorien, Bereiche, Runbooks, Fragen G und H, Ablauf. Platzhalter: `{vorname}`, `{frist}`, `{link}`.
* Gespeichert werden nur die Abweichungen vom Standard, in D1 `settings` (`k = 'content'`); sie gelten sofort für
  alle. «Alles auf Standard» und Speichern löscht den Eintrag. Export/Import als JSON.
* Zwei Personen können gleichzeitig bearbeiten: `settings` `k = 'content_meta'` hält Stand, Name und Zeit der
  letzten Speicherung. Wer auf einem älteren Stand speichert, erhält 409; die App überträgt die eigenen Änderungen
  auf den neueren Stand (je Abschnitt, bei gleichem Abschnitt gilt die eigene Fassung) und lässt nochmals speichern.
* Antworten hängen an der Kennung (`id`) eines Eintrags, nicht am Wortlaut. Einträge mit möglichen Antworten
  werden ausgeblendet (`aus: true`) statt gelöscht; die Antworten bleiben erhalten. Leere Einträge erscheinen
  nicht. Bezugspunkte und Ablauf lassen sich entfernen (keine Antworten daran).
* API: `GET /api/texts` (Teilnehmende; Admin und Redaktion erhalten zusätzlich `meta`),
  `PUT /api/texts {content, base}` (Admin und Redaktion; `null` = Standard, max. 256 KB).

## Zugang

* Der persönliche Link hat die Form `https://gb26debrief.wicki.aero/#t=<Token>`. Der Teil nach `#` wird nicht an
  den Server übertragen; die App speichert das Token im Browser und schickt es nur an die eigene API.
* Geprüft wird der Zugang über den SHA-256-Wert des Tokens (`participants.token_hash`). Ein neuer Link ersetzt den
  bisherigen, «Widerrufen» sperrt ihn und löscht den hinterlegten Link.
* Ab 0.2.6 steht das Token zusätzlich im Klartext in Tabelle `links`, damit der Admin einen bestehenden Link mit
  «Link kopieren» nochmals verschicken kann, ohne einen neuen zu erzeugen (`GET /api/admin/participants/:id/link`,
  nur Admin, jeder Abruf als `system` im Protokoll). Neue Links werden beim Erstellen hinterlegt, ältere beim
  nächsten Öffnen durch die Person (`GET /api/me`).
* Öffnet jemand, der als Admin oder Redaktion angemeldet ist, im selben Browser einen fremden Link, fragt die App
  zuerst («Als Admin bleiben» / «Link übernehmen»). Der Browser merkt sich nur einen Link; ohne Rückfrage war man
  danach nicht mehr Admin (0.2.7).
* Folge: Wer den Link einer Person hat, ist in der App diese Person – also auch der Admin. Auf die Anonymität hat
  das keinen Einfluss: `anon` enthält keine Personenkennung, der Link führt nicht zu anonymen Einträgen.

## Anonymität (Konzept Kap. 7.5)

| Daten | Tabelle | Bezug zur Person | sichtbar für |
|---|---|---|---|
| Teile A–G mit Namen | `named` | ja (Datum ohne Uhrzeit) | Admin (Auswertung) |
| Teile B–F anonym (intern B–G) | `anon` | **nein**: keine Personenkennung, kein Zeitstempel, keine IP, zufällige Kennung, `WITHOUT ROWID` | Admin erst nach der Frist |
| Teil G vertraulich (intern H) | `confidential` | ja, getrennt von B–F | nur Admin |
| Abgeschlossen ja/nein | `participants.done` | ja, ohne Zeit | Admin |
| Protokoll | `events`, `seen` | ja, mit Zeit – ohne anonymes Absenden | Admin |
| Persönliche Links | `links` | ja (Zugang der Person) | Admin, Abruf protokolliert |

* Worker-Logs ausgeschaltet (`[observability] enabled = false`); der Worker schreibt keine Anfragedaten.
* Anonym abgeschickte Teile sind nicht mehr änderbar; der Entwurf bleibt bis zum Absenden im Browser.
* Grenze: Wer Zugriff auf das Cloudflare-Konto hat, kann Code und Speicherung ändern oder den Eingang direkt in
  D1 beobachten. Jede Code-Änderung ist in diesem Repository nachvollziehbar.

## Einrichtung

`SETUP.md`. Deploy des Workers über GitHub Actions (`.github/workflows/deploy-worker.yml`) bei jeder Änderung
unter `worker/`; Schema `worker/schema.sql` wird jedes Mal nachgezogen (wiederholbar).

## Lizenz

Source-available, Nutzung nur mit Zustimmung — siehe `LICENSE`.

## Pre-Read (ab 0.4.0)

Seite `#preread`: Pre-Read und Traktandenliste als gemeinsames Arbeitspapier.

- Abschnitte liegen in der Tabelle `wiki` (D1), nicht im öffentlichen Repository.
- Alle Eingeladenen können Abschnitte bearbeiten, einfügen und kommentieren. Jede Fassung steht mit Namen und Zeitpunkt
  in `wiki_hist`; «Änderungen» zeigt den wortweisen Vergleich mit der vorherigen Fassung. Entfernen kann nur der Admin
  (der Abschnitt wird ausgeblendet, nicht gelöscht).
- Gleichzeitiges Bearbeiten: gespeichert wird nur auf der Fassung, die man geöffnet hat; sonst kommt ein Hinweis (409).
- Bis zur Freigabe durch den Admin (Einstellung `wiki_open`) sehen nur Admin und Redaktion das Pre-Read.
- «Drucken / als PDF speichern» nutzt den Druckdialog des Browsers (A4), ohne Kopfzeile, Knöpfe und Kommentarfelder.
- Auszeichnung im Text: `### Zwischentitel`, `- Aufzählung`, `**fett**`, Tabellenzeilen `| a | b |`.
- Inhalte aus Teil G (vertraulich) gehören nicht ins Pre-Read.

## Team 2027 (ab 0.4.2)

Seite `#team27`: offene Übersicht, wer beim GB27 dabei ist. Jede Person trägt selbst ein (dabei, Verfügbarkeit 09.–18.09.2027,
Trainingsfahrten, Funktion), ohne Begründung; die Tabelle `team27` ist für alle Eingeladenen sichtbar. Teil G bleibt
vertraulich; vorbefüllt (`src = 'pre'`) wurde auf Wunsch des Admins einzig ein dort gegebenes «ja». «Wen und was wir suchen»
ist der Pre-Read-Abschnitt `s17`. Die Startseite weist auf Team 2027 und, nach der Freigabe, auf das Pre-Read hin.

## Live-Abstimmung (ab 0.5.0)

- **Handy:** `#live=<Code>` – der Link steckt im QR-Code der Beamer-Ansicht und braucht keinen persönlichen Link. Einmal den
  Namen wählen (bleibt im Browser gespeichert), dann erscheint jede geöffnete Frage von selbst. Punkte werden mit + und −
  verteilt und sofort gespeichert; ändern geht, solange die Frage offen ist.
- **Admin:** `#abstimmung` (Fragen erfassen, öffnen, schliessen, zurücksetzen, neuer Code) und `#beamer` (Frage, Balken,
  QR-Code, Zahl der Abstimmenden; Abruf alle 2 Sekunden). Es ist immer nur eine Frage offen.
- **Daten:** `polls` und `votes` (je Person und Frage eine Zeile, damit niemand doppelt zählt). Die API gibt nur Summen und
  die Zahl der Abstimmenden heraus, auch an den Admin. Wer den Code hat, kann einen Namen aus der Teamliste wählen – der Code
  ist der einzige Schutz; «neuer Code» macht den alten ungültig. Zur Auswahl stehen alle mit gültigem Link, die sich in
  Teil A nicht abgemeldet haben (ab 0.5.1).
- QR-Code: `vendor/qrcode` (qrcode-generator 1.4.4, MIT).

## Präsentation und Parkplatz (ab 0.6.0)

`#beamer` führt als Präsentation durch das Debriefing. Die Folien stehen in `src/content.js` (`folien`): Ablauf, Zeitstrahl,
Text, Abschnitt des Pre-Reads (`wiki`, zeigt immer die aktuelle Fassung), Abstimmung (`poll`) und Parkplatz. Oben stehen
Uhrzeit und Restzeit bis zum Soll-Ende der Folie, rechts immer QR-Code und Parkplatz. Bedienung mit den Pfeiltasten.
Parkplatz (Tabelle `parking`): Themen trägt die Moderation am Beamer ein oder jede Person vom Handy (mit Namen); Antippen
am Beamer markiert ein Thema als erledigt. Seit 0.6.1 steht der Parkplatz auch oben im Pre-Read (`#preread`), dort tragen alle
Eingeladenen schon vor dem Debriefing ein. Wer trotz Abmeldung abstimmt (online), steht in der Einstellung `live_include`.

Seit 0.6.2 heisst die Seite `#team27` in der Oberfläche «Team GB27», und die Zeitstrahl-Folie zeigt die Trajektorie auf der Karte
mit den nummerierten Bezugspunkten.

Seit 0.6.3 lassen sich die Folien unter «Texte» → «Präsentation am Debriefing: Folien» bearbeiten (Zeiten, Überzeile, Titel, Text,
Inhalt, Reihenfolge, ausblenden, neue Folien). Gespeichert wird wie bei den übrigen Texten in `settings.content` (Schlüssel `folien`).

## Regie, Ideen und neue Präsentation (ab 0.7.0)

- `#regie` (Admin und Redaktion): Folien bearbeiten, während `#beamer` auf einem anderen Bildschirm läuft. Speichern schreibt
  wie «Texte» in `settings.content`; die Präsentation prüft alle 2 Sekunden die Fassung (`cv`) und lädt neu. «Zeigen» setzt die
  aktuelle Folie (`settings.beam`: Index, Kennung `sid`, Titel); alle offenen Präsentationen folgen.
- Präsentation, Abstimmungen, Parkplatz und Ideen (`/api/admin/live/*`) stehen auch der Redaktion offen.
- Folien: Polaroid aus dem Bildbestand; unten rechts Symbole für Parkplatz (Taste P), Ideen zur Folie (Taste I) und QR-Code;
  Esc schliesst. Folienart `extern` und die Felder `url`/`urlt` zeigen einen Link-Knopf (neuer Tab) für Beiträge auf fremden Websites.
- Ideen und Inputs je Folie: Tabelle `ideas` (`sid`, Titel, Text, von); Eingabe am Beamer oder vom Handy (zur gerade gezeigten
  Folie). Folienart `ideen` zeigt alle gesammelt.
- Der Folienvorschlag in `src/content.js` folgt dem Muster Erkenntnis – Frage – Vorschlag je Thema.

Seit 0.7.2 steht der QR-Code auf jeder Folie fest unten rechts (Antippen zeigt ihn gross); Parkplatz und Ideen stehen links daneben.
