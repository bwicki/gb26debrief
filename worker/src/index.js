// gb26debrief.wicki.aero – API (Cloudflare Worker + D1)
// Zugang nur mit persönlichem Link: zufälliges Token, geprüft über den SHA-256-Wert (participants.token_hash).
// Damit der Admin einen bestehenden Link nochmals verschicken kann, steht das Token zusätzlich in Tabelle «links»
// (beim Erstellen; bei älteren Links beim nächsten Öffnen durch die Person). Nur der Admin kann es abrufen; jeder
// Abruf steht im Protokoll.
// Anonymität: Einträge in «anon» werden ohne Personenkennung, ohne Zeitstempel und ohne IP gespeichert; der Worker
// schreibt keine Anfragedaten in Logs (Observability in wrangler.toml ausgeschaltet). Anonyme Einträge gibt die API
// erst nach der Frist heraus, auch an den Admin. Das Protokoll (Tabelle «events») hält fest, wann jemand die Seite
// öffnet und Teile mit Namen speichert – anonymes Absenden wird bewusst nicht protokolliert.

const VERSION = '0.8.0';
const PARTS_NAMED = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const PARTS_ANON = ['B', 'C', 'D', 'E', 'F', 'G'];
// Seit 0.3.0 sichtbar A–G: die Retrospektive (intern E) ist Teil von C; intern F, G, H heissen sichtbar E, F, G
const SHOWN = { F: 'E', G: 'F', H: 'G' };
const DATA_V = 3;   // Fassung der Antworten seit der Umstellung 0.3.0
const MAX_DATA = 64 * 1024;
const MAX_CONTENT = 256 * 1024;
const MAX_IMAGE_B64 = 1400 * 1024;   // Bild als Base64 (D1-Zeile höchstens 2 MB)
const VISIT_GAP_MS = 30 * 60 * 1000;   // Seitenaufrufe derselben Person höchstens alle 30 Minuten protokollieren

class HttpError extends Error { constructor(status, code, message) { super(message || code); this.status = status; this.code = code; } }
const bad = (code, msg) => new HttpError(400, code, msg);

export default {
  async fetch(req, env) {
    const cors = corsHeaders(env, req.headers.get('Origin') || '');
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try { res = await route(req, env, new URL(req.url)); }
    catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      res = json({ ok: false, error: e instanceof HttpError ? e.code : 'server', message: e instanceof HttpError ? e.message : 'Interner Fehler' }, status);
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  }
};

function corsHeaders(env, origin) {
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const h = { 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
  if (allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}
function json(obj, status = 200) { return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }); }
const today = () => new Date().toISOString().slice(0, 10);
async function body(req) { try { return await req.json(); } catch { throw bad('json', 'Ungültige Anfrage (JSON erwartet)'); } }

// ---------- Kryptografie ----------
const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
function rand(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; }
const newId = () => b64u(rand(12));
const newToken = () => b64u(rand(32));
async function sha256(s) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(s))); }

// ---------- Prüfungen ----------
function text(s, max, code) { const t = String(s == null ? '' : s).trim(); if (t.length > max) throw bad(code, `${code}: höchstens ${max} Zeichen`); return t; }
function data(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw bad('data', 'Daten fehlen');
  const s = JSON.stringify(d);
  if (s.length > MAX_DATA) throw bad('data', 'Eingabe zu umfangreich');
  return s;
}
function partOf(p, list) { const x = String(p || '').toUpperCase(); if (!list.includes(x)) throw bad('part', 'Unbekannter Teil'); return x; }

// ---------- Zugang ----------
const bearer = req => ((req.headers.get('Authorization') || '').match(/^Bearer ([A-Za-z0-9_-]{20,100})$/) || [])[1] || null;
async function who(req, env) {
  const t = bearer(req);
  if (!t) throw new HttpError(401, 'auth', 'Kein gültiger Zugang – bitte den persönlichen Link aus der Einladung öffnen');
  const p = await env.DB.prepare('SELECT id, name, funktion, team, is_admin, done FROM participants WHERE token_hash = ? AND link_state = ?')
    .bind(await sha256(t), 'aktiv').first();
  if (!p) throw new HttpError(401, 'auth', 'Dieser Link ist nicht (mehr) gültig – bitte bei Balthasar Wicki einen neuen anfordern');
  return p;
}
// Rollen (Spalte is_admin): 1 = Admin, 2 = Redaktion (Texte und Ablauf bearbeiten, keine Antworten, keine Links), 0 = Teilnehmende
const ROLE = { 0: 'teilnehmer', 1: 'admin', 2: 'redaktion' };
async function admin(req, env) { const p = await who(req, env); if (p.is_admin !== 1) throw new HttpError(403, 'admin', 'Nur für den Admin'); return p; }
async function editor(req, env) { const p = await who(req, env); if (p.is_admin !== 1 && p.is_admin !== 2) throw new HttpError(403, 'redaktion', 'Nur für Admin und Redaktion'); return p; }
const zurich = iso => new Date(iso).toLocaleString('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

async function setting(env, k) { const r = await env.DB.prepare('SELECT v FROM settings WHERE k = ?').bind(k).first(); return r ? r.v : null; }
async function isOpen(env) { const d = await setting(env, 'deadline'); return !d || Date.now() <= Date.parse(d); }
async function requireOpen(env) { if (!(await isOpen(env))) throw new HttpError(409, 'closed', 'Die Frist für die persönliche Vorbereitung ist abgelaufen'); }

// ---------- Protokoll ----------
// kind: 'teilnahme' (Aktivität einer Person), 'system' (Änderungen durch Admin und Redaktion), 'fehler' (Fehlermeldung der Oberfläche)
async function logEvent(env, kind, p, txt) {
  await env.DB.prepare('INSERT INTO events (at, kind, pid, name, text) VALUES (?, ?, ?, ?, ?)')
    .bind(new Date().toISOString(), kind, p ? p.id : null, p ? p.name : '', String(txt).slice(0, 500)).run();
}
async function seen(env, me) {
  const now = new Date().toISOString();
  const s = await env.DB.prepare('SELECT first, logged FROM seen WHERE participant_id = ?').bind(me.id).first();
  let log = null;
  if (!s) log = 'Link erstmals geöffnet';
  else if (Date.now() - Date.parse(s.logged) > VISIT_GAP_MS) log = 'Seite geöffnet';
  await env.DB.prepare('INSERT INTO seen (participant_id, first, last, logged) VALUES (?, ?, ?, ?) ON CONFLICT(participant_id) DO UPDATE SET last = excluded.last, logged = CASE WHEN ? THEN excluded.logged ELSE seen.logged END')
    .bind(me.id, now, now, now, log ? 1 : 0).run();
  if (log && me.is_admin !== 1) await logEvent(env, 'teilnahme', me, log);
}

// ---------- Bilder (nur mit gültigem Link abrufbar) ----------
function b64bytes(s) { const bin = atob(s); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; }
async function addImage(env, b) {
  const d = String(b.data || '').replace(/^data:[^,]*,/, '');
  if (!d || !/^[A-Za-z0-9+/=]+$/.test(d)) throw bad('image', 'Bilddaten fehlen');
  if (d.length > MAX_IMAGE_B64) throw bad('image', 'Bild zu gross');
  const mime = ['image/jpeg', 'image/png', 'image/webp'].includes(b.mime) ? b.mime : 'image/jpeg';
  const id = b.id && /^[A-Za-z0-9_-]{3,40}$/.test(b.id) ? b.id : newId();
  await env.DB.prepare('INSERT INTO images (id, sort, cap, mime, data, created) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET cap = excluded.cap, mime = excluded.mime, data = excluded.data, created = excluded.created')
    .bind(id, Number(b.sort) || 0, text(b.cap, 200, 'Bildlegende'), mime, d, new Date().toISOString()).run();
  return id;
}

async function addDoc(env, b) {
  const title = text(b.title, 200, 'Titel'); if (!title) throw bad('title', 'Titel fehlt');
  const u = text(b.url, 1000, 'Link'); if (u && !/^https:\/\//.test(u)) throw bad('url', 'Link muss mit https:// beginnen');
  const id = newId();
  await env.DB.prepare('INSERT INTO docs (id, title, url, body, sort, created) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, title, u, text(b.body, 20000, 'Text'), Number(b.sort) || 0, today()).run();
  return id;
}

// ---------- Live-Abstimmung (ab 0.5.0) ----------
// Teamliste: je Name ein Eintrag (der Admin hat zwei Zugänge)
async function teamList(env) {
  const all = (await env.DB.prepare("SELECT id, name, funktion, team, is_admin FROM participants WHERE link_state = 'aktiv' ORDER BY sort, name").all()).results;
  const canon = {};
  for (const x of all) if (!canon[x.name] || canon[x.name].is_admin === 1) canon[x.name] = x;
  return Object.values(canon);
}
// Für die Abstimmung zählt, wer sich in Teil A nicht abgemeldet hat (Teilnahme «nein»)
async function liveTeam(env) {
  const out = new Set((await env.DB.prepare("SELECT participant_id FROM named WHERE part = 'A' AND json_extract(data, '$.teilnahme') = 'nein'").all()).results.map(x => x.participant_id));
  for (const id of JSON.parse(await setting(env, 'live_include') || '[]')) out.delete(id);   // trotz Abmeldung dabei (z. B. online)
  return (await teamList(env)).filter(x => !out.has(x.id));
}
const pollOut = r => ({ id: r.id, title: r.title, opts: JSON.parse(r.opts), points: r.points, state: r.state });
async function pollSums(env, poll) {
  const sums = {}; let voters = 0;
  for (const v of (await env.DB.prepare('SELECT data FROM votes WHERE poll_id = ?').bind(poll.id).all()).results) {
    voters++; const d = JSON.parse(v.data); for (const k of Object.keys(d)) sums[k] = (sums[k] || 0) + d[k];
  }
  return { sums, voters };
}
function pollInput(b) {
  const title = text(b.title, 300, 'Frage'); if (!title) throw bad('title', 'Frage fehlt');
  const opts = (Array.isArray(b.opts) ? b.opts : []).map(o => ({ id: /^[A-Za-z0-9_-]{1,20}$/.test(String(o.id || '')) ? String(o.id) : newId().slice(0, 8), t: text(o.t, 200, 'Antwort') })).filter(o => o.t);
  if (opts.length < 2 || opts.length > 12) throw bad('opts', 'Es braucht 2 bis 12 Antworten');
  return { title, opts: JSON.stringify(opts), points: Math.min(5, Math.max(1, Number(b.points) || 3)) };
}

// ---------- Routen ----------
async function route(req, env, url) {
  const p = url.pathname.replace(/\/+$/, '');
  const M = req.method;
  const seg = p.split('/').filter(Boolean); // ['api', ...]
  if (seg[0] !== 'api') throw new HttpError(404, 'notfound', 'Nicht gefunden');

  if (p === '/api/health' && M === 'GET') return json({ ok: true, version: VERSION });

  // ----- Live-Abstimmung: Zugang über den Code aus dem QR-Code (kein persönlicher Link nötig). Gespeichert wird je Person
  // und Frage eine Stimmabgabe (damit niemand doppelt zählt); herausgegeben werden nur Summen und die Zahl der Abstimmenden.
  if (seg[1] === 'live') {
    const code = url.searchParams.get('code') || '';
    const cur = await setting(env, 'live_code');
    if (!cur || code !== cur) throw new HttpError(403, 'code', 'Dieser Abstimmungs-Code ist nicht (mehr) gültig – bitte den QR-Code auf dem Beamer neu scannen.');
    const open = await env.DB.prepare("SELECT * FROM polls WHERE state = 'offen' ORDER BY sort LIMIT 1").first();
    if (p === '/api/live' && M === 'GET') {
      const pid = url.searchParams.get('pid') || '';
      let mine = null;
      if (open && pid) { const v = await env.DB.prepare('SELECT data FROM votes WHERE poll_id = ? AND participant_id = ?').bind(open.id, pid).first(); mine = v ? JSON.parse(v.data) : null; }
      return json({ ok: true, people: url.searchParams.get('people') ? (await liveTeam(env)).map(x => ({ id: x.id, name: x.name })) : undefined, poll: open ? pollOut(open) : null, mine, slide: (JSON.parse(await setting(env, 'beam') || 'null') || {}).t || '' });
    }
    if (p === '/api/live/idea' && M === 'POST') {       // Idee oder Input vom Handy zur Folie, die gerade gezeigt wird
      const b = await body(req), person = (await liveTeam(env)).find(x => x.id === b.pid);
      if (!person) throw bad('pid', 'Bitte zuerst den Namen wählen');
      const t = text(b.text, 400, 'Idee'); if (!t) throw bad('text', 'Text fehlt');
      const bm = JSON.parse(await setting(env, 'beam') || 'null') || {};
      await env.DB.prepare('INSERT INTO ideas (sid, st, text, by, at) VALUES (?, ?, ?, ?, ?)').bind(bm.sid || '', bm.t || '', t, person.name, new Date().toISOString()).run();
      return json({ ok: true });
    }
    if (p === '/api/live/park' && M === 'POST') {       // Thema vom Handy auf den Parkplatz
      const b = await body(req), person = (await liveTeam(env)).find(x => x.id === b.pid);
      if (!person) throw bad('pid', 'Bitte zuerst den Namen wählen');
      const t = text(b.text, 300, 'Thema'); if (!t) throw bad('text', 'Thema fehlt');
      await env.DB.prepare('INSERT INTO parking (text, by, at) VALUES (?, ?, ?)').bind(t, person.name, new Date().toISOString()).run();
      return json({ ok: true });
    }
    if (p === '/api/live/vote' && M === 'POST') {
      const b = await body(req);
      if (!open || b.poll !== open.id) throw new HttpError(409, 'closed', 'Diese Frage ist nicht mehr offen.');
      const person = (await liveTeam(env)).find(x => x.id === b.pid);
      if (!person) throw bad('pid', 'Bitte zuerst den Namen wählen');
      const ids = JSON.parse(open.opts).map(o => o.id), d = {}; let sum = 0;
      for (const k of Object.keys(b.data || {})) { const n = Math.floor(Number(b.data[k])); if (!ids.includes(k) || !(n > 0)) continue; d[k] = n; sum += n; }
      if (sum > open.points) throw bad('points', `Höchstens ${open.points} Punkte`);
      await env.DB.prepare('INSERT INTO votes (poll_id, participant_id, data) VALUES (?, ?, ?) ON CONFLICT(poll_id, participant_id) DO UPDATE SET data = excluded.data').bind(open.id, person.id, JSON.stringify(d)).run();
      return json({ ok: true });
    }
  }

  // ----- Teilnehmende -----
  if (p === '/api/me' && M === 'GET') {
    const me = await who(req, env);
    await seen(env, me);
    // Link hinterlegen, falls er vor 0.2.6 erstellt wurde (für «Link kopieren» beim Admin); schreibt nur bei Abweichung
    await env.DB.prepare('INSERT INTO links (participant_id, token) VALUES (?, ?) ON CONFLICT(participant_id) DO UPDATE SET token = excluded.token WHERE links.token <> excluded.token')
      .bind(me.id, bearer(req)).run();
    const named = {};
    const rows = await env.DB.prepare('SELECT part, data, updated FROM named WHERE participant_id = ?').bind(me.id).all();
    for (const r of rows.results) named[r.part] = { data: JSON.parse(r.data), updated: r.updated };
    const c = await env.DB.prepare('SELECT data, updated FROM confidential WHERE participant_id = ?').bind(me.id).first();
    return json({ ok: true, version: VERSION, me: { id: me.id, name: me.name, funktion: me.funktion, team: me.team, admin: me.is_admin === 1, editor: me.is_admin === 1 || me.is_admin === 2, done: !!me.done },
      deadline: await setting(env, 'deadline'), open: await isOpen(env), wiki_open: (await setting(env, 'wiki_open')) === '1', named, confidential: c ? { data: JSON.parse(c.data), updated: c.updated } : null });
  }
  if (seg[1] === 'named' && seg.length === 3) {
    const me = await who(req, env);
    const part = partOf(seg[2], PARTS_NAMED);
    await requireOpen(env);
    if (M === 'PUT') {
      const d = data((await body(req)).data);
      await env.DB.prepare('INSERT INTO named (participant_id, part, data, updated) VALUES (?, ?, ?, ?) ON CONFLICT(participant_id, part) DO UPDATE SET data = excluded.data, updated = excluded.updated')
        .bind(me.id, part, d, today()).run();
      await logEvent(env, 'teilnahme', me, `Teil ${SHOWN[part] || part} mit Namen gespeichert`);
      return json({ ok: true, updated: today() });
    }
    if (M === 'DELETE') { await env.DB.prepare('DELETE FROM named WHERE participant_id = ? AND part = ?').bind(me.id, part).run(); return json({ ok: true }); }
  }
  if (p === '/api/anon' && M === 'POST') {
    await who(req, env);                       // nur Eingeladene dürfen absenden – die Person wird nicht gespeichert
    await requireOpen(env);
    const b = await body(req);
    const part = partOf(b.part, PARTS_ANON);
    const funktion = b.funktion ? text(b.funktion, 200, 'Funktion') : null;
    await env.DB.prepare('INSERT INTO anon (id, part, funktion, data) VALUES (?, ?, ?, ?)').bind(newId(), part, funktion, data(b.data)).run();
    return json({ ok: true });
  }
  if (p === '/api/confidential' && M === 'PUT') {
    const me = await who(req, env);
    await requireOpen(env);
    const d = data((await body(req)).data);
    await env.DB.prepare('INSERT INTO confidential (participant_id, data, updated) VALUES (?, ?, ?) ON CONFLICT(participant_id) DO UPDATE SET data = excluded.data, updated = excluded.updated')
      .bind(me.id, d, today()).run();
    await logEvent(env, 'teilnahme', me, 'Teil G (vertraulich) gespeichert');
    return json({ ok: true, updated: today() });
  }
  if (p === '/api/done' && M === 'POST') {
    const me = await who(req, env);
    const b = await body(req);
    await env.DB.prepare('UPDATE participants SET done = ? WHERE id = ?').bind(b.done ? 1 : 0, me.id).run();
    await logEvent(env, 'teilnahme', me, b.done ? 'Persönliche Vorbereitung als abgeschlossen gemeldet' : 'Abschlussmeldung zurückgenommen');
    return json({ ok: true, done: !!b.done });
  }
  if (p === '/api/texts' && M === 'GET') {
    const me = await who(req, env);
    const v = await setting(env, 'content');
    const meta = (me.is_admin === 1 || me.is_admin === 2) ? JSON.parse(await setting(env, 'content_meta') || 'null') : undefined;
    return json({ ok: true, content: v ? JSON.parse(v) : null, meta });
  }
  if ((p === '/api/texts' || p === '/api/admin/texts') && M === 'PUT') {
    // Texte und Listen der Oberfläche (Abweichungen von src/content.js); null = zurück auf Standard.
    // base = Stand, auf dem die Bearbeitung beruht; hat inzwischen jemand anders gespeichert, kommt 409 zurück.
    const me = await editor(req, env);
    const b = await body(req);
    const cur = JSON.parse(await setting(env, 'content_meta') || 'null');
    if (cur && b.base !== cur.v) throw new HttpError(409, 'conflict', `Die Texte wurden inzwischen gespeichert (${cur.by}, ${zurich(cur.at)}).`);
    let v = null;
    if (b.content != null) {
      if (typeof b.content !== 'object' || Array.isArray(b.content)) throw bad('content', 'Texte: Objekt erwartet');
      v = JSON.stringify(b.content);
      if (v.length > MAX_CONTENT) throw bad('content', 'Texte zu umfangreich');
    }
    const meta = { v: newId(), by: me.name, at: new Date().toISOString() };
    const up = "INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v";
    await env.DB.batch([
      v == null ? env.DB.prepare("DELETE FROM settings WHERE k = 'content'") : env.DB.prepare(up).bind('content', v),
      env.DB.prepare(up).bind('content_meta', JSON.stringify(meta))
    ]);
    const was = v == null ? 'alle Texte auf Standard gesetzt' : 'Texte gespeichert' + (b.summary ? ': ' + text(b.summary, 300, 'Zusammenfassung') : '');
    await logEvent(env, 'system', me, was);
    return json({ ok: true, meta });
  }
  if (p === '/api/docs' && M === 'GET') {
    await who(req, env);
    const r = await env.DB.prepare('SELECT id, title, url, body FROM docs ORDER BY sort, created').all();
    return json({ ok: true, docs: r.results });
  }
  // Unterlagen unter «Links und Infos zum Debriefing»: Admin und Redaktion
  if (p === '/api/docs' && M === 'POST') {
    const me = await editor(req, env); const b = await body(req); const id = await addDoc(env, b);
    await logEvent(env, 'system', me, `Unterlage «${text(b.title, 200, 'Titel')}» hinzugefügt`);
    return json({ ok: true, id });
  }
  if (seg[1] === 'docs' && seg.length === 3 && M === 'DELETE') {
    const me = await editor(req, env);
    const d = await env.DB.prepare('SELECT title FROM docs WHERE id = ?').bind(seg[2]).first();
    await env.DB.prepare('DELETE FROM docs WHERE id = ?').bind(seg[2]).run();
    if (d) await logEvent(env, 'system', me, `Unterlage «${d.title}» entfernt`);
    return json({ ok: true });
  }
  if (p === '/api/log' && M === 'POST') {          // Fehlermeldung der Oberfläche ins Protokoll (nie beim anonymen Absenden)
    const me = await who(req, env);
    const t = text((await body(req)).text, 300, 'Meldung');
    if (t) await logEvent(env, 'fehler', me, t);
    return json({ ok: true });
  }
  if (p === '/api/images' && M === 'GET') {
    await who(req, env);
    const r = await env.DB.prepare('SELECT id, cap, created FROM images ORDER BY sort, id').all();
    return json({ ok: true, images: r.results.map(x => ({ id: x.id, cap: x.cap, v: x.created })) });
  }
  if (seg[1] === 'images' && seg.length === 3 && M === 'GET') {
    await who(req, env);
    const r = await env.DB.prepare('SELECT mime, data FROM images WHERE id = ?').bind(seg[2]).first();
    if (!r) throw new HttpError(404, 'notfound', 'Bild nicht gefunden');
    return new Response(b64bytes(r.data), { headers: { 'Content-Type': r.mime, 'Cache-Control': 'private, max-age=604800' } });
  }

  // ----- Team 2027 (ab 0.4.2): offene Übersicht, für alle Eingeladenen sichtbar. Jede Person trägt selbst ein, was das Team
  // sehen darf (ohne Begründung). Mit Teil G (vertraulich) ist die Tabelle nicht verbunden.
  if (p === '/api/team27') {
    const me = await who(req, env);
    const list = await teamList(env);
    const mine = list.find(x => x.name === me.name) || me;
    if (M === 'GET') {
      const e = {}; for (const r of (await env.DB.prepare('SELECT participant_id, data, updated, src FROM team27').all()).results) e[r.participant_id] = r;
      return json({ ok: true, me: mine.id, people: list.map(x => ({ id: x.id, name: x.name, funktion: x.funktion, team: x.team,
        entry: e[x.id] ? Object.assign(JSON.parse(e[x.id].data), { updated: e[x.id].updated, pre: e[x.id].src === 'pre' }) : null })) });
    }
    if (M === 'PUT') {
      const b = await body(req), pick = (v, list) => list.includes(v) ? v : '';
      const d = { dabei: pick(b.dabei, ['ja', 'einschr', 'nein', 'offen']), woche: pick(b.woche, ['ganz', 'teil', 'nein', 'offen']),
        training: pick(b.training, ['ja', 'teil', 'nein', 'offen']), funktion: text(b.funktion, 200, 'Funktion') };
      await env.DB.prepare("INSERT INTO team27 (participant_id, data, updated, src) VALUES (?, ?, ?, 'self') ON CONFLICT(participant_id) DO UPDATE SET data = excluded.data, updated = excluded.updated, src = 'self'")
        .bind(mine.id, JSON.stringify(d), today()).run();
      await logEvent(env, 'teilnahme', me, 'Team 2027: Eintrag gespeichert');
      return json({ ok: true });
    }
  }

  // ----- Parkplatz (ab 0.6.1 auch in der App): Hinweise, Wünsche und Themen, schon vor dem Debriefing; mit Namen
  if (p === '/api/park') {
    const me = await who(req, env);
    if (M === 'GET') return json({ ok: true, park: (await env.DB.prepare('SELECT id, text, by, at, done FROM parking ORDER BY id').all()).results });
    if (M === 'POST') {
      const t = text((await body(req)).text, 300, 'Thema'); if (!t) throw bad('text', 'Thema fehlt');
      await env.DB.prepare('INSERT INTO parking (text, by, at) VALUES (?, ?, ?)').bind(t, me.name, new Date().toISOString()).run();
      await logEvent(env, 'teilnahme', me, 'Parkplatz: Thema eingetragen');
      return json({ ok: true });
    }
  }

  // ----- Pre-Read (ab 0.4.0): Abschnitte, die alle Eingeladenen bearbeiten und kommentieren können. Jede Änderung wird
  // mit Namen und als eigene Fassung gespeichert (wiki_hist). Bis zur Freigabe durch den Admin sehen es nur Admin und Redaktion.
  if (seg[1] === 'wiki') {
    const me = await who(req, env);
    const staff = me.is_admin === 1 || me.is_admin === 2;
    const open = (await setting(env, 'wiki_open')) === '1';
    if (p === '/api/wiki/open' && M === 'PUT') {
      if (me.is_admin !== 1) throw new HttpError(403, 'admin', 'Nur für den Admin');
      const on = !!(await body(req)).open;
      await env.DB.prepare("INSERT INTO settings (k, v) VALUES ('wiki_open', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(on ? '1' : '0').run();
      await logEvent(env, 'system', me, on ? 'Pre-Read für alle freigegeben' : 'Pre-Read wieder nur für Admin und Redaktion');
      return json({ ok: true, open: on });
    }
    if (!open && !staff) { if (M === 'GET' && seg.length === 2) return json({ ok: true, open: false, sections: [], notes: [] }); throw new HttpError(403, 'wiki', 'Das Pre-Read ist noch nicht freigegeben'); }
    const now = new Date().toISOString();
    if (seg.length === 2 && M === 'GET') {
      const s = await env.DB.prepare('SELECT id, sort, title, body, rev, by, at FROM wiki WHERE gone = 0 ORDER BY sort, id').all();
      const n = await env.DB.prepare('SELECT id, sid, by, pid, at, text FROM wiki_notes ORDER BY id').all();
      return json({ ok: true, open, sections: s.results, notes: n.results.map(x => ({ id: x.id, sid: x.sid, by: x.by, at: x.at, text: x.text, mine: x.pid === me.id })) });
    }
    if (seg.length === 2 && M === 'POST') {           // neuer Abschnitt, hinter «after» oder am Schluss
      const b = await body(req);
      const title = text(b.title, 200, 'Titel'); if (!title) throw bad('title', 'Titel fehlt');
      const bd = text(b.body, 20000, 'Text');
      const after = b.after ? await env.DB.prepare('SELECT sort FROM wiki WHERE id = ?').bind(String(b.after)).first() : null;
      let sort;
      if (after) {
        const nx = await env.DB.prepare('SELECT min(sort) AS s FROM wiki WHERE sort > ?').bind(after.sort).first();
        sort = nx && nx.s != null ? (after.sort + nx.s) / 2 : after.sort + 10;
      } else { const mx = await env.DB.prepare('SELECT max(sort) AS s FROM wiki').first(); sort = (mx && mx.s != null ? mx.s : 0) + 10; }
      const id = newId();
      await env.DB.batch([
        env.DB.prepare('INSERT INTO wiki (id, sort, title, body, rev, by, at) VALUES (?, ?, ?, ?, 1, ?, ?)').bind(id, sort, title, bd, me.name, now),
        env.DB.prepare('INSERT INTO wiki_hist (sid, rev, title, body, by, at) VALUES (?, 1, ?, ?, ?, ?)').bind(id, title, bd, me.name, now)
      ]);
      await logEvent(env, 'teilnahme', me, `Pre-Read: Abschnitt «${title}» hinzugefügt`);
      return json({ ok: true, id });
    }
    const cur = seg[2] ? await env.DB.prepare('SELECT id, title, body, rev FROM wiki WHERE id = ? AND gone = 0').bind(seg[2]).first() : null;
    if (!cur) throw new HttpError(404, 'notfound', 'Abschnitt nicht gefunden');
    if (seg.length === 3 && M === 'PUT') {
      const b = await body(req);
      if (Number(b.base) !== cur.rev) throw new HttpError(409, 'conflict', 'Dieser Abschnitt wurde inzwischen von jemand anderem geändert. Bitte die Seite neu laden und die Änderung nochmals eintragen.');
      const title = text(b.title, 200, 'Titel') || cur.title, bd = text(b.body, 20000, 'Text');
      if (title === cur.title && bd === cur.body) return json({ ok: true, rev: cur.rev });
      const r = await env.DB.prepare('UPDATE wiki SET title = ?, body = ?, rev = rev + 1, by = ?, at = ? WHERE id = ? AND rev = ?').bind(title, bd, me.name, now, cur.id, cur.rev).run();
      if (!r.meta.changes) throw new HttpError(409, 'conflict', 'Dieser Abschnitt wurde inzwischen geändert. Bitte neu laden.');
      await env.DB.prepare('INSERT INTO wiki_hist (sid, rev, title, body, by, at) VALUES (?, ?, ?, ?, ?, ?)').bind(cur.id, cur.rev + 1, title, bd, me.name, now).run();
      await logEvent(env, 'teilnahme', me, `Pre-Read: Abschnitt «${title}» geändert`);
      return json({ ok: true, rev: cur.rev + 1 });
    }
    if (seg.length === 3 && M === 'DELETE') {
      if (me.is_admin !== 1) throw new HttpError(403, 'admin', 'Abschnitte entfernt nur der Admin');
      await env.DB.prepare('UPDATE wiki SET gone = 1 WHERE id = ?').bind(cur.id).run();
      await logEvent(env, 'system', me, `Pre-Read: Abschnitt «${cur.title}» entfernt`);
      return json({ ok: true });
    }
    if (seg[3] === 'hist' && M === 'GET') {
      const r = await env.DB.prepare('SELECT rev, title, body, by, at FROM wiki_hist WHERE sid = ? ORDER BY rev').bind(cur.id).all();
      return json({ ok: true, hist: r.results });
    }
    if (seg[3] === 'notes' && seg.length === 4 && M === 'POST') {
      const t = text((await body(req)).text, 2000, 'Kommentar'); if (!t) throw bad('text', 'Kommentar fehlt');
      await env.DB.prepare('INSERT INTO wiki_notes (sid, by, pid, at, text) VALUES (?, ?, ?, ?, ?)').bind(cur.id, me.name, me.id, now, t).run();
      await logEvent(env, 'teilnahme', me, `Pre-Read: Kommentar zu «${cur.title}»`);
      return json({ ok: true });
    }
    if (seg[3] === 'notes' && seg.length === 5 && M === 'DELETE') {
      const n = await env.DB.prepare('SELECT id, pid FROM wiki_notes WHERE id = ? AND sid = ?').bind(Number(seg[4]), cur.id).first();
      if (!n) throw new HttpError(404, 'notfound', 'Kommentar nicht gefunden');
      if (n.pid !== me.id && me.is_admin !== 1) throw new HttpError(403, 'admin', 'Nur eigene Kommentare lassen sich entfernen');
      await env.DB.prepare('DELETE FROM wiki_notes WHERE id = ?').bind(n.id).run();
      return json({ ok: true });
    }
  }


  // ----- Admin -----
  if (seg[1] === 'admin') {
    const sub = seg.slice(2);
    const A = sub[0] === 'live' ? await editor(req, env) : await admin(req, env);   // Präsentation, Abstimmung, Parkplatz, Ideen: auch Redaktion
    if (sub[0] === 'participants') {
      if (sub.length === 1 && M === 'GET') {
        const r = await env.DB.prepare('SELECT id, name, funktion, team, is_admin, link_state, done, sort FROM participants ORDER BY sort, name').all();
        const parts = await env.DB.prepare("SELECT participant_id, part, coalesce(json_extract(data, '$.v'), 0) AS v FROM named").all();
        const conf = await env.DB.prepare('SELECT participant_id FROM confidential').all();
        const np = {}, nv = {};
        for (const x of parts.results) { (np[x.participant_id] = np[x.participant_id] || []).push(x.part); (nv[x.participant_id] = nv[x.participant_id] || {})[x.part] = x.v; }
        // seit der Umstellung noch nicht geprüft: mit Namen gespeicherte Teile B, C, F in alter Fassung; Retrospektive (E) noch nicht in C übernommen
        const review = id => { const v = nv[id] || {}, r = ['B', 'C', 'F'].filter(p => p in v && v[p] < DATA_V); if ('E' in v && !(v.C >= DATA_V) && !r.includes('C')) r.push('C'); return r.sort(); };
        const cf = new Set(conf.results.map(x => x.participant_id));
        const sn = {}; for (const x of (await env.DB.prepare('SELECT participant_id, first, last FROM seen').all()).results) sn[x.participant_id] = x;
        const lk = new Set((await env.DB.prepare('SELECT participant_id FROM links').all()).results.map(x => x.participant_id));
        return json({ ok: true, participants: r.results.map(x => ({ ...x, is_admin: x.is_admin === 1, rolle: ROLE[x.is_admin] || 'teilnehmer', done: !!x.done, named_parts: (np[x.id] || []).sort(), review: review(x.id), confidential: cf.has(x.id),
          first_seen: sn[x.id] ? sn[x.id].first : null, last_seen: sn[x.id] ? sn[x.id].last : null,
          link_stored: x.link_state === 'aktiv' && lk.has(x.id) })) });
      }
      if (sub.length === 1 && M === 'POST') {
        const b = await body(req);
        const name = text(b.name, 120, 'Name'); if (!name) throw bad('name', 'Name fehlt');
        const id = newId();
        await env.DB.prepare('INSERT INTO participants (id, name, funktion, team, sort) VALUES (?, ?, ?, ?, ?)')
          .bind(id, name, text(b.funktion, 200, 'Funktion'), text(b.team, 100, 'Team'), Number(b.sort) || 0).run();
        await logEvent(env, 'system', A, `Person «${name}» hinzugefügt`);
        return json({ ok: true, id });
      }
      const id = sub[1];
      if (sub.length === 2 && M === 'PATCH') {
        const b = await body(req);
        const cur = await env.DB.prepare('SELECT * FROM participants WHERE id = ?').bind(id).first();
        if (!cur) throw new HttpError(404, 'notfound', 'Person nicht gefunden');
        if (b.rolle != null) {
          if (!['teilnehmer', 'redaktion'].includes(b.rolle)) throw bad('rolle', 'Rolle ungültig');
          if (cur.is_admin === 1) throw bad('rolle', 'Die Rolle des Admins lässt sich hier nicht ändern');
          await env.DB.prepare('UPDATE participants SET is_admin = ? WHERE id = ?').bind(b.rolle === 'redaktion' ? 2 : 0, id).run();
          await logEvent(env, 'system', A, `${cur.name}: Redaktion ${b.rolle === 'redaktion' ? 'erteilt' : 'entzogen'}`);
        }
        await env.DB.prepare('UPDATE participants SET name = ?, funktion = ?, team = ?, sort = ? WHERE id = ?')
          .bind(b.name != null ? text(b.name, 120, 'Name') : cur.name, b.funktion != null ? text(b.funktion, 200, 'Funktion') : cur.funktion,
            b.team != null ? text(b.team, 100, 'Team') : cur.team, b.sort != null ? Number(b.sort) || 0 : cur.sort, id).run();
        return json({ ok: true });
      }
      if (sub.length === 3 && sub[2] === 'link' && M === 'POST') {
        const t = newToken();
        const r = await env.DB.prepare("UPDATE participants SET token_hash = ?, link_state = 'aktiv' WHERE id = ?").bind(await sha256(t), id).run();
        if (!r.meta.changes) throw new HttpError(404, 'notfound', 'Person nicht gefunden');
        await env.DB.prepare('INSERT INTO links (participant_id, token) VALUES (?, ?) ON CONFLICT(participant_id) DO UPDATE SET token = excluded.token').bind(id, t).run();
        const n = await env.DB.prepare('SELECT name FROM participants WHERE id = ?').bind(id).first();
        await logEvent(env, 'system', A, `Link für ${n ? n.name : id} erstellt`);
        return json({ ok: true, token: t });
      }
      if (sub.length === 3 && sub[2] === 'link' && M === 'GET') {       // bestehenden Link nochmals verschicken
        const r = await env.DB.prepare("SELECT p.name, l.token FROM participants p JOIN links l ON l.participant_id = p.id WHERE p.id = ? AND p.link_state = 'aktiv'").bind(id).first();
        if (!r || !(await env.DB.prepare('SELECT 1 FROM participants WHERE id = ? AND token_hash = ?').bind(id, await sha256(r.token)).first()))
          throw new HttpError(404, 'nolink', 'Dieser Link ist nicht hinterlegt – er wird beim nächsten Öffnen durch die Person gespeichert. Sonst «Neuer Link».');
        await logEvent(env, 'system', A, `Bestehenden Link von ${r.name} abgerufen`);
        return json({ ok: true, token: r.token });
      }
      if (sub.length === 3 && sub[2] === 'revoke' && M === 'POST') {
        await env.DB.prepare("UPDATE participants SET token_hash = NULL, link_state = 'widerrufen' WHERE id = ?").bind(id).run();
        await env.DB.prepare('DELETE FROM links WHERE participant_id = ?').bind(id).run();
        const n = await env.DB.prepare('SELECT name FROM participants WHERE id = ?').bind(id).first();
        await logEvent(env, 'system', A, `Link von ${n ? n.name : id} widerrufen`);
        return json({ ok: true });
      }
    }
    if (sub[0] === 'live') {
      let code = await setting(env, 'live_code');
      const setCode = async () => { code = b64u(rand(6)); await env.DB.prepare("INSERT INTO settings (k, v) VALUES ('live_code', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(code).run(); };
      if (!code) await setCode();
      if (sub.length === 1 && M === 'GET') {
        const polls = (await env.DB.prepare('SELECT * FROM polls ORDER BY sort, id').all()).results;
        const out = []; for (const r of polls) out.push(Object.assign(pollOut(r), await pollSums(env, r)));
        const park = (await env.DB.prepare('SELECT id, text, by, at, done FROM parking ORDER BY id').all()).results;
        const ideas = (await env.DB.prepare('SELECT id, sid, st, text, by, at FROM ideas ORDER BY id').all()).results;
        const cm = JSON.parse(await setting(env, 'content_meta') || 'null');
        return json({ ok: true, code, team: (await liveTeam(env)).length, polls: out, park, ideas, beam: JSON.parse(await setting(env, 'beam') || 'null'), cv: cm ? cm.v : null });
      }
      if (sub[1] === 'beam' && M === 'PUT') {            // aktuelle Folie der Präsentation (für Regie, zweite Bildschirme und Handys)
        const b = await body(req), v = { i: Math.max(0, Math.floor(Number(b.i) || 0)), sid: text(b.sid, 60, 'Folie'), t: text(b.t, 200, 'Titel'), by: text(b.by, 40, 'Quelle'), at: Date.now() };
        await env.DB.prepare("INSERT INTO settings (k, v) VALUES ('beam', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(v)).run();
        return json({ ok: true, beam: v });
      }
      if (sub[1] === 'ideas') {                          // Ideen und Inputs je Folie
        if (sub.length === 2 && M === 'POST') { const b = await body(req), t = text(b.text, 400, 'Idee'); if (!t) throw bad('text', 'Text fehlt');
          await env.DB.prepare('INSERT INTO ideas (sid, st, text, by, at) VALUES (?, ?, ?, ?, ?)').bind(text(b.sid, 60, 'Folie'), text(b.st, 200, 'Titel'), t, text(b.by, 80, 'Von') || 'Moderation', new Date().toISOString()).run(); return json({ ok: true }); }
        if (sub.length === 3 && M === 'DELETE') { await env.DB.prepare('DELETE FROM ideas WHERE id = ?').bind(Number(sub[2])).run(); return json({ ok: true }); }
      }
      if (sub[1] === 'park') {                           // Parkplatz: Themen, die am Debriefing keinen Platz haben
        if (sub.length === 2 && M === 'POST') { const t = text((await body(req)).text, 300, 'Thema'); if (!t) throw bad('text', 'Thema fehlt');
          await env.DB.prepare('INSERT INTO parking (text, by, at) VALUES (?, ?, ?)').bind(t, 'Moderation', new Date().toISOString()).run(); return json({ ok: true }); }
        if (sub.length === 3 && M === 'PATCH') { await env.DB.prepare('UPDATE parking SET done = ? WHERE id = ?').bind((await body(req)).done ? 1 : 0, Number(sub[2])).run(); return json({ ok: true }); }
        if (sub.length === 3 && M === 'DELETE') { await env.DB.prepare('DELETE FROM parking WHERE id = ?').bind(Number(sub[2])).run(); return json({ ok: true }); }
      }
      if (sub[1] === 'code' && M === 'POST') { await setCode(); await logEvent(env, 'system', A, 'Live-Abstimmung: neuer Code'); return json({ ok: true, code }); }
      if (sub[1] === 'polls' && sub.length === 2 && M === 'POST') {
        const x = pollInput(await body(req)), id = newId();
        const mx = await env.DB.prepare('SELECT max(sort) AS s FROM polls').first();
        await env.DB.prepare("INSERT INTO polls (id, sort, title, opts, points, state) VALUES (?, ?, ?, ?, ?, 'neu')").bind(id, (mx && mx.s != null ? mx.s : 0) + 10, x.title, x.opts, x.points).run();
        return json({ ok: true, id });
      }
      if (sub[1] === 'polls' && sub.length === 3) {
        const cur = await env.DB.prepare('SELECT * FROM polls WHERE id = ?').bind(sub[2]).first();
        if (!cur) throw new HttpError(404, 'notfound', 'Frage nicht gefunden');
        if (M === 'PATCH') {
          const b = await body(req);
          if (b.state != null) {
            if (!['neu', 'offen', 'zu'].includes(b.state)) throw bad('state', 'Zustand ungültig');
            const st = [];
            if (b.state === 'offen') st.push(env.DB.prepare("UPDATE polls SET state = 'zu' WHERE state = 'offen' AND id <> ?").bind(cur.id));   // nur eine Frage offen
            if (b.state === 'neu') st.push(env.DB.prepare('DELETE FROM votes WHERE poll_id = ?').bind(cur.id));                                   // zurücksetzen
            st.push(env.DB.prepare('UPDATE polls SET state = ? WHERE id = ?').bind(b.state, cur.id));
            await env.DB.batch(st);
            await logEvent(env, 'system', A, `Live-Abstimmung «${cur.title}»: ${b.state === 'offen' ? 'geöffnet' : b.state === 'zu' ? 'geschlossen' : 'zurückgesetzt'}`);
          }
          if (b.title != null) { const x = pollInput(b); await env.DB.prepare('UPDATE polls SET title = ?, opts = ?, points = ? WHERE id = ?').bind(x.title, x.opts, x.points, cur.id).run(); }
          return json({ ok: true });
        }
        if (M === 'DELETE') { await env.DB.batch([env.DB.prepare('DELETE FROM votes WHERE poll_id = ?').bind(cur.id), env.DB.prepare('DELETE FROM polls WHERE id = ?').bind(cur.id)]); return json({ ok: true }); }
      }
    }
    if (sub[0] === 'confidential' && M === 'GET') {
      const r = await env.DB.prepare('SELECT p.name, c.data, c.updated FROM confidential c JOIN participants p ON p.id = c.participant_id ORDER BY p.sort, p.name').all();
      return json({ ok: true, items: r.results.map(x => ({ name: x.name, updated: x.updated, data: JSON.parse(x.data) })) });
    }
    if (sub[0] === 'named' && M === 'GET') {
      const r = await env.DB.prepare('SELECT p.name, p.funktion, n.part, n.data, n.updated FROM named n JOIN participants p ON p.id = n.participant_id ORDER BY n.part, p.sort, p.name').all();
      return json({ ok: true, items: r.results.map(x => ({ name: x.name, funktion: x.funktion, part: x.part, updated: x.updated, data: JSON.parse(x.data) })) });
    }
    if (sub[0] === 'anon' && M === 'GET') {
      if (await isOpen(env)) throw new HttpError(403, 'open', 'Anonyme Einträge werden erst nach der Frist angezeigt');
      const r = await env.DB.prepare('SELECT part, funktion, data FROM anon ORDER BY part, id').all();
      return json({ ok: true, items: r.results.map(x => ({ part: x.part, funktion: x.funktion, data: JSON.parse(x.data) })) });
    }
    if (sub[0] === 'docs') {
      if (sub.length === 1 && M === 'POST') return json({ ok: true, id: await addDoc(env, await body(req)) });
      if (sub.length === 2 && M === 'DELETE') { await env.DB.prepare('DELETE FROM docs WHERE id = ?').bind(sub[1]).run(); return json({ ok: true }); }
    }
    if (sub[0] === 'images' && sub.length === 1 && M === 'POST') {
      const b = await body(req); const id = await addImage(env, b);
      if (!b.nolog) await logEvent(env, 'system', A, `Bild hinzugefügt${b.cap ? ' («' + text(b.cap, 200, 'Bildlegende') + '»)' : ''}`);
      return json({ ok: true, id });
    }
    if (sub[0] === 'note' && M === 'POST') {   // Sammelmeldung der Oberfläche, z. B. nach dem Hochladen mehrerer Bilder
      await logEvent(env, 'system', A, text((await body(req)).text, 300, 'Meldung'));
      return json({ ok: true });
    }
    if (sub[0] === 'images' && sub.length === 2) {
      const cur = await env.DB.prepare('SELECT id, cap FROM images WHERE id = ?').bind(sub[1]).first();
      if (!cur) throw new HttpError(404, 'notfound', 'Bild nicht gefunden');
      if (M === 'PATCH') {
        const b = await body(req);
        const cap = b.cap != null ? text(b.cap, 200, 'Bildlegende') : cur.cap;
        await env.DB.prepare('UPDATE images SET cap = ? WHERE id = ?').bind(cap, cur.id).run();
        await logEvent(env, 'system', A, `Bildlegende geändert: «${cap || '(leer)'}»`);
        return json({ ok: true });
      }
      if (M === 'DELETE') {
        await env.DB.prepare('DELETE FROM images WHERE id = ?').bind(cur.id).run();
        await logEvent(env, 'system', A, `Bild entfernt${cur.cap ? ' («' + cur.cap + '»)' : ''}`);
        return json({ ok: true });
      }
    }
    if (sub[0] === 'events' && M === 'GET') {
      const before = Number(url.searchParams.get('before')) || 0;
      const limit = Math.min(500, Number(url.searchParams.get('limit')) || 300);
      const r = before
        ? await env.DB.prepare('SELECT id, at, kind, pid, name, text FROM events WHERE id < ? ORDER BY id DESC LIMIT ?').bind(before, limit).all()
        : await env.DB.prepare('SELECT id, at, kind, pid, name, text FROM events ORDER BY id DESC LIMIT ?').bind(limit).all();
      return json({ ok: true, events: r.results, more: r.results.length === limit });
    }
    if (sub[0] === 'settings') {
      if (M === 'GET') return json({ ok: true, deadline: await setting(env, 'deadline'), open: await isOpen(env) });
      if (M === 'PUT') {
        const b = await body(req);
        if (!b.deadline || isNaN(Date.parse(b.deadline))) throw bad('deadline', 'Frist ungültig');
        await env.DB.prepare("INSERT INTO settings (k, v) VALUES ('deadline', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(new Date(b.deadline).toISOString()).run();
        await logEvent(env, 'system', A, 'Frist geändert auf ' + zurich(new Date(b.deadline).toISOString()));
        return json({ ok: true });
      }
    }
  }
  throw new HttpError(404, 'notfound', 'Nicht gefunden');
}
