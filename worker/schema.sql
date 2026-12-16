-- gb26debrief.wicki.aero – Datenbank D1 «gb26debrief». Wiederholbar (IF NOT EXISTS).
-- Anonymität: Tabelle «anon» enthält keine Personenkennung, keinen Zeitstempel und keine fortlaufende Nummer
-- (zufällige Kennung, WITHOUT ROWID). Teil H («confidential») ist von den Teilen B–G getrennt.

CREATE TABLE IF NOT EXISTS participants (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  funktion   TEXT NOT NULL DEFAULT '',
  team       TEXT NOT NULL DEFAULT '',
  is_admin   INTEGER NOT NULL DEFAULT 0,
  token_hash TEXT UNIQUE,
  link_state TEXT NOT NULL DEFAULT 'neu',
  done       INTEGER NOT NULL DEFAULT 0,
  sort       INTEGER NOT NULL DEFAULT 0
);

-- Namentliche Teile A–G: je Person und Teil eine Zeile; Datum ohne Uhrzeit
CREATE TABLE IF NOT EXISTS named (
  participant_id TEXT NOT NULL,
  part           TEXT NOT NULL,
  data           TEXT NOT NULL,
  updated        TEXT NOT NULL,
  PRIMARY KEY (participant_id, part)
);

-- Anonyme Einträge Teile B–G
CREATE TABLE IF NOT EXISTS anon (
  id       TEXT PRIMARY KEY,
  part     TEXT NOT NULL,
  funktion TEXT,
  data     TEXT NOT NULL
) WITHOUT ROWID;

-- Teil H, vertraulich, nur Admin
CREATE TABLE IF NOT EXISTS confidential (
  participant_id TEXT PRIMARY KEY,
  data           TEXT NOT NULL,
  updated        TEXT NOT NULL
);

-- Gemeinsamer Bereich: Unterlagen
CREATE TABLE IF NOT EXISTS docs (
  id      TEXT PRIMARY KEY,
  title   TEXT NOT NULL,
  url     TEXT NOT NULL DEFAULT '',
  body    TEXT NOT NULL DEFAULT '',
  sort    INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

INSERT OR IGNORE INTO settings (k, v) VALUES ('deadline', '2026-12-09T22:59:59Z');

-- Bilder für das Polaroid (nur über die API mit gültigem Link abrufbar; Base64)
CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  sort INTEGER NOT NULL DEFAULT 0,
  cap TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL DEFAULT 'image/jpeg',
  data TEXT NOT NULL,
  created TEXT NOT NULL
);

-- Protokoll: Aktivität (Seite geöffnet, Teile mit Namen, Teil H, Abschlussmeldung) und Systemänderungen.
-- Anonymes Absenden wird nicht protokolliert.
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  pid TEXT,
  name TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_at ON events (at);

-- Erster und letzter Seitenaufruf je Person
CREATE TABLE IF NOT EXISTS seen (
  participant_id TEXT PRIMARY KEY,
  first TEXT NOT NULL,
  last TEXT NOT NULL,
  logged TEXT NOT NULL
);

-- Persönliche Links im Klartext (ab 0.2.6), damit der Admin einen bestehenden Link nochmals verschicken kann.
-- Geprüft wird der Zugang weiterhin über participants.token_hash. Abruf nur durch den Admin, jeder Abruf im Protokoll.
CREATE TABLE IF NOT EXISTS links (
  participant_id TEXT PRIMARY KEY,
  token          TEXT NOT NULL
);

-- Pre-Read (ab 0.4.0): gemeinsam bearbeitbare Abschnitte. Jede Fassung steht mit Namen in wiki_hist; Kommentare in wiki_notes.
CREATE TABLE IF NOT EXISTS wiki (
  id    TEXT PRIMARY KEY,
  sort  REAL NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  body  TEXT NOT NULL DEFAULT '',
  rev   INTEGER NOT NULL DEFAULT 1,
  by    TEXT NOT NULL DEFAULT '',
  at    TEXT NOT NULL,
  gone  INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS wiki_hist (
  sid   TEXT NOT NULL,
  rev   INTEGER NOT NULL,
  title TEXT NOT NULL,
  body  TEXT NOT NULL,
  by    TEXT NOT NULL,
  at    TEXT NOT NULL,
  PRIMARY KEY (sid, rev)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS wiki_notes (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  sid  TEXT NOT NULL,
  by   TEXT NOT NULL,
  pid  TEXT,
  at   TEXT NOT NULL,
  text TEXT NOT NULL
);

-- Team 2027 (ab 0.4.2): offene Übersicht, von den Personen selbst eingetragen (src 'self') oder vorbefüllt (src 'pre')
CREATE TABLE IF NOT EXISTS team27 (
  participant_id TEXT PRIMARY KEY,
  data    TEXT NOT NULL,
  updated TEXT NOT NULL,
  src     TEXT NOT NULL DEFAULT 'self'
);

-- Live-Abstimmung (ab 0.5.0): Fragen und je Person eine Stimmabgabe pro Frage. Die API gibt nur Summen heraus.
CREATE TABLE IF NOT EXISTS polls (
  id     TEXT PRIMARY KEY,
  sort   REAL NOT NULL DEFAULT 0,
  title  TEXT NOT NULL,
  opts   TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 3,
  state  TEXT NOT NULL DEFAULT 'neu'
);
CREATE TABLE IF NOT EXISTS votes (
  poll_id        TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  data           TEXT NOT NULL,
  PRIMARY KEY (poll_id, participant_id)
) WITHOUT ROWID;

-- Parkplatz (ab 0.6.0): Themen, die am Debriefing keinen Platz haben; von der Moderation oder vom Handy
CREATE TABLE IF NOT EXISTS parking (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  by   TEXT NOT NULL DEFAULT '',
  at   TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0
);

-- Ideen und Inputs je Folie der Präsentation (ab 0.7.0): von der Moderation oder vom Handy; sid = Kennung der Folie, st = ihr Titel
CREATE TABLE IF NOT EXISTS ideas (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  sid  TEXT NOT NULL DEFAULT '',
  st   TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  by   TEXT NOT NULL DEFAULT '',
  at   TEXT NOT NULL
);
