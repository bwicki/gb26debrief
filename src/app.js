/* gb26debrief.wicki.aero – Oberfläche. Seiten: #start, #teil-A … #teil-G (persönliche Vorbereitung; Adresse = sichtbarer Buchstabe), #preread (Pre-Read, gemeinsam bearbeitbar), #team27, #live=<Code> (Abstimmung per QR-Code), #abstimmung und #beamer (Admin), #gemeinsam (Links und Infos zum Debriefing), #admin, #texte.
   Entwürfe bleiben im Browser (localStorage, je Person), bis sie gespeichert oder anonym abgeschickt sind.
   Texte und Listen: Standard in src/content.js, Änderungen des Admins aus der API (gehen vor). Antworten hängen an
   den Kennungen (id) der Einträge, nicht am Wortlaut. */
(function () {
  'use strict';
  const DEF = window.GB26_DEFAULT, CFG = window.GB26CONFIG, API = window.GB26API;
  const app = document.getElementById('app');
  let C = DEF, TM = null;   // TM: wer die Texte zuletzt gespeichert hat (nur Admin und Redaktion)
  let S = { me: null, deadline: null, open: true, named: {}, confidential: null };

  // ---------- Hilfen ----------
  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else if (k === 'checked') e.checked = !!v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) { if (c == null || c === false) continue; e.append(c instanceof Node ? c : document.createTextNode(String(c))); }
    return e;
  }
  const clone = o => JSON.parse(JSON.stringify(o));
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* voll */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* egal */ } }
  };
  const key = (part, what) => `gb26.${S.me.id}.${part}.${what}`;
  const dmy = iso => iso ? iso.slice(0, 10).split('-').reverse().join('.') : '';
  const deadlineText = () => S.deadline ? new Date(S.deadline).toLocaleString('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const vorname = () => (S.me && S.me.name || '').split(' ')[0];
  const fill = (s, x) => String(s || '').replace(/\{vorname\}/g, (x && x.vorname) || vorname()).replace(/\{frist\}/g, deadlineText()).replace(/\{link\}/g, (x && x.link) || '');
  const vis = list => (list || []).filter(x => !x.aus && !(x.t != null && !String(x.t).trim()));   // ausgeblendete und leere Einträge weglassen
  const label = (list, id) => { const x = (list || []).find(y => y.id === id); return x ? x.t : id; };
  // Standard und gespeicherte Änderungen zusammenführen: Objekte schlüsselweise, Listen als Ganzes
  function merge(def, ov) {
    if (!ov || typeof ov !== 'object') return clone(def);
    const out = clone(def);
    for (const k of Object.keys(ov)) {
      if (Array.isArray(ov[k]) || typeof ov[k] !== 'object' || ov[k] == null || Array.isArray(def[k]) || typeof def[k] !== 'object') out[k] = clone(ov[k]);
      else out[k] = Object.assign({}, def[k] || {}, clone(ov[k]));
    }
    for (const id of Object.keys(DEF.teile)) out.teile[id] = Object.assign({}, DEF.teile[id], (out.teile || {})[id] || {});
    return out;
  }

  // Nur Abweichungen vom Standard speichern: spätere Ergänzungen in src/content.js bleiben so wirksam
  function diff(def, cur) {
    const out = {}, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const k of Object.keys(cur)) {
      if (same(def[k], cur[k])) continue;
      if (cur[k] && typeof cur[k] === 'object' && !Array.isArray(cur[k]) && def[k] && typeof def[k] === 'object' && !Array.isArray(def[k])) {
        const o = {};
        for (const j of Object.keys(cur[k])) if (!same(def[k][j], cur[k][j])) o[j] = cur[k][j];
        if (Object.keys(o).length) out[k] = o;
      } else out[k] = cur[k];
    }
    return out;
  }

  // Eigene Änderungen (gegenüber base) auf einen neueren Stand (theirs) übertragen; bei gleichem Abschnitt gilt die eigene Fassung
  function rebase(base, mine, theirs) {
    const out = clone(theirs), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const k of Object.keys(mine)) {
      if (same(mine[k], base[k])) continue;
      if (mine[k] && typeof mine[k] === 'object' && !Array.isArray(mine[k]) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
        out[k] = Object.assign({}, out[k] || {});
        for (const j of Object.keys(mine[k])) if (!same(mine[k][j], base[k][j])) out[k][j] = clone(mine[k][j]);
      } else out[k] = clone(mine[k]);
    }
    return out;
  }
  const whenText = iso => new Date(iso).toLocaleString('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  // ---------- Meldungen in der Seite (bei Teilen über den Knöpfen): Bestätigungen verschwinden nach 2 s – die Änderung
  // steht im Protokoll; Warnungen und Fehler bleiben stehen und sind kopierbar ----------
  const msgs = el('div', { id: 'msgs', 'aria-live': 'polite' });
  function msg(text, kind, nolog) {
    if (kind === 'err' && !nolog) logError(text);
    const t = new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
    const box = el('div', { class: 'msg ' + (kind || 'ok') },
      el('time', { text: t }), el('div', { class: 'txt', text }),
      el('button', { class: 'ghost', title: 'Kopieren', onclick: () => navigator.clipboard && navigator.clipboard.writeText(text) }, '⧉'),
      el('button', { class: 'ghost', title: 'Schliessen', onclick: () => box.remove() }, '✕'));
    msgs.append(box);
    while (msgs.children.length > 4) msgs.firstChild.remove();
    if ((kind || 'ok') === 'ok') setTimeout(() => { box.classList.add('out'); setTimeout(() => box.remove(), 400); }, 2000);
  }
  const err = (e, nolog) => msg((e && e.message) || String(e), 'err', nolog);
  // Fehlermeldungen ins Protokoll (Warteschlange, falls der Server gerade nicht erreichbar ist); gleiche Meldung höchstens
  // einmal pro Minute. Fehler beim anonymen Absenden werden nicht gemeldet.
  const LOGQ = [], lastLog = {};
  let logT = null;
  function logError(text) {
    if (!API.token || !S.me) return;
    const now = Date.now();
    if (lastLog[text] && now - lastLog[text] < 60000) return;
    lastLog[text] = now;
    LOGQ.push(String(text).slice(0, 300));
    if (LOGQ.length > 20) LOGQ.shift();
    flushLog();
  }
  async function flushLog() {
    clearTimeout(logT);
    while (LOGQ.length) {
      try { await API.log(LOGQ[0]); LOGQ.shift(); }
      catch (e) {
        if (e.status) { LOGQ.shift(); continue; }       // vom Server abgelehnt: verwerfen
        logT = setTimeout(flushLog, 60000); return;     // nicht erreichbar: später nochmals
      }
    }
  }

  // ---------- Teile ----------
  // Interne Kennungen bleiben (Daten hängen daran). Seit 0.3.0 ist die Retrospektive (intern E) Teil von C;
  // sichtbar heissen die Teile A–G: intern F → E (Runbooks), G → F (Ausblick), H → G (vertraulich).
  const PART_IDS = ['A', 'B', 'C', 'D', 'F', 'G', 'H'];
  const ANON_OK = { B: 1, C: 1, D: 1, E: 1, F: 1, G: 1 };
  const SHOWN = { F: 'E', G: 'F', H: 'G' }, FROM_SHOWN = { E: 'F', F: 'G', G: 'H' };
  const ltr = id => SHOWN[id] || id;                         // sichtbarer Buchstabe
  // Umstellung 0.3.0: geänderte Teile. Mit Namen gespeicherte Fassungen ohne v ≥ 3 sind «bitte prüfen»;
  // anonym abgeschickte (nur dieser Browser weiss davon) erlauben einen anonymen Nachtrag.
  const CHANGED = ['B', 'C', 'F'], DATA_V = 3;
  const P = id => ({ id, t: C.teile[id].t, d: C.teile[id].d, anon: !!ANON_OK[id] });

  // ---------- Symbole A–H: Linie auf versetztem gelbem Feld (Zweiton); aktiver Teil rötlich ----------
  const GLYPH = {
    A: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><rect x="15.5" y="8.5" width="6" height="8" rx="1"/><path d="M17.5 11.5h2M17.5 14h2"/>',
    B: '<circle cx="12" cy="7" r="3"/><circle cx="5" cy="9" r="2.3"/><circle cx="19" cy="9" r="2.3"/><path d="M7 20c0-2.8 2.2-5 5-5s5 2.2 5 5"/><path d="M1.5 18c0-2.2 1.6-4 3.5-4 .9 0 1.7.3 2.3.9"/><path d="M22.5 18c0-2.2-1.6-4-3.5-4-.9 0-1.7.3-2.3.9"/>',
    C: '<path d="M2 15h20"/><circle cx="5.5" cy="15" r="2"/><circle cx="12" cy="15" r="2"/><circle cx="18.5" cy="15" r="2"/><path d="M12 13V4l5 1.8L12 7.6"/>',
    D: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    E: '<path d="M3.5 12a8.5 8.5 0 1 0 2.8-6.3"/><path d="M3 3.5v4h4"/><path d="M12 7.5v4.5l3 2"/>',
    F: '<path d="M3 5.5c2.5-1 5.5-1 9 1 3.5-2 6.5-2 9-1v13c-2.5-1-5.5-1-9 1-3.5-2-6.5-2-9-1z"/><path d="M12 6.5v13"/>',
    G: '<circle cx="6.5" cy="15.5" r="3.5"/><circle cx="17.5" cy="15.5" r="3.5"/><path d="M10 15.5h4"/><path d="M3.6 13.2L5.5 6h3l1 6.5"/><path d="M20.4 13.2L18.5 6h-3l-1 6.5"/>',
    H: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><path d="M12 14.5v2.5"/>'
  };
  function icon(p, size, active) {   // Glyphen sind feste Zeichenketten aus diesem Code
    const s = el('span', { class: 'ico', 'aria-hidden': 'true' });
    s.innerHTML = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24"><rect x="6" y="6" width="17" height="17" rx="5" fill="' + (active ? '#C00000' : '#FDDC97') + '" opacity="' + (active ? '.25' : '1') + '"/>' +
      '<g fill="none" stroke="#231F20" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' + GLYPH[p] + '</g></svg>';
    return s;
  }

  // ---------- Polaroid: Zufallsbild, wechselt alle 2.5 Minuten mit Überblenden und neuem Winkel ----------
  const POL = { list: [], cur: null, next: null, rot: 3, urls: new Map(), timer: null };
  const POL_MS = 150000;
  const polCap = id => { const x = POL.list.find(i => i.id === id); return x ? x.cap || '' : ''; };
  function polUrl(id) {
    if (!POL.urls.has(id)) { const pr = API.image(id); pr.catch(() => POL.urls.delete(id)); POL.urls.set(id, pr); }
    return POL.urls.get(id);
  }
  function polAngle(prev) { let a; do { a = (2 + Math.random() * 4) * (Math.random() < 0.5 ? -1 : 1); } while (Math.abs(a - prev) < 2.5); return Math.round(a * 10) / 10; }
  // Zufall ohne Wiederholung: zuletzt gezeigte Bilder (bis zur Hälfte des Bestands) kommen nicht gleich wieder
  function polPick() {
    const keep = Math.floor(POL.list.length / 2), recent = (POL.recent || []).slice(-keep);
    let ids = POL.list.map(x => x.id).filter(x => x !== POL.cur && !recent.includes(x));
    if (!ids.length) ids = POL.list.map(x => x.id).filter(x => x !== POL.cur);
    return ids.length ? ids[Math.floor(Math.random() * ids.length)] : POL.cur;
  }
  function polStart() { if (POL.list.length && !POL.list.some(x => x.id === POL.cur)) { POL.cur = null; POL.cur = polPick(); POL.rot = polAngle(0); } if (!POL.list.length) POL.cur = null; }
  function polaroid() {
    if (!POL.cur) return null;
    const id = POL.cur;
    const a = el('img', { class: 'on', alt: polCap(id) || 'Bild vom GB26' }), b = el('img', { alt: '' });
    polUrl(id).then(u => { if (POL.cur === id) a.src = u; }).catch(() => {});
    return el('figure', { class: 'polaroid', id: 'polaroid', style: '--rot:' + POL.rot + 'deg' },
      el('div', { class: 'ph' }, a, b),
      el('figcaption', {}, el('span', { class: 'on', text: polCap(id) }), el('span')));
  }
  // Neues Bild: alle 2.5 Minuten und bei jedem Seitenwechsel (z. B. «weiter»); das nächste Bild ist schon vorgeladen
  function polPreload() { if (POL.list.length < 2) return; POL.next = polPick(); polUrl(POL.next).catch(() => {}); }
  async function polNext() {
    clearInterval(POL.timer); POL.timer = setInterval(polNext, POL_MS);
    if (POL.list.length < 2) return;
    const id = POL.next && POL.next !== POL.cur ? POL.next : polPick();
    POL.next = null;
    let url; try { url = await polUrl(id); } catch (e) { return; }
    await new Promise(r => { const im = new Image(); im.onload = im.onerror = r; im.src = url; });
    POL.recent = (POL.recent || []).concat(POL.cur).slice(-40);
    POL.cur = id; POL.rot = polAngle(POL.rot);
    polPreload();
    const fig = document.getElementById('polaroid');
    if (!fig) return;
    const imgs = fig.querySelectorAll('.ph img'), caps = fig.querySelectorAll('figcaption span');
    const fi = imgs[0].classList.contains('on') ? 0 : 1, bi = 1 - fi;
    imgs[bi].src = url; imgs[bi].alt = polCap(id) || 'Bild vom GB26'; caps[bi].textContent = polCap(id);
    requestAnimationFrame(() => {
      imgs[bi].classList.add('on'); imgs[fi].classList.remove('on'); caps[bi].classList.add('on'); caps[fi].classList.remove('on');
      fig.style.setProperty('--rot', POL.rot + 'deg');
    });
  }
  POL.timer = setInterval(polNext, POL_MS);
  // Seitenkopf: Symbol, Titel, Beschreibung, Polaroid (überlappt die Kästen darüber und darunter)
  function titleRow(o) {
    return el('div', { class: 'titlerow' + (o.cls ? ' ' + o.cls : '') },
      o.icon || null,
      el('div', { class: 'tt' }, el('h1', { text: o.title }), o.desc ? el('p', { class: 'note', text: o.desc }) : null, o.extra || null),
      polaroid());
  }

  const dataV = x => (x && x.data && x.data.v) || 0;
  function reviewNeeded(id) {
    if (!CHANGED.includes(id)) return false;
    if (S.named[id] && dataV(S.named[id]) < DATA_V) return true;
    return id === 'C' && !!S.named.E && !(S.named.C && dataV(S.named.C) >= DATA_V);   // Retrospektive mit Namen → in C übernehmen
  }
  const nachtrag = id => CHANGED.includes(id) && !!LS.get(key(id, 'sent')) && !LS.get(key(id, 'sentv'));
  function partStatus(id) {
    if (id === 'H') return S.confidential ? ['ok', 'gespeichert ' + dmy(S.confidential.updated)] : (LS.get(key('H', 'draft')) ? ['', 'Entwurf'] : ['', 'offen']);
    const sent = LS.get(key(id, 'sent'));
    if (reviewNeeded(id)) return ['chk', LS.get(key(id, 'draft')) ? 'geändert – Entwurf' : 'geändert – bitte prüfen'];
    if (S.named[id]) return ['ok', 'mit Namen ' + dmy(S.named[id].updated)];
    if (sent) return nachtrag(id) ? ['chk', 'geändert – Nachtrag möglich'] : ['ok', 'anonym abgeschickt'];
    if (LS.get(key(id, 'draft'))) return ['', 'Entwurf'];
    return ['', 'offen'];
  }
  function draftOf(id) {
    const d = LS.get(key(id, 'draft'));
    if (d) return d;
    if (id === 'H') return S.confidential ? clone(S.confidential.data) : {};
    return S.named[id] ? clone(S.named[id].data) : {};
  }
  const fnIds = () => draftOf('A').funktionen || [];
  function fnLabels() { const a = draftOf('A'); return fnIds().map(id => label(C.funktionen, id)).concat(a.andere ? [a.andere] : []); }

  // ---------- Rahmen ----------
  function shell(active, ...content) {
    const nav = [['start', 'Start'], ['teil-A', 'Persönliche Vorbereitung'], ['preread', 'Pre-Read'], ['team27', 'Team GB27'], ['gemeinsam', 'Links und Infos zum Debriefing']];
    if (S.me.editor) nav.push(['regie', 'Regie'], ['abstimmung', 'Abstimmung']);
    if (S.me.admin) nav.push(['admin', 'Admin'], ['protokoll', 'Protokoll']);
    if (S.me.editor) nav.push(['texte', 'Texte'], ['druck', 'Gesamt-PDF']);
    if (!content.flat(Infinity).includes(msgs)) content.unshift(msgs);
    app.replaceChildren(
      el('header', { class: 'top' },
        el('div', { class: 'brand' }, el('img', { src: './img/logo-gbts.png', alt: 'Gas Balloon Team Switzerland' }),
          el('div', { class: 'bt' }, el('strong', { text: 'Debriefing GB26' }), el('span', { class: 'sub', text: 'Team SUI-2 · Persönliche Vorbereitung, Links und Infos' }))),
        el('nav', { class: 'main' }, nav.map(([h, t]) => el('a', { href: '#' + h, 'aria-current': (active === h || (h === 'teil-A' && active.startsWith('teil-'))) ? 'page' : null, text: t }))),
        el('div', { class: 'top-right' },
          el('div', { class: 'who' }, S.me.name, el('br'), el('span', { class: 'small', text: S.open ? 'Frist ' + deadlineText() : 'Frist abgelaufen' })),
          el('div', { class: 'logo' }, el('img', { src: './img/logo.png', alt: 'Wicki Partners Ballonteam' }), el('span', { class: 'ver', text: 'v' + CFG.version })))),
      el('main', {}, ...content));
    document.body.classList.toggle('haspol', !!document.getElementById('polaroid'));
  }
  function stepsNav(cur, card) {
    const nav = el('nav', { class: 'steps', 'aria-label': 'Teile der persönlichen Vorbereitung' }, PART_IDS.map(id => {
      const [c, st] = partStatus(id);
      return el('a', { href: '#teil-' + ltr(id), class: c, 'aria-current': id === cur ? 'page' : null },
        el('span', { class: 'ic' }, icon(id, 22, id === cur), el('b', { text: ltr(id) })), el('span', { text: P(id).t }), el('span', { class: 'st', text: st }));
    }));
    return card ? el('div', { class: 'stepscard' }, nav) : nav;
  }

  // ---------- Start ----------
  function viewStart() {
    const T = C.texte;
    shell('start',
      titleRow({ title: fill(T.start_titel), cls: 'start short' }),
      el('div', { class: 'card stack pol-next' },
        el('h2', { text: 'Debriefing Gordon Bennett 2026' }),
        el('p', {}, mdInline(fill(T.termin))),
        el('p', { text: fill(T.start_ziel) }),
        el('p', {}, el('b', { text: fill(T.start_frist) }))),
      T.start_hinweis && S.open ? el('div', { class: 'hinweis' }, fill(T.start_hinweis)) : null,
      el('div', { class: 'hinweis' },
        S.wikiOpen ? [el('b', { text: 'Das Pre-Read ist da. ' }), 'Bitte vor dem 18.12. lesen – und direkt ergänzen, korrigieren oder kommentieren: ', el('a', { href: '#preread', text: 'Pre-Read und Traktandenliste' }), '. '] : null,
        'Bist Du 2027 dabei? Bitte unter ', el('a', { href: '#team27', text: 'Team GB27' }), ' eintragen – die Übersicht sehen alle im Team.'),
      (C.ablauf || []).length ? el('div', { class: 'card stack' },
        el('h2', { text: 'Traktandenliste' }),
        el('table', { class: 'grid' }, el('tbody', {}, C.ablauf.map(x => el('tr', {}, el('td', { class: 'mono', style: 'white-space:nowrap', text: x.z }), el('td', { text: x.t }))))),
        S.wikiOpen ? el('p', { class: 'note' }, 'Mit Minuten je Traktandum und zum Mitschreiben: ', el('a', { href: '#preread', text: 'Pre-Read und Traktandenliste' }), '.') : null) : null,
      el('div', { class: 'card stack' },
        el('h2', { text: 'Persönliche Vorbereitung' }), stepsNav(null),
        el('div', { class: 'row' },
          el('a', { class: 'btn', href: '#teil-' + ltr(nextOpenPart()) }, 'Weiterarbeiten'),
          S.me.done
            ? el('button', { class: 'sec', onclick: () => setDone(false) }, '✓ Als abgeschlossen gemeldet – rückgängig')
            : el('button', { class: 'sec', onclick: () => setDone(true) }, 'Persönliche Vorbereitung als abgeschlossen melden'))),
      el('div', { class: 'card stack' },
        el('h2', { text: fill(T.anon_titel) }),
        el('ul', {}, String(T.anon_regeln || '').split('\n').filter(s => s.trim()).map(s => el('li', { text: fill(s) })),
          el('li', {}, 'Der Quellcode ist einsehbar: ', el('a', { href: 'https://github.com/bwicki/gb26debrief', target: '_blank', rel: 'noopener', text: 'github.com/bwicki/gb26debrief' }), '.')),
        T.protokoll_hinweis ? el('p', { class: 'note', text: fill(T.protokoll_hinweis) }) : null));
  }
  function nextOpenPart() { const id = PART_IDS.find(x => partStatus(x)[0] !== 'ok'); return id || 'A'; }
  async function setDone(v) { try { await API.setDone(v); S.me.done = v; msg(v ? 'Danke – als abgeschlossen gemeldet.' : 'Meldung zurückgenommen.'); viewStart(); } catch (e) { err(e); } }

  // ---------- Teil-Seite ----------
  function viewPart(id) {
    if (!PART_IDS.includes(id)) return viewStart();
    const part = P(id), idx = PART_IDS.indexOf(id);
    const d = id === 'C' ? migrateC(draftOf(id)) : draftOf(id);
    const save = () => LS.set(key(id, 'draft'), d);
    const rerender = () => { const y = window.scrollY; viewPart(id); window.scrollTo(0, y); };
    const mode = part.anon ? (LS.get(key(id, 'mode')) || 'named') : 'named';
    const showFn = LS.get(key(id, 'fn'), false);
    const sent = LS.get(key(id, 'sent'));
    const ro = !S.open;
    const pv = PART_IDS[idx - 1], nx = PART_IDS[idx + 1];
    const prev = pv ? el('a', { class: 'btn sec', href: '#teil-' + ltr(pv) }, '← ' + ltr(pv)) : el('span');
    const next = nx ? el('a', { class: 'btn sec', href: '#teil-' + ltr(nx) }, ltr(nx) + ' →') : el('a', { class: 'btn sec', href: '#start' }, 'Übersicht');

    const modeBox = part.anon ? el('div', { class: 'mode pol-next' },
      el('span', { class: 'label', text: 'Abgabe' }),
      el('div', { class: 'seg' },
        el('button', { 'aria-pressed': mode === 'named' ? 'true' : 'false', onclick: () => { LS.set(key(id, 'mode'), 'named'); rerender(); } }, 'Mit Namen'),
        el('button', { 'aria-pressed': mode === 'anon' ? 'true' : 'false', onclick: () => { LS.set(key(id, 'mode'), 'anon'); rerender(); } }, 'Anonym')),
      mode === 'anon' ? el('label', {}, el('input', { type: 'checkbox', checked: showFn, onchange: e => LS.set(key(id, 'fn'), e.target.checked) }), 'Funktion anzeigen (' + (fnLabels().join(', ') || 'in Teil A noch keine gewählt') + ')') : null,
      mode === 'anon' && (S.named[id] || (id === 'C' && S.named.E)) ? el('span', { class: 'small', text: id === 'C' && S.named.E
        ? 'Beim anonymen Absenden werden deine namentlichen Fassungen von Zeitstrahl und Retrospektive gelöscht.'
        : 'Beim anonymen Absenden wird deine namentliche Fassung dieses Teils gelöscht.' }) : null) : null;
    const changeBox = reviewNeeded(id) ? el('div', { class: 'hinweis' }, el('b', { text: 'Geändert seit Deiner Abgabe. ' }), CHANGE_TEXT[id] || '',
      ' Bitte prüfen und nochmals «Mit Namen speichern» – dann verschwindet der Hinweis.') : null;

    const head = titleRow({ icon: icon(id, 52, true), title: 'Teil ' + ltr(id) + ' – ' + part.t, desc: fill(part.d),
      extra: ro ? el('div', { class: 'confirm', text: 'Die Frist ist abgelaufen; Eingaben sind nicht mehr möglich.' }) : null });

    if (part.anon && mode === 'anon' && sent && !LS.get(key(id, 'draft'))) {
      shell('teil-' + id, stepsNav(id, true), head, modeBox,
        nachtrag(id) ? el('div', { class: 'hinweis' }, el('b', { text: 'Geändert seit Deiner Abgabe. ' }), CHANGE_TEXT[id] || '',
          ' Deine anonyme Abgabe bleibt, wie sie ist. Mit «Weiteren anonymen Eintrag erfassen» kannst Du einen Nachtrag abschicken – es genügen die neuen oder geänderten Punkte.') : null,
        el('div', { class: 'locked' }, 'Teil ' + ltr(id) + ' wurde am ' + dmy(sent) + ' anonym abgeschickt. Er lässt sich nicht mehr ändern. ',
          ro ? null : el('button', { class: 'sec', onclick: () => { LS.set(key(id, 'draft'), {}); rerender(); } }, 'Weiteren anonymen Eintrag erfassen')),
        msgs, el('div', { class: 'spread' }, prev, next));
      return;
    }

    const form = el('div', { class: 'card' }, part.anon ? null : el('div', { class: 'cardhead', text: id === 'H' ? 'Vertraulich – nur für Balthasar' : 'Deine Angaben' }), RENDER[id](d, save, rerender));
    if (ro) form.querySelectorAll('input,textarea,select,button').forEach(x => { x.disabled = true; });
    const actions = el('div', { class: 'actions' });
    if (!ro) {
      if (mode === 'named') {
        actions.append(el('button', { onclick: async () => {
          try {
            d.v = DATA_V;
            if (id === 'H') { const r = await API.saveConfidential(d); S.confidential = { data: d, updated: r.updated }; }
            else { const r = await API.saveNamed(id, d); S.named[id] = { data: d, updated: r.updated }; }
            await afterMergeE(id, d);
            LS.del(key(id, 'draft')); msg('Teil ' + ltr(id) + ' gespeichert.'); rerender();
          } catch (e) { err(e); }
        } }, id === 'H' ? 'Vertraulich speichern' : 'Mit Namen speichern'));
      } else {
        const confirmBox = el('div', { class: 'confirm', hidden: true },
          el('span', { text: 'Anonym abschicken? Danach lässt sich dieser Eintrag nicht mehr ändern.' }),
          el('button', { onclick: async () => {
            try {
              d.v = DATA_V;
              await API.sendAnon(id, d, LS.get(key(id, 'fn'), false) ? fnLabels().join(', ') : null);
              if (S.named[id]) { await API.deleteNamed(id); delete S.named[id]; }
              await afterMergeE(id, d);
              LS.set(key(id, 'sent'), new Date().toISOString().slice(0, 10)); LS.set(key(id, 'sentv'), DATA_V); LS.del(key(id, 'draft'));
              msg('Teil ' + ltr(id) + ' anonym abgeschickt.'); rerender();
            } catch (e) { err(e, true); }
          } }, 'Ja, anonym abschicken'),
          el('button', { class: 'sec', onclick: () => { confirmBox.hidden = true; } }, 'Abbrechen'));
        actions.append(confirmBox, el('button', { onclick: () => { confirmBox.hidden = false; } }, 'Anonym abschicken'));
      }
    }
    shell('teil-' + id, stepsNav(id, true), head, modeBox, changeBox, form, msgs, el('div', { class: 'spread' }, prev, actions, next));
    if (id === 'C') setTimeout(() => mapInit(d, save, rerender), 0);
  }
  // Die bisherige Retrospektive (intern E) steckt nach der Übernahme in C: namentliche Fassung und Entwurf von E entfernen
  async function afterMergeE(id, d) {
    if (id !== 'C' || !d.mergedE) return;
    if (S.named.E) { await API.deleteNamed('E'); delete S.named.E; }
    LS.del(key('E', 'draft'));
  }
  const CHANGE_TEXT = {
    B: '«Luftraum & Operations» und «Sicherheit, Terrain & Konkurrenz» sind je in zwei Themenfelder geteilt; die Landephase ist neu im Zeitstrahl (Teil C). Deine bisherige Bewertung steht als Hinweis unter den neuen Feldern.',
    C: 'Zeitstrahl und Retrospektive sind zusammengelegt und nach Fahrtphasen und Notion-Einträgen gegliedert. Deine bisherigen Markierungen und Retrospektive-Einträge sind übernommen; grüne als «Beibehalten», rote als «Vermeiden» – bitte die Kategorie prüfen.',
    F: 'Neu steht zuerst die Frage, ob Du Runbooks während der Fahrt überhaupt genutzt hast – und falls nicht, warum und was gefehlt hätte.'
  };

  // ---------- Formularbausteine ----------
  const ta = (obj, k, save, ph) => el('textarea', { placeholder: ph || '', value: obj[k] || '', oninput: e => { obj[k] = e.target.value; save(); } });
  const tx = (obj, k, save, ph) => el('input', { type: 'text', placeholder: ph || '', value: obj[k] || '', oninput: e => { obj[k] = e.target.value; save(); } });
  const q = (title, ...rest) => el('div', { class: 'q' }, el('div', { class: 'qt', text: title }), ...rest);
  function choice(obj, k, opts, save, rr) {
    return el('div', { class: 'chips' }, vis(opts).map(o => el('button', { class: 'chip', 'aria-pressed': obj[k] === o.id ? 'true' : 'false', onclick: () => { obj[k] = obj[k] === o.id ? '' : o.id; save(); rr(); } }, o.t)));
  }
  function sel(value, opts, onchange) { return el('select', { onchange: e => onchange(e.target.value) }, opts.map(o => el('option', { value: o.id, selected: o.id === value ? true : null }, o.t))); }

  // Teil B: Felder, die bis 0.2.9 zusammengefasst waren (Antworten bleiben an der alten Kennung)
  const LEGACY_B = { '4a': '4', '4b': '4', '5a': '5', '5b': '5' };
  const rateText = o => (o.r === 0 ? 'k. A.' : o.r !== undefined && o.r !== null ? String(o.r) : '–') + (o.k ? ' – «' + o.k + '»' : '');

  // ---------- Teil C: Zeitstrahl & Retrospektive (seit 0.3.0; vereint die bisherigen Teile C und E) ----------
  const UEB = 'X';                                                     // «Ganze Fahrt / übergreifend»
  const KAT_COL = { beibehalten: 'g', kudos: 'g', vermeiden: 'r', tun: 'b', ideen: 'n' };
  const katCol = id => id ? (KAT_COL[id] || 'n') : 'o';
  const COL = { g: '#1f8a4c', r: '#c0392b', b: '#1d4ed8', n: '#64748b', o: '#94a3b8' };
  const PH_COL = { S: '#1e3a8a', T1: '#d97706', N: '#6b21a8', T2: '#0f766e', L: '#C00000' };
  const bezKey = b => b.p + '|' + b.z;
  // Übernahme: alte Markierungen (grün/rot) und Einträge der bisherigen Retrospektive (intern E)
  function migrateC(d) {
    if (d.v >= DATA_V) return d;
    d.eintraege = d.eintraege || [];
    (d.marken || []).forEach(m => d.eintraege.push({ phase: m.phase || UEB, kat: m.farbe === 'r' ? 'vermeiden' : 'beibehalten', bereich: '', bez: '',
      zeit: m.zeit || '', text: m.text || '', pruefen: m.farbe === 'r' ? 'r' : 'g' }));
    delete d.marken;
    const e = LS.get(key('E', 'draft')) || (S.named.E ? clone(S.named.E.data) : null);
    if (e && (e.eintraege || []).length) {
      e.eintraege.forEach(x => d.eintraege.push({ phase: UEB, kat: x.kat || '', bereich: x.bereich || '', bez: '', zeit: '', text: x.text || '' }));
      d.mergedE = true;
    }
    d.v = DATA_V;
    return d;
  }

  // Karte (Leaflet, OpenStreetMap) – wird nur in Teil C geladen
  const MAP = { map: null, track: null, loading: null, view: null, focus: null };
  function loadLeaflet() {
    if (window.L && window.L.map) return Promise.resolve();
    if (!MAP.loading) MAP.loading = new Promise((res, rej) => {
      document.head.append(el('link', { rel: 'stylesheet', href: './vendor/leaflet/leaflet.css?v=1.9.4' }));
      const sc = document.createElement('script'); sc.src = './vendor/leaflet/leaflet.js?v=1.9.4';
      sc.onload = res; sc.onerror = () => { MAP.loading = null; rej(new Error('Die Karte konnte nicht geladen werden.')); };
      document.head.append(sc);
    });
    return MAP.loading;
  }
  function decodePl(str) {
    const out = []; let i = 0, lat = 0, lon = 0;
    while (i < str.length) {
      for (let k = 0; k < 2; k++) {
        let sh = 0, r = 0, b;
        do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
        const v = r & 1 ? ~(r >> 1) : r >> 1;
        if (k === 0) lat += v; else lon += v;
      }
      out.push([lat / 1e5, lon / 1e5]);
    }
    return out;
  }
  async function loadTrack() {
    if (MAP.track) return MAP.track;
    const r = await fetch('./data/track-gb26.json?v=' + CFG.version);
    if (!r.ok) throw new Error('Die Trajektorie konnte nicht geladen werden.');
    const j = await r.json(), pts = decodePl(j.pl), t0 = Date.parse(j.t0), t1 = Date.parse(j.t1);
    const ts = pts.map((_, i) => i < pts.length - 1 ? t0 + i * j.step * 1000 : t1);
    MAP.track = { pts, ts, t0, t1, off: (j.lt_offset_min || 0) * 60000, phasen: j.phasen.map(p => ({ id: p.id, kurz: p.kurz, bis: Date.parse(p.bis) })) };
    return MAP.track;
  }
  const phaseAt = (tr, t) => (tr.phasen.find(p => t <= p.bis) || tr.phasen[tr.phasen.length - 1]).id;
  const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  function ltText(tr, t) { const d = new Date(t + tr.off), z = n => String(n).padStart(2, '0'); return WD[d.getUTCDay()] + ' ' + z(d.getUTCDate()) + '.' + z(d.getUTCMonth() + 1) + '. ' + z(d.getUTCHours()) + ':' + z(d.getUTCMinutes()); }
  // Zeit eines Bezugspunkts («Sa 29.08. 08:30 LT») → Zeitpunkt; nur mit Uhrzeit und innerhalb der Fahrt
  function bezTime(tr, z) {
    const m = /(\d{1,2})\.(\d{1,2})\.\s*(\d{1,2}):(\d{2})/.exec(z || '');
    if (!m) return null;
    const t = Date.UTC(new Date(tr.t0).getUTCFullYear(), +m[2] - 1, +m[1], +m[3], +m[4]) - tr.off;
    return t >= tr.t0 && t <= tr.t1 ? t : null;
  }
  function posAt(tr, t) {
    let lo = 0, hi = tr.ts.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (tr.ts[mid] <= t) lo = mid; else hi = mid; }
    const w = tr.ts[hi] > tr.ts[lo] ? (t - tr.ts[lo]) / (tr.ts[hi] - tr.ts[lo]) : 0, a = tr.pts[lo], b = tr.pts[hi];
    return [a[0] + w * (b[0] - a[0]), a[1] + w * (b[1] - a[1])];
  }
  function mapShowPhase(pid) {
    const tr = MAP.track, m = MAP.map; if (!tr || !m) return;
    const pts = tr.pts.filter((_, i) => phaseAt(tr, tr.ts[i]) === pid);
    if (pts.length) m.fitBounds(pts, { padding: [24, 24] });
    const box = document.getElementById('cmap'); if (box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function mapInit(d, save, rr) {
    const box = document.getElementById('cmap'); if (!box) return;
    try { await Promise.all([loadLeaflet(), loadTrack()]); } catch (e) { box.replaceChildren(el('p', { class: 'note', text: e.message })); return; }
    if (!document.body.contains(box)) return;
    const Lf = window.L, tr = MAP.track;
    if (MAP.map) { try { MAP.map.remove(); } catch (e) { /* alte Karte schon weg */ } }
    box.replaceChildren();
    const map = MAP.map = Lf.map(box, { scrollWheelZoom: false, zoomSnap: 0.5 });
    // OpenStreetMap verlangt einen Referer; die Seite sendet sonst keinen (index.html: no-referrer). Nur die Kacheln
    // erhalten deshalb den Ursprung «https://gb26debrief.wicki.aero/» – keinen Pfad, keine Adresse mit Kennung.
    Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 14, referrerPolicy: 'strict-origin',
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    const newAt = t => {
      const p = posAt(tr, t);
      d.eintraege.push({ phase: phaseAt(tr, t), kat: '', bereich: '', bez: '', zeit: ltText(tr, t), text: '', pos: [+p[0].toFixed(5), +p[1].toFixed(5)] });
      MAP.focus = d.eintraege.length - 1; save(); rr();
    };
    // Trajektorie je Phase eingefärbt; Klick nahe der Linie legt einen Eintrag an
    let seg = [], cur = null;
    const flush = () => { if (seg.length > 1) Lf.polyline(seg, { color: PH_COL[cur] || '#334155', weight: 4, opacity: .9 }).addTo(map); };
    tr.pts.forEach((p, i) => { const ph = phaseAt(tr, tr.ts[i]); if (ph !== cur) { if (seg.length) { seg.push(p); flush(); } seg = [p]; cur = ph; } else seg.push(p); });
    flush();
    map.on('click', ev => {
      const c = map.latLngToContainerPoint(ev.latlng); let best = -1, bd = Infinity;
      tr.pts.forEach((p, i) => { const q = map.latLngToContainerPoint(p), dd = (q.x - c.x) ** 2 + (q.y - c.y) ** 2; if (dd < bd) { bd = dd; best = i; } });
      if (best >= 0 && bd <= 30 * 30) newAt(tr.ts[best]); else msg('Bitte näher an die Trajektorie klicken.', 'warn', true);
    });
    // Notion-Einträge als weisse Punkte
    (C.bezugspunkte || []).forEach(b => {
      const t = bezTime(tr, b.z); if (t === null) return;
      Lf.circleMarker(posAt(tr, t), { radius: 5, color: '#231F20', weight: 1.5, fillColor: '#fff', fillOpacity: 1 }).addTo(map)
        .bindTooltip(b.z + ' – ' + b.t).on('click', e => { Lf.DomEvent.stop(e); const p = posAt(tr, t);
          d.eintraege.push({ phase: b.p, kat: '', bereich: '', bez: bezKey(b), zeit: b.z.replace(/\s*LT$/, ''), text: '', pos: [+p[0].toFixed(5), +p[1].toFixed(5)] });
          MAP.focus = d.eintraege.length - 1; save(); rr(); });
    });
    // eigene Einträge mit Ort als farbige Punkte
    d.eintraege.forEach((x, i) => {
      if (!x.pos) return;
      Lf.circleMarker(x.pos, { radius: 7, color: '#fff', weight: 2, fillColor: COL[katCol(x.kat)], fillOpacity: 1 }).addTo(map)
        .bindTooltip((x.zeit ? x.zeit + ' – ' : '') + (x.text ? x.text.slice(0, 80) : 'neuer Eintrag'))
        .on('click', e => { Lf.DomEvent.stop(e); const r = document.getElementById('ce-' + i); if (r) { r.scrollIntoView({ behavior: 'smooth', block: 'center' }); r.classList.add('flash'); setTimeout(() => r.classList.remove('flash'), 1200); } });
    });
    if (MAP.view) map.setView(MAP.view.c, MAP.view.z); else map.fitBounds(tr.pts, { padding: [16, 16] });
    map.on('moveend', () => { MAP.view = { c: map.getCenter(), z: map.getZoom() }; });
    const lg = document.getElementById('cmap-legend');
    if (lg) lg.replaceChildren(...tr.phasen.map(p => el('button', { class: 'ghost small', onclick: () => mapShowPhase(p.id) },
      el('span', { class: 'sw', style: 'background:' + (PH_COL[p.id] || '#334155') }), p.kurz)));
    // «Auf der Karte zeigen» bei den Phasen nachträglich einblenden (die Spur war beim ersten Aufbau noch nicht geladen)
    tr.phasen.forEach(p => { const h = document.querySelector('#ph-' + p.id + ' .spread'); if (h && h.children.length < 2) h.append(el('button', { class: 'ghost small', onclick: () => mapShowPhase(p.id) }, 'Auf der Karte zeigen')); });
    if (MAP.focus !== null) {
      const r = document.getElementById('ce-' + MAP.focus); MAP.focus = null;
      if (r) { r.scrollIntoView({ behavior: 'smooth', block: 'center' }); const t = r.querySelector('textarea'); if (t) setTimeout(() => t.focus({ preventScroll: true }), 300); }
    }
  }

  const RENDER = {
    A(d, save, rr) {
      d.funktionen = d.funktionen || [];
      return el('div', { class: 'stack' },
        q(C.a.funktion_frage, el('div', { class: 'qd', text: C.a.funktion_hinweis }),
          el('div', { class: 'chips' }, vis(C.funktionen).map(f => el('button', { class: 'chip', 'aria-pressed': d.funktionen.includes(f.id) ? 'true' : 'false', onclick: () => { d.funktionen = d.funktionen.includes(f.id) ? d.funktionen.filter(x => x !== f.id) : d.funktionen.concat(f.id); save(); rr(); } }, f.t))),
          tx(d, 'andere', save, C.a.andere_ph)),
        q(C.a.teilnahme_frage, choice(d, 'teilnahme', C.a.teilnahme, save, rr)));
    },
    B(d, save, rr) {
      d.felder = d.felder || {};
      return el('div', {}, vis(C.felder).map((fd, i) => {
        const f = d.felder[fd.id] = d.felder[fd.id] || {};
        const alt = LEGACY_B[fd.id], old = alt && d.felder[alt];
        return el('div', { class: 'q' },
          el('div', { class: 'qt', text: (i + 1) + '  ' + fd.t }), el('div', { class: 'qd', text: fd.d || '' }),
          old && (old.r !== undefined || old.k) ? el('p', { class: 'note chk', text: 'Bisher zusammen bewertet als «' + label(C.felder, alt) + '»: ' + rateText(old) }) : null,
          el('div', { class: 'rate' }, [1, 2, 3, 4, 5, 0].map(v => el('button', { 'aria-pressed': f.r === v ? 'true' : 'false', onclick: () => { f.r = f.r === v ? undefined : v; save(); rr(); } }, v === 0 ? 'k. A.' : String(v)))),
          ta(f, 'k', save, 'Kommentar'));
      }));
    },
    C(d, save, rr) {
      d.eintraege = d.eintraege || [];
      const ph = vis(C.phasen), phIds = new Set(ph.map(p => p.id));
      const K = [{ id: '', t: '– Kategorie –' }].concat(vis(C.kategorien)), Bq = [{ id: '', t: '– Bereich –' }].concat(vis(C.bereiche));
      const PH = ph.concat([{ id: UEB, t: 'Ganze Fahrt / übergreifend' }]);
      const add = o => () => { d.eintraege.push(Object.assign({ phase: UEB, kat: '', bereich: '', bez: '', zeit: '', text: '' }, o)); MAP.focus = d.eintraege.length - 1; save(); rr(); };
      const landB = (draftOf('B').felder || {})['6'];
      const row = (x, i) => {
        const bez = (C.bezugspunkte || []).filter(b => b.p === x.phase).map(b => ({ id: bezKey(b), t: b.z + ' – ' + b.t }));
        return el('div', { class: 'item entry k-' + katCol(x.kat), id: 'ce-' + i },
          el('div', { class: 'stack' },
            sel(phIds.has(x.phase) ? x.phase : UEB, PH, v => { x.phase = v; x.bez = ''; save(); rr(); }),
            sel(x.kat, K, v => { x.kat = v; delete x.pruefen; save(); rr(); }),
            sel(x.bereich, Bq, v => { x.bereich = v; save(); }),
            bez.length ? sel(x.bez, [{ id: '', t: '– ohne Notion-Eintrag –' }].concat(bez), v => { x.bez = v; save(); }) : null),
          el('div', { class: 'stack' },
            x.pruefen ? el('div', { class: 'small chk' }, 'Bisher ' + (x.pruefen === 'r' ? 'rot' : 'grün') + ' markiert – bitte Kategorie prüfen. ',
              el('button', { class: 'ghost small', onclick: () => { delete x.pruefen; save(); rr(); } }, 'passt')) : null,
            tx(x, 'zeit', save, 'Zeitpunkt (optional, z. B. So 30.08. 14:00)'),
            ta(x, 'text', save, 'Was genau? Je Eintrag ein Gedanke.'),
            x.pos ? el('div', { class: 'small muted' }, 'Ort auf der Karte gesetzt. ', el('button', { class: 'ghost small', onclick: () => { delete x.pos; save(); rr(); } }, 'Ort entfernen')) : null),
          el('button', { class: 'ghost', title: 'Entfernen', onclick: () => { d.eintraege.splice(i, 1); save(); rr(); } }, '✕'));
      };
      const all = d.eintraege.map((x, i) => [x, i]);
      return el('div', { class: 'stack' },
        el('div', { class: 'mapcard' },
          el('div', { class: 'spread' }, el('b', { text: 'Karte der Fahrt' }), el('div', { class: 'legend', id: 'cmap-legend' })),
          el('div', { id: 'cmap', class: 'cmap' }, el('p', { class: 'note', text: 'Karte wird geladen …' })),
          el('p', { class: 'small muted', text: 'Klick auf die Trajektorie: neuer Eintrag an dieser Stelle (Phase und Zeit werden übernommen). Klick auf einen weissen Punkt: Eintrag zum Notion-Eintrag. Farbige Punkte: Deine Einträge.' })),
        PH.map(p => {
          const items = all.filter(([x]) => p.id === UEB ? !phIds.has(x.phase) || x.phase === UEB : x.phase === p.id);
          const bez = p.id === UEB ? [] : (C.bezugspunkte || []).filter(b => b.p === p.id);
          return el('div', { class: 'phasebox', id: 'ph-' + p.id },
            el('div', { class: 'spread' }, el('h3', { text: p.t }),
              MAP.track && MAP.track.phasen.some(q => q.id === p.id) ? el('button', { class: 'ghost small', onclick: () => mapShowPhase(p.id) }, 'Auf der Karte zeigen') : null),
            p.id === 'L' ? el('p', { class: 'note', text: 'Hierhin gehört auch die Landephase: Landevorbereitung, Landeanfahrt, Arbeiten nach der Landung.' +
              (landB && (landB.r !== undefined || landB.k) ? ' Deine bisherige Bewertung in Teil B: ' + rateText(landB) : '') }) : null,
            bez.length ? el('ul', { class: 'bez' }, bez.map(b => el('li', {}, el('span', { class: 't', text: b.z }), el('span', { class: 'bt', text: b.t }),
              el('button', { class: 'ghost small', onclick: add({ phase: p.id, bez: bezKey(b), zeit: b.z.replace(/\s*LT$/, '') }) }, '+ Eintrag')))) : null,
            items.length ? el('div', { class: 'stack' }, items.map(([x, i]) => row(x, i))) : null,
            el('div', {}, el('button', { class: 'sec', onclick: add({ phase: p.id }) }, p.id === UEB ? '+ Eintrag zur ganzen Fahrt' : '+ Eintrag zu dieser Phase')));
        }));
    },
    D(d, save, rr) {
      d.antw = d.antw || {};
      const fn = fnIds(), sets = vis(C.fragen);
      if (!d.sets) d.sets = sets.filter(s => (s.fn || []).some(f => fn.includes(f))).map(s => s.id);
      return el('div', { class: 'stack' },
        q('Fragenblöcke', el('div', { class: 'qd', text: fn.length ? 'Vorgewählt nach Teil A: ' + fnLabels().join(', ') : 'In Teil A ist noch keine Funktion gewählt – Blöcke hier wählen.' }),
          el('div', { class: 'chips' }, sets.map(s => el('button', { class: 'chip', 'aria-pressed': d.sets.includes(s.id) ? 'true' : 'false', onclick: () => { d.sets = d.sets.includes(s.id) ? d.sets.filter(x => x !== s.id) : d.sets.concat(s.id); save(); rr(); } }, s.t)))),
        sets.filter(s => d.sets.includes(s.id)).map(s => { const a = d.antw[s.id] = d.antw[s.id] || {}; return el('div', { class: 'stack' }, el('h3', { text: s.t }), vis(s.q).map(x => q(x.t, ta(a, x.id, save)))); }));
    },
    E(d, save, rr) {
      d.eintraege = d.eintraege || [];
      const K = vis(C.kategorien), Bq = vis(C.bereiche);
      return el('div', { class: 'stack' },
        d.eintraege.length ? null : el('p', { class: 'note', text: 'Noch kein Eintrag. Je Eintrag ein Gedanke.' }),
        d.eintraege.map((x, i) => el('div', { class: 'item' },
          sel(x.kat, C.kategorien, v => { x.kat = v; save(); }),
          sel(x.bereich, C.bereiche, v => { x.bereich = v; save(); }),
          ta(x, 'text', save, 'Was genau?'),
          el('button', { class: 'ghost', title: 'Entfernen', onclick: () => { d.eintraege.splice(i, 1); save(); rr(); } }, '✕'))),
        el('div', { class: 'row' }, K.map(k => el('button', { class: 'sec', onclick: () => { d.eintraege.push({ kat: k.id, bereich: (Bq[0] || {}).id, text: '' }); save(); rr(); } }, '+ ' + k.t))));
    },
    F(d, save, rr) {
      d.rb = d.rb || {};
      const R = C.rb || {};
      let grp = null;
      const multi = (k, opts) => el('div', { class: 'chips' }, vis(opts).map(o => el('button', { class: 'chip', 'aria-pressed': (d[k] || []).includes(o.id) ? 'true' : 'false',
        onclick: () => { d[k] = d[k] || []; const j = d[k].indexOf(o.id); if (j < 0) d[k].push(o.id); else d[k].splice(j, 1); save(); rr(); } }, o.t)));
      const intro = el('div', { class: 'stack' },
        q(R.nutzung_frage || 'Runbooks genutzt?', choice(d, 'nutzung', R.nutzung || [], save, rr)),
        d.nutzung === 'nein' || d.nutzung === 'einzelne' ? q(R.warum_frage || 'Warum nicht?', multi('warum', R.warum || []), ta(d, 'warum_text', save, R.warum_ph || '')) : null,
        q(R.fehlte_frage || 'Was hätte gefehlt?', ta(d, 'fehlte', save)));
      const table = el('div', { class: 'tablewrap' }, el('table', { class: 'grid' },
        el('thead', {}, el('tr', {}, el('th', { text: 'Runbook' }), el('th', { text: 'Genutzt' }), el('th', { text: 'Tauglich' }), el('th', { text: 'Anpassung nötig' }))),
        el('tbody', {}, vis(C.runbooks).map(rb => {
          const r = d.rb[rb.id] = d.rb[rb.id] || {};
          const rows = [];
          if (rb.g !== grp) { grp = rb.g; rows.push(el('tr', {}, el('td', { colspan: '4', class: 'label', text: rb.g }))); }
          rows.push(el('tr', {},
            el('td', { text: rb.t }),
            el('td', {}, el('div', { class: 'seg' }, ['ja', 'nein', '?'].map(v => el('button', { 'aria-pressed': r.g === v ? 'true' : 'false', title: v === '?' ? 'weiss nicht' : v, onclick: () => { r.g = r.g === v ? undefined : v; save(); rr(); } }, v)))),
            el('td', {}, el('div', { class: 'rate' }, [1, 2, 3, 4, 5].map(v => el('button', { 'aria-pressed': r.t === v ? 'true' : 'false', onclick: () => { r.t = r.t === v ? undefined : v; save(); rr(); } }, String(v))))),
            el('td', {}, el('div', { class: 'stack' }, el('label', {}, el('input', { type: 'checkbox', checked: !!r.a, onchange: e => { r.a = e.target.checked; save(); } }), 'ja'), tx(r, 's', save, 'Stichwort')))));
          return rows;
        }))));
      return el('div', { class: 'stack' }, intro, d.nutzung === 'nein'
        ? el('details', {}, el('summary', { text: 'Tabelle der Runbooks trotzdem ausfüllen' }), table)
        : el('div', { class: 'stack' }, el('div', { class: 'qt', text: 'Je Runbook' }), table));
    },
    G(d, save) { return el('div', {}, vis(C.g).map(x => q(x.t, ta(d, x.id, save)))); },
    H(d, save, rr) {
      const H = C.h;
      return el('div', {},
        q(H.bereitschaft_frage, choice(d, 'bereitschaft', H.bereitschaft, save, rr)),
        q(H.rolle_frage, tx(d, 'rolle', save)),
        q(H.verf_frage, choice(d, 'verf', H.verf, save, rr), tx(d, 'verf_text', save, H.verf_ph)),
        q(H.trainings_frage, tx(d, 'trainings', save)),
        q(H.voraus_frage, ta(d, 'voraus', save)),
        q(H.anliegen_frage, ta(d, 'anliegen', save)));
    }
  };

  // ---------- Gemeinsam ----------
  async function viewShared() {
    shell('gemeinsam', el('h1', { text: 'Links und Infos zum Debriefing' }), el('div', { class: 'card', text: 'Wird geladen …' }));
    let docs = [];
    try { docs = await API.docs(); } catch (e) { err(e); }
    const ed = S.me.editor;   // Admin und Redaktion: Unterlagen hinzufügen und entfernen
    const rmBtn = x => {
      const ok = el('span', { hidden: true },
        el('button', { class: 'danger', onclick: async () => { try { await API.deleteDoc(x.id); msg('Unterlage «' + x.title + '» entfernt.', 'warn'); viewShared(); } catch (e) { err(e); } } }, 'Ja, entfernen'),
        el('button', { class: 'ghost', onclick: () => { ok.hidden = true; } }, 'Abbrechen'));
      return el('span', {}, el('button', { class: 'ghost', onclick: () => { ok.hidden = false; } }, 'entfernen'), ok);
    };
    const nd = { title: '', url: '', body: '' };
    shell('gemeinsam', titleRow({ title: 'Links und Infos zum Debriefing', cls: 'start short' }),
      el('div', { class: 'card stack pol-next' }, el('h2', { text: 'Unterlagen' }),
        docs.length ? el('ul', {}, docs.map(x => el('li', {}, x.url ? el('a', { href: x.url, target: '_blank', rel: 'noopener', text: x.title }) : el('b', { text: x.title }), ed ? [' ', rmBtn(x)] : null, x.body ? el('div', { class: 'small', style: 'white-space:pre-wrap', text: x.body }) : null)))
          : el('p', { class: 'note', text: 'Noch keine Unterlagen.' }),
        ed ? el('details', {}, el('summary', { text: '+ Unterlage hinzufügen' }),
          el('div', { class: 'stack', style: 'margin-top:10px' },
            el('div', { class: 'row' }, tx(nd, 'title', () => {}, 'Titel'), tx(nd, 'url', () => {}, 'Link https://… (optional)')),
            ta(nd, 'body', () => {}, 'Text (optional)'),
            el('div', {}, el('button', { class: 'sec', onclick: async () => { try { await API.addDoc(nd); msg('Unterlage «' + nd.title + '» hinzugefügt.'); viewShared(); } catch (e) { err(e); } } }, 'Hinzufügen')),
            el('p', { class: 'note', text: 'Sichtbar für alle Teilnehmenden. Ein Link führt auf eine Seite ausserhalb der App (z. B. Notion, Dropbox); dort gelten deren Zugriffsrechte.' }))) : null),
      el('div', { class: 'card stack' }, el('h2', { text: 'Ablauf 18.12.2026' }),
        el('p', { class: 'note' }, 'Traktanden im Einzelnen und die Auswertung der Vorbereitung: ', el('a', { href: '#preread', text: 'Pre-Read und Traktandenliste' }), '.'),
        el('table', { class: 'grid' }, el('tbody', {}, (C.ablauf || []).map(a => el('tr', {}, el('td', { class: 'mono', text: a.z }), el('td', { text: a.t })))))),
      el('div', { class: 'card stack' }, el('h2', { text: 'Ergebnisse und Live-Ansicht' }), el('p', { class: 'note', text: fill(C.texte.gemeinsam_ergebnisse) })));
  }

  // ---------- Pre-Read (gemeinsam bearbeitbar) ----------
  // Einfache Auszeichnung: ### Zwischentitel, - Aufzählung, | Tabelle |, **fett**. Aufbau über el(), kein innerHTML.
  function mdInline(t) {
    return String(t).split(/(\*\*[^*]+\*\*|https:\/\/[^\s)]+)/).map(x =>
      /^\*\*/.test(x) ? el('b', { text: x.slice(2, -2) }) : /^https:\/\//.test(x) ? el('a', { href: x, target: '_blank', rel: 'noopener', text: x }) : x);
  }
  function mdBlocks(src) {
    const out = [], lines = String(src || '').replace(/\r/g, '').split('\n');
    let i = 0;
    const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) { i++; continue; }
      if (/^#{2,4}\s/.test(l)) { out.push(el('h3', {}, mdInline(l.replace(/^#+\s*/, '')))); i++; continue; }
      if (/^\s*[-•]\s+/.test(l)) {
        const ul = el('ul', {});
        while (i < lines.length && /^\s*[-•]\s+/.test(lines[i])) { ul.append(el('li', {}, mdInline(lines[i].replace(/^\s*[-•]\s+/, '')))); i++; }
        out.push(ul); continue;
      }
      if (/^\s*\|/.test(l)) {
        const rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|?\s*$/.test(lines[i])) rows.push(cells(lines[i])); i++; }
        out.push(el('div', { class: 'tblwrap' }, el('table', { class: 'grid wk' },
          el('thead', {}, el('tr', {}, (rows[0] || []).map(c => el('th', {}, mdInline(c))))),
          el('tbody', {}, rows.slice(1).map(r => el('tr', {}, r.map(c => el('td', {}, mdInline(c)))))))));
        continue;
      }
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^#{2,4}\s|^\s*[-•]\s+|^\s*\|/.test(lines[i])) { para.push(lines[i]); i++; }
      out.push(el('p', {}, mdInline(para.join(' '))));
    }
    return out;
  }
  // Wortweiser Vergleich zweier Fassungen (längste gemeinsame Folge)
  function wordDiff(a, b) {
    const A = String(a).split(/(\s+)/).filter(x => x !== ''), B = String(b).split(/(\s+)/).filter(x => x !== '');
    const n = A.length, m = B.length, W = m + 1, L = new Uint16Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * W + j] = A[i] === B[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
    const out = []; let i = 0, j = 0;
    const push = (k, t) => { const last = out[out.length - 1]; if (last && last[0] === k) last[1] += t; else out.push([k, t]); };
    while (i < n && j < m) { if (A[i] === B[j]) { push('=', A[i]); i++; j++; } else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) push('-', A[i++]); else push('+', B[j++]); }
    while (i < n) push('-', A[i++]); while (j < m) push('+', B[j++]);
    return out;
  }
  const dtm = iso => new Date(iso).toLocaleString('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  let WK = { edit: null, add: null };   // Abschnitt in Bearbeitung
  async function viewPreread(keep) {
    if (!keep) { if (WK.edit || WK.add) dirty = false; WK = { edit: null, add: null }; shell('preread', el('h1', { text: 'Pre-Read und Traktandenliste' }), el('div', { class: 'card', text: 'Wird geladen …' })); }
    let W;
    let PK = [];
    try { [W, PK] = await Promise.all([API.wiki.get(), API.park().catch(() => [])]); } catch (e) { err(e); return; }
    const reload = () => viewPreread(true);
    const pkd = { text: '' };
    const parkCard = el('section', { class: 'card stack', id: 'parkplatz' }, el('h2', { text: 'Parkplatz' }),
      el('p', { text: 'Hinweise, Wünsche und Themen, die in keinem Abschnitt Platz haben oder für die am 18.12. die Zeit nicht reicht. Schon jetzt eintragen – der Parkplatz steht am Debriefing auf dem Beamer und wird dort weitergeführt.' }),
      PK.length ? el('div', { class: 'stack' }, PK.map(x => el('div', { class: 'pk' + (x.done ? ' done' : '') }, el('span', { text: x.text }), el('span', { class: 'small muted', text: ' · ' + x.by + ' · ' + dtm(x.at) }),
        S.me.admin ? el('button', { class: 'ghost noprint', onclick: async () => { try { await API.admin.deletePark(x.id); reload(); } catch (e) { err(e); } } }, 'entfernen') : null)))
        : el('p', { class: 'note', text: 'Noch nichts parkiert.' }),
      el('div', { class: 'stack noprint' }, ta(pkd, 'text', () => {}, 'Thema, Hinweis oder Wunsch (erscheint mit Deinem Namen)'),
        el('div', {}, el('button', { class: 'sec', onclick: async () => { try { await API.addPark(pkd.text); msg('Auf den Parkplatz gesetzt.'); reload(); } catch (e) { err(e); } } }, 'Parkieren'))));
    const notes = sid => W.notes.filter(n => n.sid === sid);
    const hint = 'Auszeichnung: ### Zwischentitel · - Aufzählung · **fett** · Tabellenzeile: | Spalte | Spalte |';
    function editor(x, isNew) {
      const d = { title: x.title || '', body: x.body || '' };
      const cancel = () => { WK = { edit: null, add: null }; dirty = false; reload(); };
      return el('div', { class: 'stack wkedit' },
        tx(d, 'title', () => { dirty = true; }, 'Titel des Abschnitts'),
        (() => { const t = ta(d, 'body', () => { dirty = true; }, 'Text'); t.style.minHeight = Math.min(520, 120 + d.body.split('\n').length * 20) + 'px'; return t; })(),
        el('p', { class: 'note', text: hint }),
        el('div', { class: 'row' },
          el('button', { onclick: async () => {
            try {
              if (isNew) await API.wiki.add(d.title, d.body, x.after); else await API.wiki.save(x.id, x.rev, d.title, d.body);
              WK = { edit: null, add: null }; dirty = false; msg(isNew ? 'Abschnitt hinzugefügt.' : 'Änderung gespeichert – sie ist für alle sichtbar und mit Deinem Namen vermerkt.'); reload();
            } catch (e) { err(e); }
          } }, 'Speichern'),
          el('button', { class: 'sec', onclick: cancel }, 'Abbrechen')),
        el('p', { class: 'note', text: 'Gespeichert wird mit Deinem Namen. Frühere Fassungen bleiben erhalten und lassen sich unter «Änderungen» ansehen.' }));
    }
    function section(x) {
      const ns = notes(x.id), box = el('div', { class: 'wkhist', hidden: true }), nd = { text: '' };
      const showHist = async () => {
        if (!box.hidden) { box.hidden = true; return; }
        try {
          const h = await API.wiki.hist(x.id);
          box.replaceChildren(el('h3', { text: 'Änderungen an diesem Abschnitt' }),
            ...(h.length < 2 ? [el('p', { class: 'note', text: 'Noch keine Änderungen – das ist die erste Fassung.' })] : h.slice(1).map((v, k) => el('div', { class: 'wkver' },
              el('div', { class: 'small muted', text: `Fassung ${v.rev} · ${v.by} · ${dtm(v.at)}` }),
              h[k].title !== v.title ? el('div', { class: 'small' }, 'Titel: ', el('del', { text: h[k].title }), ' ', el('ins', { text: v.title })) : null,
              el('div', { class: 'wkdiff' }, wordDiff(h[k].body, v.body).map(([t, w]) => t === '=' ? w : el(t === '+' ? 'ins' : 'del', { text: w }))))).reverse()));
          box.hidden = false;
        } catch (e) { err(e); }
      };
      const rm = el('span', { hidden: true },
        el('button', { class: 'danger small', onclick: async () => { try { await API.wiki.remove(x.id); msg('Abschnitt «' + x.title + '» entfernt.', 'warn'); reload(); } catch (e) { err(e); } } }, 'Ja, entfernen'),
        el('button', { class: 'ghost', onclick: () => { rm.hidden = true; } }, 'Abbrechen'));
      return [el('section', { class: 'card stack wksec', id: 'wk-' + x.id },
        WK.edit === x.id ? editor(x, false) : [
          el('div', { class: 'wkhead' }, el('h2', { text: x.title }),
            el('span', { class: 'noprint row' },
              x.rev > 1 ? el('span', { class: 'badge y', text: `geändert · ${x.by} · ${dtm(x.at)}` }) : null,
              el('button', { class: 'sec small', onclick: () => { WK = { edit: x.id, add: null }; reload(); } }, 'Bearbeiten'),
              el('button', { class: 'ghost', onclick: showHist }, 'Änderungen' + (x.rev > 1 ? ` (${x.rev - 1})` : '')),
              S.me.admin ? [el('button', { class: 'ghost', onclick: () => { rm.hidden = false; } }, 'entfernen'), rm] : null)),
          el('div', { class: 'wkbody' }, mdBlocks(x.body)),
          box,
          el('div', { class: 'wknotes' },
            ns.map(n => el('div', { class: 'wknote' }, el('div', { class: 'small muted' }, `${n.by} · ${dtm(n.at)} `,
              (n.mine || S.me.admin) ? el('button', { class: 'ghost noprint', onclick: async () => { try { await API.wiki.delNote(x.id, n.id); reload(); } catch (e) { err(e); } } }, 'entfernen') : null),
              el('div', { style: 'white-space:pre-wrap', text: n.text }))),
            el('details', { class: 'noprint' }, el('summary', { text: ns.length ? '+ Kommentar hinzufügen' : '+ Kommentar oder Input zu diesem Abschnitt' }),
              el('div', { class: 'stack', style: 'margin-top:8px' }, ta(nd, 'text', () => {}, 'Dein Input – sichtbar für alle, mit Deinem Namen'),
                el('div', {}, el('button', { class: 'sec', onclick: async () => { try { await API.wiki.note(x.id, nd.text); msg('Kommentar gespeichert.'); reload(); } catch (e) { err(e); } } }, 'Kommentar speichern')))))]),
        WK.add === x.id ? el('section', { class: 'card stack' }, el('h2', { text: 'Neuer Abschnitt' }), editor({ after: x.id }, true))
          : el('div', { class: 'wkadd noprint' }, el('button', { class: 'ghost', onclick: () => { WK = { edit: null, add: x.id }; reload(); } }, '+ Abschnitt hier einfügen'))];
    }
    const changed = W.sections.filter(x => x.rev > 1).length;
    shell('preread',
      titleRow({ title: 'Pre-Read und Traktandenliste', cls: 'start short' }),
      el('div', { class: 'card stack pol-next noprint' },
        !W.open && S.me.editor ? el('div', { class: 'hinweis' }, 'Entwurf: Im Moment sehen nur Admin und Redaktion das Pre-Read. ',
          S.me.admin ? el('button', { class: 'sec small', onclick: async () => { try { await API.wiki.setOpen(true); msg('Pre-Read für alle freigegeben.'); reload(); } catch (e) { err(e); } } }, 'Für alle freigeben') : null) : null,
        W.open && S.me.admin ? el('p', { class: 'note' }, 'Für alle freigegeben. ', el('button', { class: 'ghost', onclick: async () => { try { await API.wiki.setOpen(false); reload(); } catch (e) { err(e); } } }, 'Freigabe zurücknehmen')) : null,
        W.sections.length ? [
          el('p', { text: 'Das Pre-Read fasst die persönlichen Vorbereitungen zusammen. Es ist ein gemeinsames Arbeitspapier: Alle können jeden Abschnitt bearbeiten, Abschnitte einfügen und kommentieren. Jede Änderung ist mit Namen und Zeitpunkt sichtbar; frühere Fassungen gehen nicht verloren.' }),
          el('div', { class: 'row' },
            el('button', { class: 'sec', onclick: () => window.print() }, 'Drucken / als PDF speichern'),
            el('a', { class: 'btn sec', href: '#parkplatz', onclick: e => { e.preventDefault(); document.getElementById('parkplatz').scrollIntoView({ behavior: 'smooth' }); } }, 'Parkplatz' + (PK.length ? ` (${PK.length})` : '')),
            el('span', { class: 'note', text: `${changed} von ${W.sections.length} Abschnitten geändert · ${W.notes.length} Kommentare` }))]
          : el('p', { class: 'note', text: 'Das Pre-Read ist noch nicht freigegeben. Es erscheint hier, sobald es bereit ist.' })),
      W.sections.length ? parkCard : null,
      W.sections.map(section));
    if (!keep && location.hash.includes('~')) { const t = document.getElementById('wk-' + location.hash.split('~')[1]); if (t) t.scrollIntoView(); }
  }

  // ---------- Team GB27 (offene Übersicht; intern team27) ----------
  const T27 = {
    dabei: [['ja', 'ja', 'g'], ['einschr', 'ja, mit Einschränkungen', 'y'], ['offen', 'noch offen', ''], ['nein', 'nein', 'r']],
    woche: [['ganz', 'ganze Zeit', 'g'], ['teil', 'teilweise', 'y'], ['offen', 'noch offen', ''], ['nein', 'nicht verfügbar', 'r']],
    training: [['ja', 'ja', 'g'], ['teil', 'teilweise', 'y'], ['offen', 'noch offen', ''], ['nein', 'nein', 'r']]
  };
  async function viewTeam() {
    shell('team27', el('h1', { text: 'Team GB27' }), el('div', { class: 'card', text: 'Wird geladen …' }));
    let T, W = null;
    try { [T, W] = await Promise.all([API.team27(), API.wiki.get().catch(() => null)]); } catch (e) { err(e); return; }
    const mine = T.people.find(x => x.id === T.me), d = Object.assign({ dabei: '', woche: '', training: '', funktion: mine ? mine.funktion : '' }, mine && mine.entry || {});
    const sel = (k) => el('select', { onchange: e => { d[k] = e.target.value; } }, el('option', { value: '', text: '– bitte wählen –' }), T27[k].map(([v, t]) => { const o = el('option', { value: v, text: t }); if (d[k] === v) o.selected = true; return o; }));
    const bdg = (k, v) => { const x = T27[k].find(y => y[0] === v); return x ? el('span', { class: 'badge ' + x[2], text: x[1] }) : el('span', { class: 'muted small', text: '–' }); };
    const teams = [...new Set(T.people.map(x => x.team))];
    const cnt = list => { const c = k => list.filter(x => (x.entry ? x.entry.dabei : '') === k).length; return `${c('ja')} ja · ${c('einschr')} mit Einschränkungen · ${c('offen')} offen · ${c('nein')} nein · ${c('')} noch nicht eingetragen`; };
    const such = W && W.sections.find(x => x.id === 's17');
    shell('team27',
      titleRow({ title: 'Team GB27', cls: 'start short' }),
      el('div', { class: 'card stack pol-next' },
        el('p', { text: 'Wer ist beim GB27 in Münster (09.–18.09.2027) dabei, und wo haben wir Lücken? Diese Übersicht sehen alle im Team. Trag nur ein, was alle sehen dürfen – eine Begründung braucht es nicht. Am Debriefing schauen wir auf die Lücken je Funktion.' }),
        el('p', { class: 'note', text: 'Teil G der persönlichen Vorbereitung bleibt vertraulich. Übernommen wurde daraus einzig ein «ja» zur Bereitschaft; wer das betrifft, kann es hier ändern.' })),
      mine ? el('div', { class: 'card stack' }, el('h2', { text: 'Mein Eintrag' }),
        mine.entry && mine.entry.pre ? el('div', { class: 'hinweis', text: 'Dein «ja» aus der persönlichen Vorbereitung ist vorbefüllt. Bitte ergänzen oder ändern und speichern.' }) : null,
        el('div', { class: 't27form' },
          el('label', {}, 'Beim GB27 dabei', sel('dabei')),
          el('label', {}, 'Verfügbar 09.–18.09.2027', sel('woche')),
          el('label', {}, 'Trainingsfahrten und Probeläufe', sel('training')),
          el('label', {}, 'Funktion 2027', tx(d, 'funktion', () => {}, 'z. B. Meteo, Verfolger, Routing'))),
        el('div', {}, el('button', { onclick: async () => { try { await API.saveTeam27(d); msg('Eintrag gespeichert – für alle sichtbar.'); viewTeam(); } catch (e) { err(e); } } }, 'Speichern'))) : null,
      el('div', { class: 'card stack' }, el('h2', { text: 'Übersicht' }),
        el('p', { class: 'note', text: 'Gesamt: ' + cnt(T.people) }),
        teams.map(t => { const L = T.people.filter(x => x.team === t); return [
          el('h3', { text: t }), el('p', { class: 'note', text: cnt(L) }),
          el('div', { class: 'tblwrap' }, el('table', { class: 'grid wk' },
            el('thead', {}, el('tr', {}, ['Name', 'Funktion 2027', 'Dabei', '09.–18.09.', 'Training', 'Stand'].map(h => el('th', { text: h })))),
            el('tbody', {}, L.map(x => { const e = x.entry; return el('tr', {}, el('td', { text: x.name }), el('td', { text: (e && e.funktion) || x.funktion }),
              el('td', {}, e ? bdg('dabei', e.dabei) : el('span', { class: 'muted small', text: 'noch nicht eingetragen' })),
              el('td', {}, e ? bdg('woche', e.woche) : ''), el('td', {}, e ? bdg('training', e.training) : ''),
              el('td', { class: 'small muted', text: e ? dmy(e.updated) + (e.pre ? ' · vorbefüllt' : '') : '' })); }))))]; })),
      el('div', { class: 'card stack' }, el('h2', { text: 'Wen und was wir suchen' }),
        such ? [el('div', { class: 'wkbody' }, mdBlocks(such.body)), el('p', { class: 'note' }, 'Ergänzen und kommentieren im ', el('a', { href: '#preread~s17', text: 'Pre-Read, Abschnitt «' + such.title + '»' }), '.')]
          : el('p', { class: 'note', text: 'Die Liste erscheint hier, sobald das Pre-Read freigegeben ist.' })));
  }

  // ---------- Live-Abstimmung (ab 0.5.0) ----------
  // Handy: #live=<Code> (aus dem QR-Code, ohne persönlichen Link). Admin: #abstimmung (Fragen), #beamer (Anzeige).
  let LIVE_T = null, FILM_T = null;
  const liveStop = () => { if (LIVE_T) clearInterval(LIVE_T); LIVE_T = null; if (FILM_T) clearInterval(FILM_T); FILM_T = null; if (typeof BEAM !== 'undefined' && BEAM.key) { document.removeEventListener('keydown', BEAM.key); BEAM.key = null; } };
  const liveUrl = code => CFG.appUrl + '#live=' + code;
  let QRL = null;
  function loadQr() {
    if (window.qrcode) return Promise.resolve();
    if (!QRL) QRL = new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = './vendor/qrcode/qrcode.js?v=1.4.4'; sc.onload = res; sc.onerror = () => { QRL = null; rej(new Error('Der QR-Code konnte nicht geladen werden.')); }; document.head.append(sc); });
    return QRL;
  }
  async function qrImg(url, cell) {
    await loadQr(); const q = window.qrcode(0, 'M'); q.addData(url); q.make();
    return el('img', { class: 'qr', alt: 'QR-Code zur Abstimmung', src: q.createDataURL(cell || 8, 2) });
  }
  function viewLive(code) {
    liveStop();
    const K = 'gb26.live.pid';
    let pid = LS.get(K, null), people = null, poll = null, d = {}, lastKey = '', saveT = null, dead = false;
    const box = el('div', { class: 'stack' }), stat = el('span', { class: 'note' });
    const slideEl = el('b', { text: '–' });
    app.replaceChildren(el('main', { class: 'live' },
      el('div', { class: 'livehead' }, el('img', { src: './img/logo-gbts.png', alt: '' }), el('strong', { text: 'Debriefing GB26 · Abstimmung' })), box));
    const me = () => (people || []).find(x => x.id === pid);
    const used = () => Object.values(d).reduce((a, b) => a + b, 0);
    const send = () => { clearTimeout(saveT); stat.textContent = 'wird gespeichert …'; saveT = setTimeout(async () => {
      try { await API.live.vote(code, pid, poll.id, d); stat.textContent = '✓ gespeichert – ändern kannst Du, solange die Frage offen ist'; }
      catch (e) { stat.textContent = e.message; if (e.code === 'closed') tick(); } }, 250); };
    function render() {
      if (!people) return box.replaceChildren(el('div', { class: 'card', text: 'Wird geladen …' }));
      if (!me()) return box.replaceChildren(el('div', { class: 'card stack' }, el('h1', { text: 'Wer bist Du?' }),
        el('p', { class: 'note', text: 'Bitte einmal Deinen Namen antippen. Auf dem Beamer erscheinen nur die Summen, keine Namen.' }),
        el('div', { class: 'names' }, people.map(x => el('button', { class: 'sec', onclick: () => { pid = x.id; LS.set(K, pid); lastKey = ''; tick(); } }, x.name)))));
      const who = el('p', { class: 'note' }, me().name + ' · ', el('button', { class: 'ghost', onclick: () => { pid = null; LS.del(K); render(); } }, 'nicht ich'));
      const pk = { text: '' }, pkIn = ta(pk, 'text', () => {}, 'Thema, das heute keinen Platz hat');
      const park = el('details', { class: 'card' }, el('summary', { text: 'Thema auf den Parkplatz setzen' }), el('div', { class: 'stack', style: 'margin-top:8px' }, pkIn,
        el('div', {}, el('button', { class: 'sec', onclick: async () => { try { await API.live.park(code, pid, pk.text); pk.text = ''; pkIn.value = ''; park.open = false; stat2.textContent = '✓ Thema parkiert – es steht auf dem Beamer.'; } catch (e) { stat2.textContent = e.message; } } }, 'Parkieren')),
        el('p', { class: 'note', text: 'Erscheint mit Deinem Namen auf dem Beamer.' })));
      const stat2 = el('p', { class: 'note' });
      const idd = { text: '' }, idIn = ta(idd, 'text', () => {}, 'Idee, Input oder Massnahme');
      const idea = el('details', { class: 'card' }, el('summary', {}, 'Idee oder Input zur aktuellen Folie'), el('div', { class: 'stack', style: 'margin-top:8px' }, el('p', { class: 'note' }, 'Gerade auf dem Beamer: ', slideEl), idIn,
        el('div', {}, el('button', { class: 'sec', onclick: async () => { try { await API.live.idea(code, pid, idd.text); idd.text = ''; idIn.value = ''; idea.open = false; stat2.textContent = '✓ Idee gespeichert – sie steht bei der Folie auf dem Beamer.'; } catch (e) { stat2.textContent = e.message; } } }, 'Senden'))));
      if (!poll) return box.replaceChildren(el('div', { class: 'card stack' }, el('h1', { text: 'Hallo ' + me().name.split(' ')[0] }),
        el('p', { text: 'Im Moment ist keine Frage offen. Die nächste erscheint hier von selbst – lass die Seite einfach offen.' }), who), idea, park, stat2);
      const rest = el('b', {}), dots = el('span', { class: 'pdots' }), bar = el('div', { class: 'pbar' });
      const rows = poll.opts.map(o => {
        const n = el('span', { class: 'cnt' }), row = el('div', { class: 'opt' });
        const upd = () => { n.textContent = d[o.id] || 0; row.classList.toggle('on', !!d[o.id]); const u = used(), left = poll.points - u; rest.textContent = left; bar.classList.toggle('done', left === 0);
          dots.replaceChildren(...Array.from({ length: poll.points }, (_, i) => el('i', { class: i < u ? 'u' : '' }))); };
        const chg = k => { const v = (d[o.id] || 0) + k; if (v < 0 || (k > 0 && used() >= poll.points)) return; if (v) d[o.id] = v; else delete d[o.id]; rows.forEach(r => r.upd()); send(); };
        row.append(el('button', { class: 'sec pm', 'aria-label': 'Punkt wegnehmen', onclick: () => chg(-1) }, '−'), n,
          el('button', { class: 'pm', 'aria-label': 'Punkt geben', onclick: () => chg(1) }, '+'), el('span', { class: 'ot', text: o.t, onclick: () => chg(1) }));
        return { row, upd };
      });
      box.replaceChildren(el('div', { class: 'card stack' }, el('h1', { text: poll.title }),
        (bar.append(el('div', { class: 'pbig' }, 'Du hast ', el('b', { text: String(poll.points) }), ' Punkte · noch frei: ', rest), poll.points <= 12 ? dots : '', el('div', { class: 'small', text: 'Frei verteilen – auch mehrere Punkte auf dieselbe Antwort. Mit + und − ändern, gespeichert wird von selbst.' })), bar),
        rows.map(r => r.row), stat, who), idea, park, stat2);
      rows.forEach(r => r.upd());
    }
    async function tick() {
      if (dead) return;
      try {
        const j = await API.live.get(code, pid, !people);
        if (j.people) people = j.people;
        slideEl.textContent = j.slide || '–';
        const key = (pid || '') + '|' + (j.poll ? j.poll.id + JSON.stringify(j.poll.opts) + j.poll.points : '');
        if (key !== lastKey) { lastKey = key; poll = j.poll; d = j.mine || {}; stat.textContent = j.mine ? '✓ gespeichert – ändern kannst Du, solange die Frage offen ist' : ''; render(); }
      } catch (e) {
        if (e.status === 403) { dead = true; liveStop(); box.replaceChildren(el('div', { class: 'card stack' }, el('h1', { text: 'Code ungültig' }), el('p', { text: e.message }))); }
      }
    }
    render(); tick(); LIVE_T = setInterval(tick, 2500);
  }
  const POLL_ST = { neu: ['neu', ''], offen: ['offen', 'g'], zu: ['geschlossen', 'y'] };
  let PE = null;   // Frage in Bearbeitung
  async function viewLiveAdmin() {
    if (!S.me.editor) return viewStart();
    shell('abstimmung', el('h1', { text: 'Live-Abstimmung' }), el('div', { class: 'card', text: 'Wird geladen …' }));
    let L; try { L = await API.admin.live(); } catch (e) { err(e); return; }
    const re = () => viewLiveAdmin(), act = fn => async () => { try { await fn(); re(); } catch (e) { err(e); } };
    function editor(x) {
      const d = { title: x ? x.title : '', opts: x ? x.opts.map(o => o.t).join('\n') : '', points: String(x ? x.points : 3) };
      return el('div', { class: 'stack wkedit' }, tx(d, 'title', () => {}, 'Frage'), ta(d, 'opts', () => {}, 'Antworten – eine pro Zeile (2 bis 12)'),
        el('label', { class: 'row small' }, 'Punkte pro Person ', tx(d, 'points', () => {}, '3')),
        el('div', { class: 'row' }, el('button', { onclick: act(async () => {
          const opts = d.opts.split('\n').map(t => t.trim()).filter(Boolean).map((t, i) => ({ id: x && x.opts[i] ? x.opts[i].id : 'o' + (i + 1) + Date.now().toString(36).slice(-4), t }));
          const o = { title: d.title, opts, points: Number(d.points) || 3 };
          if (x) await API.admin.patchPoll(x.id, o); else await API.admin.addPoll(o); PE = null; }) }, 'Speichern'),
          el('button', { class: 'sec', onclick: () => { PE = null; re(); } }, 'Abbrechen')),
        x && x.voters ? el('p', { class: 'note', text: 'Achtung: Zu dieser Frage wurde schon abgestimmt. Antworten nur umformulieren, nicht umstellen – die Punkte hängen an der Zeile.' }) : null);
    }
    shell('abstimmung', titleRow({ title: 'Live-Abstimmung', cls: 'start short' }),
      el('div', { class: 'card stack pol-next' },
        el('p', { text: 'Am Debriefing: «Präsentation öffnen» führt mit Folien durch den Ablauf (Pfeiltasten); die Abstimmungen sind Folien darin, rechts stehen immer QR-Code und Parkplatz. Das Team scannt den QR-Code, wählt einmal den Namen und verteilt Punkte; die Balken wachsen live. Es ist immer nur eine Frage offen.' }),
        el('div', { class: 'row' }, el('a', { class: 'btn', href: '#beamer', onclick: openBeam }, 'Präsentation in eigenem Fenster öffnen ↗'),
          el('button', { class: 'sec', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(liveUrl(L.code)); msg('Link kopiert.'); } }, 'Link für Handys kopieren'),
          el('button', { class: 'ghost', onclick: act(() => API.admin.liveCode()) }, 'neuer Code (alter QR-Code wird ungültig)')),
        el('p', { class: 'note', text: 'Gespeichert wird je Person eine Stimmabgabe pro Frage, damit niemand doppelt zählt. Angezeigt werden nur Summen – auch hier im Admin.' })),
      L.polls.map(x => el('div', { class: 'card stack' }, PE === x.id ? editor(x) : [
        el('div', { class: 'wkhead' }, el('h2', { text: x.title }), el('span', { class: 'badge ' + POLL_ST[x.state][1], text: POLL_ST[x.state][0] + ' · ' + x.voters + ' von ' + L.team + ' abgestimmt' })),
        el('ul', {}, x.opts.map(o => el('li', {}, o.t, ' – ', el('b', { text: String(x.sums[o.id] || 0) })))),
        el('div', { class: 'row' },
          x.state === 'offen' ? el('button', { onclick: act(() => API.admin.patchPoll(x.id, { state: 'zu' })) }, 'Schliessen') : el('button', { onclick: act(() => API.admin.patchPoll(x.id, { state: 'offen' })) }, 'Öffnen'),
          el('button', { class: 'sec', onclick: () => { PE = x.id; re(); } }, 'Bearbeiten'),
          el('button', { class: 'ghost', onclick: act(() => API.admin.patchPoll(x.id, { state: 'neu' })) }, 'zurücksetzen (Stimmen löschen)'),
          el('button', { class: 'ghost', onclick: act(() => API.admin.deletePoll(x.id)) }, 'Frage löschen'))])),
      PE === 'new' ? el('div', { class: 'card stack' }, el('h2', { text: 'Neue Frage' }), editor(null)) : el('div', {}, el('button', { class: 'sec', onclick: () => { PE = 'new'; re(); } }, '+ Neue Frage')));
  }
  // Präsentation am Debriefing: Folien (C.folien) mit Zeitanzeige und Polaroid; unten rechts Parkplatz, Ideen und QR-Code zum Aufklappen.
  // Die aktuelle Folie liegt auf dem Server (beam): So folgen zweite Bildschirme, die Regie kann springen, und Handys wissen, wozu eine Idee gehört.
  let BEAM = { key: null };
  const CID = Math.random().toString(36).slice(2, 10);
  // eigenes Fenster (kein Tab): lässt sich auf den Beamer ziehen und in Teams einzeln freigeben; gesperrte Pop-ups → normaler Link
  const openBeam = e => { const w = window.open(location.pathname + '#beamer', 'gb26beamer', 'popup=yes,width=1280,height=760,left=60,top=40'); if (w) { e.preventDefault(); w.focus(); } };
  const folien = () => (C.folien || []).filter(x => !x.aus);
  const sidOf = (f, i) => f.sid || ((f.k === 'wiki' || f.k === 'poll') ? f.k + ':' + f.id : 'f' + i);
  const folTitle = (f, W, L) => f.t || (f.k === 'wiki' && W ? ((W.sections || []).find(x => x.id === f.id) || {}).title : '') || (f.k === 'poll' && L ? ((L.polls || []).find(x => x.id === f.id) || {}).title : '') || '';
  async function reloadTexts() { const t = await API.texts(); C = merge(DEF, t && t.content); TM = (t && t.meta) || TM; }
  const FOL_KINDS = [['text', 'Text'], ['ablauf', 'Eröffnung: Text und Ablauftabelle'], ['zeit', 'Zeitstrahl mit Karte'], ['extern', 'Beitrag auf externer Website (Link)'], ['team27', 'Teamzusammenstellung GB27 (aus «Team GB27»)'], ['diashow', 'Nur Bilder: Diashow (diashow.wicki.aero) oder Bilderfilm'], ['ideen', 'Gesammelte Ideen und Inputs'], ['park', 'Parkplatz']];
  async function viewBeamer() {
    if (!S.me.editor) return viewStart();
    liveStop();
    let F = folien();
    const clamp = n => Math.min(F.length - 1, Math.max(0, n | 0));
    let idx = clamp(LS.get('gb26.beam.i', 0));
    const mid = el('div', { class: 'bmid' }), top = el('div', { class: 'btop' }, el('img', { class: 'blogo', src: './img/logo-gbts.png', alt: 'Gas Balloon Team Switzerland' }), mid, el('img', { class: 'blogo', src: './img/logo-gb26.png', alt: 'Gordon Bennett 2026' })), stage = el('div', { class: 'bstage' }), ctl = el('div', { class: 'bctl' }), dock = el('div', { class: 'bdock' }), drawer = el('aside', { class: 'bdrawer', hidden: true });
    const qrFix = el('button', { class: 'bqrfix', title: 'QR-Code gross anzeigen', onclick: () => openPanel('qr') });   // bleibt auf jeder Folie unten rechts stehen
    let qrCode = null;
    const mainEl = el('main', { class: 'beamer' }, top, el('div', { class: 'bmain' }, stage), ctl, dock, qrFix, drawer);
    app.replaceChildren(mainEl);
    let L = null, W = null, key = '', refs = {}, cv, seenAt = 0, panel = null, dkey = '', cnt = null, TM = null, tmAt = 0;
    const cur = () => F[idx], curSid = () => sidOf(cur(), idx);
    const push = () => API.admin.setBeam({ i: idx, sid: curSid(), t: folTitle(cur(), W, L), by: CID }).then(r => { seenAt = r.beam.at; }).catch(() => {});
    const go = d => { const n = idx + d; if (n < 0 || n >= F.length) return; idx = n; LS.set('gb26.beam.i', idx); key = ''; dkey = ''; draw(); push();
      API.wiki.get().then(w => { if (JSON.stringify(w.sections) !== JSON.stringify(W && W.sections)) { W = w; key = ''; draw(); } }).catch(() => {}); };
    const openPanel = p => { panel = panel === p ? null : p; dkey = ''; drawPanel(); };
    BEAM.key = e => { if (e.key === 'Escape' && panel) { panel = null; drawPanel(); return; }
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); go(1); } else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); go(-1); }
      else if (e.key === 'p') openPanel('park'); else if (e.key === 'i') openPanel('ideen'); };
    document.addEventListener('keydown', BEAM.key);
    const hm = t => { const [h, m] = String(t).split(':').map(Number), d = new Date(); d.setHours(h, m, 0, 0); return d; };
    const act = fn => async () => { try { await fn(); await tick(); } catch (e) { ctl.prepend(el('span', { class: 'badge r', text: e.message })); } };
    const ideasOf = sid => (L ? L.ideas : []).filter(x => x.sid === sid);
    function bpol() {
      if (!POL.list.length) return null;
      const im = POL.list[(idx * 7 + 3) % POL.list.length], img = el('img', { alt: im.cap || 'Bild vom GB26' });
      polUrl(im.id).then(u => { img.src = u; }).catch(() => {});
      return el('figure', { class: 'bpol', style: 'transform:rotate(' + (idx % 2 ? -3.5 : 3) + 'deg)' }, img, el('figcaption', { text: im.cap || '' }));
    }
    // «Film» im Stil eines angepinnten Fotos: Bilderfilm aus den GB26-Bildern (Überblendung, langsame Kamerafahrt) oder ein Video (MP4-Adresse)
    function bfilm(f, cls) {
      const scr = el('div', { class: 'bfscr' }), cap = el('figcaption', { text: f.filmt || '' });
      const fig = el('figure', { class: 'bfilm' + (cls ? ' ' + cls : '') }, el('span', { class: 'bpin' }), scr, cap);
      if (f.filmurl) {
        const v = el('video', { src: f.filmurl, playsinline: true }); v.muted = true; v.loop = true; v.autoplay = true;
        v.addEventListener('error', () => { scr.replaceChildren(el('div', { class: 'bfmiss', text: 'Das Video lässt sich nicht laden – Adresse in der Regie prüfen.' })); });
        scr.append(v); return fig;
      }
      if (!POL.list.length) return null;
      const a = el('img', { alt: '' }), b = el('img', { alt: '' }); scr.append(a, b);
      let n = (idx * 5) % POL.list.length, front = b;
      const show = () => { if (!document.body.contains(scr)) return; const im = POL.list[n % POL.list.length], k = n++, back = front === a ? b : a;
        polUrl(im.id).then(u => { back.onload = () => { back.className = 'on kb' + (k % 4); front.className = ''; front = back; if (!f.filmt) cap.textContent = im.cap || ''; }; back.src = u; }).catch(() => {}); };
      show(); FILM_T = setInterval(show, 6000);
      return fig;
    }
    // Zeitstrahl: Trajektorie je Phase eingefärbt, Bezugspunkte nummeriert (gleiche Nummern in der Liste daneben)
    async function beamMap(box, list) {
      try { await Promise.all([loadLeaflet(), loadTrack()]); } catch (e) { box.textContent = e.message; return; }
      if (!document.body.contains(box)) return;
      const Lf = window.L, tr = MAP.track, map = Lf.map(box, { zoomSnap: 0.25, scrollWheelZoom: false });
      Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 14, referrerPolicy: 'strict-origin', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
      let seg = [], cur = null;
      const flush = () => { if (seg.length > 1) Lf.polyline(seg, { color: PH_COL[cur] || '#334155', weight: 5, opacity: .9 }).addTo(map); };
      tr.pts.forEach((p, i) => { const ph = phaseAt(tr, tr.ts[i]); if (ph !== cur) { if (seg.length) { seg.push(p); flush(); } seg = [p]; cur = ph; } else seg.push(p); });
      flush();
      let n = 0; const rows = [];
      (C.bezugspunkte || []).forEach(b => {
        const t = bezTime(tr, b.z), nr = t === null ? '' : String(++n);
        if (t !== null) Lf.marker(posAt(tr, t), { icon: Lf.divIcon({ className: 'bnumicon', html: nr, iconSize: [22, 22] }) }).addTo(map).bindTooltip(b.z + ' – ' + b.t);
        rows.push(el('div', { class: 'bzrow' }, el('span', { class: 'bznr', style: 'background:' + (nr ? (PH_COL[b.p] || '#334155') : 'transparent') + ';color:' + (nr ? '#fff' : 'inherit'), text: nr || '·' }),
          el('span', {}, el('span', { class: 'mono', text: b.z + ' ' }), b.t)));
      });
      list.replaceChildren(...rows);
      map.fitBounds(tr.pts, { padding: [18, 18] });
    }
    function clock() {
      const f = cur(); if (!f) return;
      const now = new Date(), left = Math.round((hm(f.e) - now) / 60000);
      const t = top.querySelector('.btime'); if (!t) return;
      t.textContent = now.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }) + (f.z === f.e || !f.e ? '' : ' · ' + (left >= 0 ? `bis ${f.e} – noch ${left} min` : `${-left} min über der Zeit (Soll ${f.e})`));
      t.classList.toggle('over', left < 0 && f.z !== f.e && !!f.e);
    }
    // Aufklappbares Feld rechts: Parkplatz, Ideen zur Folie oder QR-Code
    function drawPanel() {
      const f = cur(); if (!L || !f) return;
      const pc = L.park.filter(x => !x.done).length, ic = ideasOf(curSid()).length;
      dock.replaceChildren(
        el('button', { class: 'bico' + (panel === 'park' ? ' on' : ''), title: 'Parkplatz (Taste P)', onclick: () => openPanel('park') }, el('span', { class: 'psign', text: 'P' }), 'Parkplatz', pc ? el('span', { class: 'bn', text: String(pc) }) : null),
        el('button', { class: 'bico' + (panel === 'ideen' ? ' on' : ''), title: 'Ideen und Inputs zu dieser Folie (Taste I)', onclick: () => openPanel('ideen') }, el('span', { class: 'isign', text: '✎' }), 'Ideen', ic ? el('span', { class: 'bn', text: String(ic) }) : null));
      drawer.hidden = !panel; if (!panel) return;
      const k = panel + '|' + curSid() + '|' + (panel === 'park' ? JSON.stringify(L.park) : panel === 'ideen' ? JSON.stringify(ideasOf(curSid())) : L.code);
      if (k === dkey) return; dkey = k;
      const d = { text: '' }, head = t => el('div', { class: 'bdh' }, el('h3', { text: t }), el('button', { class: 'ghost', title: 'Schliessen (Esc)', onclick: () => { panel = null; drawPanel(); } }, '✕'));
      const input = (ph, add) => { const inp = ta(d, 'text', () => {}, ph); const run = async () => { if (!d.text.trim()) return; try { await add(d.text); d.text = ''; dkey = ''; await tick(); } catch (e) { /* nächster Abruf */ } };
        inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); run(); } });
        setTimeout(() => inp.focus(), 30);
        return el('div', { class: 'stack' }, inp, el('div', {}, el('button', { onclick: run }, 'Hinzufügen'), el('span', { class: 'note', text: '  Enter = hinzufügen' }))); };
      const row = (x, onTap, onDel) => el('div', { class: 'pk' + (x.done ? ' done' : '') }, el('span', { onclick: onTap || null, text: x.text }), el('span', { class: 'small muted', text: ' · ' + x.by }), el('button', { class: 'ghost', title: 'entfernen', onclick: onDel }, '✕'));
      if (panel === 'park') drawer.replaceChildren(head('Parkplatz'), el('p', { class: 'note', text: 'Themen, für die heute die Zeit nicht reicht. Antippen = erledigt.' }),
        el('div', { class: 'bdl' }, L.park.map(x => row(x, act(() => API.admin.patchPark(x.id, !x.done)), act(() => API.admin.deletePark(x.id))))), input('Thema parkieren …', t => API.admin.addPark(t)));
      else if (panel === 'ideen') drawer.replaceChildren(head('Ideen und Inputs'), el('p', { class: 'note', text: 'Zu dieser Folie: ' + folTitle(f, W, L) + '. Auch vom Handy über den QR-Code.' }),
        el('div', { class: 'bdl' }, ideasOf(curSid()).map(x => row(x, null, act(() => API.admin.deleteIdea(x.id))))), input('Idee, Input oder Massnahme …', t => API.admin.addIdea({ sid: curSid(), st: folTitle(f, W, L), text: t, by: 'Moderation' })));
      else { const u = liveUrl(L.code), box = el('div', { class: 'bqrbig' });
        drawer.replaceChildren(head('Mit dem Handy mitmachen'), box, el('div', { class: 'burl', text: u.replace(/^https:\/\//, '') }), el('p', { class: 'note', text: 'Scannen, Namen wählen: abstimmen, Ideen zur Folie eingeben, Themen parkieren.' }));
        qrImg(u, 10).then(i => box.replaceChildren(i)).catch(() => {}); }
    }
    function draw() {
      const f = cur(); if (!f || !L) return;
      const sec = f.k === 'wiki' ? ((W && W.sections) || []).find(x => x.id === f.id) : null;
      const poll = f.k === 'poll' ? L.polls.find(x => x.id === f.id) : null;
      const k = idx + '|' + JSON.stringify(f) + (poll ? poll.state + L.code + JSON.stringify(poll.opts) : '') + (sec ? sec.rev : '') + (f.k === 'park' ? JSON.stringify(L.park) : '') + (f.k === 'team27' ? JSON.stringify(TM) : '') + (f.k === 'ideen' ? JSON.stringify(L.ideas) : '');
      if (k === key) return; key = k; refs = {}; cnt = null;
      if (FILM_T) { clearInterval(FILM_T); FILM_T = null; }
      let bigQr = false;
      mid.replaceChildren(el('span', { class: 'bgrp', text: (f.g ? f.g + ' · ' : '') + (f.z || '') + (f.e && f.z !== f.e ? '–' + f.e : '') }), el('span', { class: 'btime' }), el('span', { class: 'bnr', text: `${idx + 1} / ${F.length}` }));
      const body = [], mark = bl => { bl.forEach(n => { const fe = n.firstElementChild, b = n.tagName === 'P' && fe && fe.tagName === 'B' && n.textContent.trimStart().startsWith(fe.textContent) ? fe.textContent : ''; if (/^Frage/.test(b)) n.className = 'bfrage'; else if (/^Vorschlag/.test(b)) n.className = 'bvor'; }); return bl; };
      let pol = true;
      if (f.k === 'poll') {
        pol = false;
        if (!poll) body.push(el('p', { text: 'Diese Frage gibt es nicht (mehr) – unter «Abstimmung» prüfen.' }));
        else {
          const order = poll.state === 'zu' ? poll.opts.slice().sort((a, b) => (poll.sums[b.id] || 0) - (poll.sums[a.id] || 0)) : poll.opts;
          const qr = el('div', { class: 'bpollqr' }); cnt = el('div', { class: 'bcnt' });
          bigQr = poll.state !== 'zu';           // solange abgestimmt wird: grosser QR-Code direkt auf die Abstimmungsseite
          if (bigQr) { const u = liveUrl(L.code), qb = el('div', { class: 'bqrpoll' });
            qrImg(u, 12).then(i => qb.replaceChildren(i)).catch(() => {});
            qr.append(el('div', { class: 'bqrcap', text: 'Hier abstimmen' }), qb, el('div', { class: 'burl', text: u.replace(/^https:\/\//, '') })); }
          qr.append(cnt);
          body.push(el('div', { class: 'bstate' }, poll.state === 'offen' ? 'Abstimmung offen – QR-Code scannen' : poll.state === 'zu' ? 'Ergebnis' : 'Noch nicht geöffnet'),
            el('div', { class: 'bpts' }, el('b', { text: String(poll.points) }), el('span', {}, ' Punkte pro Person', el('small', { text: poll.state === 'zu' ? 'so viele konnte jede Person verteilen' : 'frei verteilen – auch mehrere auf dieselbe Antwort' }))),
            el('div', { class: 'bpoll' + (order.length > 6 ? ' many' : '') + (bigQr ? ' qrbig' : '') }, el('div', {}, order.map(o => { const bar = el('div', { class: 'bbar' }), num = el('span', { class: 'bnum' }); refs[o.id] = { bar, num };
              return el('div', { class: 'brow' }, el('div', { class: 'blab', text: o.t }), el('div', { class: 'btrack' }, bar), num); })), qr));
        }
      } else if (f.k === 'wiki') {
        body.push(el('div', { class: 'bbody' }, mark(sec ? mdBlocks(sec.body) : [el('p', { text: 'Abschnitt nicht gefunden – ist das Pre-Read erreichbar?' })])));
      } else if (f.k === 'diashow') {
        pol = false;
        const m = String(f.url || '').match(/diashow\.wicki\.aero\/(?:s\/|share\.html#)([A-Za-z0-9_-]{4,80})/);
        if (m) body.push(el('iframe', { class: 'bdia', src: 'https://diashow.wicki.aero/share.html#' + m[1], title: 'Diashow', allow: 'fullscreen; autoplay', allowfullscreen: true }));
        else body.push(el('div', { class: 'bdiafilm' }, bfilm(f, 'big') || el('p', { class: 'note', text: 'Noch keine Bilder vorhanden.' })),
          f.url ? el('p', { class: 'note', text: 'Der Link ist kein Teilen-Link von diashow.wicki.aero (erwartet: https://diashow.wicki.aero/s/…). Bis dahin läuft der Bilderfilm.' }) : null);
      } else if (f.k === 'zeit') {
        pol = false;
        const mapBox = el('div', { class: 'bmap' }), listBox = el('div', { class: 'bzlist' });
        body.push(el('div', { class: 'bzeit' }, mapBox, listBox));
        beamMap(mapBox, listBox);
      } else if (f.k === 'team27') {
        pol = false;
        const ppl = TM ? TM.people : [], teams = [...new Set(ppl.map(x => x.team))];
        const st = e => { if (!e) return ['', '–', 'noch nicht eingetragen']; const o = T27.dabei.find(y => y[0] === e.dabei) || ['', 'noch offen', '']; return [o[2], o[2] === 'g' ? '✓' : o[2] === 'y' ? '(✓)' : o[2] === 'r' ? '✗' : '?', o[1]]; };
        const n = k => ppl.filter(x => st(x.entry)[0] === k).length;
        if (!TM) body.push(el('p', { class: 'note', text: 'Wird geladen …' }));
        else body.push(el('div', { class: 'bstate', text: `${n('g')} dabei · ${n('y')} mit Einschränkungen · ${ppl.length - n('g') - n('y') - n('r')} offen · ${n('r')} nein` }),
          el('div', { class: 'bteam' }, teams.map(t => el('div', { class: 'btcol' }, el('h3', { text: t }), ppl.filter(x => x.team === t).map(x => { const z = st(x.entry);
            return el('div', { class: 'btp ' + z[0], title: z[2] }, el('span', { class: 'btm', text: z[1] }), el('span', {}, el('b', { text: x.name }), el('small', { text: (x.entry && x.entry.funktion) || x.funktion || '' }))); })))),
          el('p', { class: 'note', text: '✓ dabei · (✓) mit Einschränkungen · ? noch offen · ✗ nein · – noch nicht eingetragen. Eintragen: Menü «Team GB27».' }));
        if (f.b) body.push(el('div', { class: 'bbody' }, mark(mdBlocks(f.b))));
      } else if (f.k === 'park') {
        body.push(el('div', { class: 'bbody bparkbig' }, L.park.length ? L.park.map(x => el('div', { class: 'pk' + (x.done ? ' done' : '') }, el('span', { text: x.text }), el('span', { class: 'small muted', text: ' · ' + x.by }))) : el('p', { text: 'Der Parkplatz ist leer.' })));
      } else if (f.k === 'ideen') {
        const groups = []; L.ideas.forEach(x => { let g = groups.find(y => y.sid === x.sid); if (!g) groups.push(g = { sid: x.sid, st: x.st, list: [] }); g.list.push(x); });
        const order = F.map((x, i) => sidOf(x, i)); groups.sort((a, b) => order.indexOf(a.sid) - order.indexOf(b.sid));
        body.push(el('div', { class: 'bbody bideen' }, groups.length ? groups.map(g => el('div', { class: 'big' }, el('b', { text: g.st || 'Ohne Folie' }), el('ul', {}, g.list.map(x => el('li', {}, x.text, el('span', { class: 'small muted', text: ' · ' + x.by }))))))
          : el('p', { text: 'Noch keine Ideen gesammelt. Unten rechts «Ideen» öffnen oder vom Handy eingeben.' })));
      } else {
        body.push(el('div', { class: 'bbody' }, mark(mdBlocks(f.b || ''))));
        if (f.k === 'ablauf') body.push(el('table', { class: 'grid bablauf' }, el('tbody', {}, (C.ablauf || []).map(a => el('tr', {}, el('td', { class: 'mono', text: a.z }), el('td', { text: a.t }))))));
      }
      if (f.k === 'diashow') { /* kein Link-Knopf */ }
      else if (f.url) body.push(el('p', {}, el('a', { class: 'btn blink', href: f.url, target: '_blank', rel: 'noopener' }, (f.urlt || 'Öffnen') + ' ↗'), el('span', { class: 'note', text: '  öffnet in einem neuen Tab; zurück mit Tab schliessen' })));
      else if (f.k === 'extern') body.push(el('p', { class: 'note', text: 'Noch kein Link hinterlegt – in der Regie bei dieser Folie eintragen. Der Beitrag läuft im Browser der Vortragenden.' }));
      mainEl.classList.toggle('pollqr', bigQr); mainEl.classList.toggle('diashow', f.k === 'diashow');
      const film = pol && (f.film === 'bilder' || f.filmurl) ? bfilm(f) : null;
      const pic = f.img && f.k !== 'diashow' ? el('img', { class: 'bimg', src: f.img, alt: f.imgt || '' }) : null;   // eigenes Bild (z. B. Grafik) statt Polaroid
      stage.replaceChildren(...[pic || film || (pol ? bpol() : null), f.k === 'diashow' ? null : el('h1', { text: folTitle(f, W, L) }), ...body].filter(Boolean));
      ctl.replaceChildren(...[
        el('a', { class: 'btn sec', href: '#regie' }, '‹ Regie'),
        el('button', { class: 'sec', title: 'Vollbild ein/aus (auch F11)', onclick: () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); } }, '⛶ Vollbild'),
        el('button', { class: 'sec', disabled: idx <= 0, onclick: () => go(-1) }, '‹ zurück'),
        poll ? (poll.state === 'offen' ? el('button', { onclick: act(() => API.admin.patchPoll(poll.id, { state: 'zu' })) }, 'Schliessen und Ergebnis zeigen')
          : el('button', { onclick: act(() => API.admin.patchPoll(poll.id, { state: 'offen' })) }, poll.state === 'zu' ? 'Nochmals öffnen' : 'Abstimmung öffnen')) : null,
        el('button', { disabled: idx >= F.length - 1, onclick: () => go(1) }, 'weiter ›'),
        el('span', { class: 'note', text: idx < F.length - 1 ? 'Danach: ' + folTitle(F[idx + 1], W, L) + ' · ← →, P = Parkplatz, I = Ideen' : '' })].filter(Boolean));
      clock();
    }
    async function tick() {
      try { L = await API.admin.live(); } catch (e) { return; }
      if (cv === undefined) {
        cv = L.cv;
        if (L.beam && Date.now() - L.beam.at < 12 * 3600e3) { const n = F.findIndex((x, i) => sidOf(x, i) === L.beam.sid); idx = clamp(n >= 0 ? n : L.beam.i); seenAt = L.beam.at; } else push();
      } else if (L.cv !== cv) { cv = L.cv; const sid = curSid(); try { await reloadTexts(); } catch (e) { /* nächster Abruf */ } F = folien(); const n = F.findIndex((x, i) => sidOf(x, i) === sid); idx = clamp(n >= 0 ? n : idx); key = ''; dkey = ''; }
      if (L.beam && L.beam.by !== CID && L.beam.at > seenAt) { seenAt = L.beam.at; const n = F.findIndex((x, i) => sidOf(x, i) === L.beam.sid), m = clamp(n >= 0 ? n : L.beam.i);
        if (m !== idx) { idx = m; LS.set('gb26.beam.i', idx); key = ''; dkey = ''; } }
      if (qrCode !== L.code) { qrCode = L.code; qrImg(liveUrl(L.code), 6).then(i => qrFix.replaceChildren(i, el('span', { text: 'Mitmachen' }))).catch(() => { qrCode = null; }); }
      if ((cur() || {}).k === 'team27' && Date.now() - tmAt > 8000) { tmAt = Date.now(); API.team27().then(j => { TM = j; draw(); }).catch(() => {}); }
      draw(); drawPanel();
      const f = cur(), poll = f && f.k === 'poll' ? L.polls.find(x => x.id === f.id) : null;
      if (poll) {
        const max = Math.max(1, ...poll.opts.map(o => poll.sums[o.id] || 0));
        for (const o of poll.opts) { const r = refs[o.id]; if (!r) continue; const v = poll.sums[o.id] || 0; r.bar.style.width = (v / max * 100) + '%'; r.num.textContent = v; }
        if (cnt) cnt.textContent = `${poll.voters} von ${L.team} haben abgestimmt`;
      }
      clock();
    }
    try { W = await API.wiki.get(); } catch (e) { W = null; }
    await tick(); LIVE_T = setInterval(tick, 2000);
  }

  // ---------- Gesamt-PDF (ab 0.8.0): ganzer Inhalt der Plattform auf einer Druckseite (Admin und Redaktion) ----------
  // Teil G (vertraulich) ist hier bewusst nicht vorgesehen: Er wird weder geladen noch gedruckt.
  const DR = { sel: null };
  async function viewDruck() {
    if (!S.me.editor) return viewStart();
    shell('druck', el('h1', { text: 'Gesamt-PDF' }), el('div', { class: 'card', text: 'Wird geladen …' }));
    const adm = !!S.me.admin, miss = [];
    const get = (fn, name, dflt) => fn().catch(e => { miss.push(name + ': ' + e.message); return dflt; });
    const [W, L, T, docs, named, anon] = await Promise.all([
      get(() => API.wiki.get(), 'Pre-Read', { sections: [], notes: [] }), get(() => API.admin.live(), 'Abstimmungen, Parkplatz, Ideen', { polls: [], park: [], ideas: [], team: 0 }),
      get(() => API.team27(), 'Team GB27', { people: [] }), get(() => API.docs(), 'Unterlagen', []),
      adm ? get(() => API.admin.named(), 'Antworten mit Namen', []) : [], adm && !S.open ? get(() => API.admin.anon(), 'Anonyme Antworten', []) : []]);
    const SECS = [['ablauf', 'Ablauf und Termin'], ['preread', 'Pre-Read mit Kommentaren'], ['folien', 'Präsentation: Texte der Folien'], ['polls', 'Abstimmungen und Ergebnisse'], ['ideen', 'Ideen und Inputs'], ['park', 'Parkplatz'],
      ['team', 'Team GB27'], ['docs', 'Links und Unterlagen']];
    if (adm) SECS.push(['named', 'Persönliche Vorbereitungen mit Namen (Teile A–F)'], ['anon', 'Anonym abgegebene Teile']);
    if (!DR.sel) DR.sel = Object.fromEntries(SECS.map(x => [x[0], true]));
    const on = k => DR.sel[k] && SECS.some(x => x[0] === k);
    const lbl = (list, id) => { const x = (list || []).find(y => y.id === id); return x ? x.t : (id || ''); };
    const sec = (id, title, ...kids) => on(id) ? el('section', { class: 'drsec' + (['preread', 'folien', 'named', 'anon'].includes(id) ? ' pb' : '') }, el('h2', { text: title }), kids) : null;
    const para = t => String(t || '').split(/\n+/).filter(x => x.trim()).map(x => el('p', { text: x }));
    const empty = t => el('p', { class: 'note', text: t });
    const tbl = (head, rows) => el('table', { class: 'grid drt' }, el('thead', {}, el('tr', {}, head.map(h => el('th', { text: h })))), el('tbody', {}, rows.map(r => el('tr', {}, r.map(c => el('td', {}, c == null ? '' : c))))));
    const F = folien();

    // Persönliche Antworten je Teil; Schlüssel wie in der Datenbank (E = frühere Retrospektive, F = Runbooks, G = Ausblick GB27)
    const SH = { A: 'A', B: 'B', C: 'C', D: 'D', E: 'C', F: 'E', G: 'F' };
    const retro = e => el('li', {}, el('b', { text: [lbl(C.kategorien, e.kat), lbl(C.bereiche, e.bereich), e.phase && e.phase !== 'X' ? lbl(C.phasen, e.phase) : '', e.zeit].filter(Boolean).join(' · ') + (e.kat || e.bereich || e.zeit ? ': ' : '') }), e.text);
    function answer(part, d) {
      const out = [];
      if (part === 'A') out.push(el('p', {}, el('b', { text: 'Funktion(en): ' }), (d.funktionen || []).map(x => lbl(C.funktionen, x)).join(', ') || '–', el('b', { text: ' · Teilnahme 18.12.: ' }), lbl(C.a.teilnahme, d.teilnahme) || '–'));
      else if (part === 'B') { const rows = (C.felder || []).filter(x => d.felder && d.felder[x.id] && (d.felder[x.id].r != null || d.felder[x.id].k)).map(x => [x.t, d.felder[x.id].r ? String(d.felder[x.id].r) : 'k. A.', d.felder[x.id].k || '']);
        if (rows.length) out.push(tbl(['Themenfeld', 'Note', 'Kommentar'], rows)); }
      else if (part === 'C' || part === 'E') { const list = [...(d.marken || []).map(m => ({ kat: '', bereich: '', phase: m.phase, zeit: m.zeit, text: (m.farbe === 'g' ? '＋ ' : m.farbe === 'r' ? '− ' : '') + (m.text || '') })), ...(d.eintraege || [])].filter(e => (e.text || '').trim());
        if (list.length) out.push(el('ul', {}, list.map(retro))); }
      else if (part === 'D') (C.fragen || []).forEach(b => { const a = d.antw && d.antw[b.id]; if (!a) return; const qs = b.q.filter(q => (a[q.id] || '').trim()); if (!qs.length) return;
        out.push(el('h5', { text: b.t }), qs.map(q => [el('p', { class: 'drq', text: q.t }), para(a[q.id])])); });
      else if (part === 'F') {
        if (d.nutzung) out.push(el('p', {}, el('b', { text: C.rb.nutzung_frage + ' ' }), lbl(C.rb.nutzung, d.nutzung)));
        if ((d.warum || []).length || d.warum_text) out.push(el('p', {}, el('b', { text: C.rb.warum_frage + ' ' }), [...(d.warum || []).map(x => lbl(C.rb.warum, x)), d.warum_text].filter(Boolean).join('; ')));
        if (d.fehlte) out.push(el('p', {}, el('b', { text: C.rb.fehlte_frage + ' ' }), d.fehlte));
        const rows = (C.runbooks || []).filter(x => d.rb && d.rb[x.id] && Object.keys(d.rb[x.id]).length).map(x => { const r = d.rb[x.id]; return [x.t, r.g || '', r.t ? String(r.t) : '', r.s || '']; });
        if (rows.length) out.push(tbl(['Runbook', 'genutzt', 'tauglich (1–5)', 'Anpassung'], rows)); }
      else if (part === 'G') (C.g || []).forEach(q => { if ((d[q.id] || '').trim()) out.push(el('p', { class: 'drq', text: q.t }), para(d[q.id])); });
      return out;
    }
    const byPart = (items, withName) => ['A', 'B', 'C', 'E', 'D', 'F', 'G'].map(p => { const list = items.filter(x => x.part === p).map(x => ({ x, body: answer(p, x.data || {}) })).filter(y => y.body.length); if (!list.length) return null;
      return [el('h3', { text: 'Teil ' + SH[p] + ' – ' + (p === 'E' ? 'Retrospektive (frühere Fassung)' : C.teile[p].t) }), list.map(y => el('div', { class: 'drans' }, el('h4', { text: withName ? y.x.name + (y.x.funktion ? ' · ' + y.x.funktion : '') : 'Anonym' + (y.x.funktion ? ' · ' + y.x.funktion : '') }), y.body))]; });

    const page = el('div', { class: 'druck' },
      el('div', { class: 'drcover' }, el('img', { src: './img/logo-gbts.png', alt: '' }), el('div', {}, el('h1', { text: 'Debriefing GB26 – Gesamtdokument' }),
        el('p', { text: 'Stand ' + new Date().toLocaleString('de-CH', { timeZone: 'Europe/Zurich', dateStyle: 'long', timeStyle: 'short' }) + ' · gb26debrief.wicki.aero' }),
        on('named') || on('anon') ? el('p', { class: 'drwarn', text: 'Enthält persönliche Vorbereitungen einzelner Teammitglieder. Nicht zur Weitergabe ohne deren Einverständnis.' }) : null), el('img', { src: './img/logo-gb26.png', alt: '' })),
      sec('ablauf', 'Ablauf und Termin', C.texte.termin ? el('div', {}, mdBlocks(C.texte.termin)) : null, tbl(['Zeit', 'Thema'], (C.ablauf || []).map(a => [a.z, a.t]))),
      sec('preread', 'Pre-Read und Traktandenliste', W.sections.length ? W.sections.map(x => { const ns = (W.notes || []).filter(n => n.sid === x.id); return el('div', { class: 'drwk' }, el('h3', { text: x.title }),
        x.rev > 1 ? el('p', { class: 'note', text: `Fassung ${x.rev} · zuletzt ${x.by || ''} ${x.at ? dtm(x.at) : ''}` }) : null, el('div', { class: 'wkbody' }, mdBlocks(x.body)),
        ns.map(n => el('div', { class: 'wknote' }, el('div', { class: 'small muted', text: 'Kommentar · ' + n.by + ' · ' + dtm(n.at) }), el('div', { style: 'white-space:pre-wrap', text: n.text })))); }) : empty('Kein Pre-Read vorhanden.')),
      sec('folien', 'Präsentation: Texte der Folien', F.map((f, i) => el('div', { class: 'drfol' }, el('h3', { text: `${i + 1}. ${folTitle(f, W, L) || '(ohne Titel)'}` }),
        el('p', { class: 'note', text: [(f.z || '') + (f.e && f.e !== f.z ? '–' + f.e : ''), f.g, f.k === 'wiki' ? 'zeigt den Pre-Read-Abschnitt' : f.k === 'poll' ? 'Abstimmung' : f.k === 'zeit' ? 'Zeitstrahl mit Karte' : f.k === 'park' ? 'Parkplatz' : f.k === 'team27' ? 'Teamzusammenstellung aus «Team GB27»' : f.k === 'ideen' ? 'gesammelte Ideen' : f.k === 'extern' ? 'Beitrag auf externer Website' : ''].filter(Boolean).join(' · ') }),
        f.b ? el('div', { class: 'wkbody' }, mdBlocks(f.b)) : null, f.url ? el('p', { class: 'small', text: (f.urlt || 'Link') + ': ' + f.url }) : null))),
      sec('polls', 'Abstimmungen und Ergebnisse', L.polls.length ? L.polls.map(p => { const o = p.opts.slice().sort((a, b) => (p.sums[b.id] || 0) - (p.sums[a.id] || 0)); return [el('h3', { text: p.title }),
        el('p', { class: 'note', text: `${(POLL_ST[p.state] || [p.state])[0]} · ${p.points} Punkte je Person · ${p.voters} von ${L.team} haben abgestimmt` }), tbl(['Rang', 'Antwort', 'Punkte'], o.map((x, i) => [String(i + 1), x.t, String(p.sums[x.id] || 0)]))]; }) : empty('Keine Abstimmungen.')),
      sec('ideen', 'Ideen und Inputs zu den Folien', L.ideas.length ? (() => { const g = []; L.ideas.forEach(x => { let y = g.find(z => z.sid === x.sid); if (!y) g.push(y = { sid: x.sid, st: x.st, list: [] }); y.list.push(x); });
        return g.map(y => [el('h3', { text: y.st || 'Ohne Folie' }), el('ul', {}, y.list.map(x => el('li', {}, x.text, el('span', { class: 'small muted', text: ' · ' + x.by }))))]); })() : empty('Noch keine Ideen gesammelt.')),
      sec('park', 'Parkplatz', L.park.length ? el('ul', {}, L.park.map(x => el('li', {}, x.done ? el('s', { text: x.text }) : x.text, el('span', { class: 'small muted', text: ' · ' + x.by + (x.done ? ' · erledigt' : '') })))) : empty('Der Parkplatz ist leer.')),
      sec('team', 'Team GB27', T.people.length ? [...new Set(T.people.map(x => x.team))].map(t => [el('h3', { text: t }), tbl(['Name', 'Funktion 2027', 'Dabei', '09.–18.09.', 'Training'],
        T.people.filter(x => x.team === t).map(x => { const e = x.entry, v = (k) => e ? ((T27[k].find(y => y[0] === e[k]) || [])[1] || '–') : ''; return [x.name, (e && e.funktion) || x.funktion, e ? v('dabei') : 'noch nicht eingetragen', v('woche'), v('training')]; }))]) : empty('Keine Einträge.')),
      sec('docs', 'Links und Unterlagen', docs.length ? el('ul', {}, docs.map(d => el('li', {}, el('b', { text: d.title || d.t || d.name || '' }), d.url ? ' – ' + d.url : '', d.body ? el('div', { class: 'small muted', style: 'white-space:pre-wrap', text: d.body }) : null))) : empty('Keine Unterlagen hinterlegt.')),
      sec('named', 'Persönliche Vorbereitungen mit Namen (Teile A–F)', named.length ? byPart(named, true) : empty('Keine Einträge.')),
      sec('anon', 'Anonym abgegebene Teile', anon.length ? byPart(anon, false) : empty(S.open ? 'Anonyme Einträge sind erst nach der Frist abrufbar.' : 'Keine Einträge.')));

    shell('druck',
      el('div', { class: 'noprint' }, el('h1', { text: 'Gesamt-PDF' })),
      el('div', { class: 'card stack noprint' },
        el('p', { text: 'Der ganze Inhalt der Plattform auf einer Seite. «Drucken» öffnet den Druckdialog des Browsers; dort als Ziel «Als PDF speichern» wählen (A4, Hintergrundgrafiken eingeschaltet).' }),
        el('div', { class: 'drpick' }, SECS.map(([k, t]) => el('label', {}, el('input', { type: 'checkbox', checked: DR.sel[k], onchange: e => { DR.sel[k] = e.target.checked; const y = window.scrollY; viewDruck().then(() => window.scrollTo(0, y)); } }), ' ' + t))),
        el('p', { class: 'note', text: 'Teil G (vertraulich) ist nicht enthalten und lässt sich hier nicht zuschalten.' + (adm ? ' Die persönlichen Vorbereitungen siehst nur Du als Admin; für ein PDF an das Team beide Häkchen dazu entfernen.' : ' Die persönlichen Vorbereitungen sind dem Admin vorbehalten.') }),
        miss.length ? el('div', { class: 'hinweis', text: 'Nicht geladen – ' + miss.join(' · ') }) : null,
        el('div', {}, el('button', { onclick: () => { const t = document.title; document.title = 'GB26_Debriefing_Gesamtdokument_' + new Date().toISOString().slice(0, 10); window.print(); setTimeout(() => { document.title = t; }, 800); } }, 'Drucken / als PDF speichern'))),
      page);
  }

  // ---------- Teil G (vertraulich) als PDF (ab 0.8.6): nur Admin, eigene Druckseite, nie Teil des Gesamt-PDF ----------
  async function viewDruckG() {
    if (!S.me.admin) return viewStart();
    shell('admin', el('h1', { text: 'Teil G (vertraulich) als PDF' }), el('div', { class: 'card', text: 'Wird geladen …' }));
    let items; try { items = await API.admin.confidential(); } catch (e) { return err(e); }
    const H = C.h, lbl = (list, id) => { const x = (list || []).find(y => y.id === id); return x ? x.t : (id || ''); }, has = v => String(v || '').trim();
    const para = t => String(t || '').split(/\n+/).filter(x => x.trim()).map(x => el('p', { text: x }));
    const stand = new Date().toLocaleString('de-CH', { timeZone: 'Europe/Zurich', dateStyle: 'long', timeStyle: 'short' });
    const page = el('div', { class: 'druck' },
      el('div', { class: 'drcover' }, el('img', { src: './img/logo-gbts.png', alt: '' }), el('div', {}, el('h1', { text: 'Debriefing GB26 – Teil G (vertraulich)' }),
        el('p', { text: 'Stand ' + stand + ' · ' + items.length + ' Einträge' }),
        el('p', { class: 'drwarn', text: 'Vertraulich – nur für Balthasar Wicki. Nicht weitergeben, nicht ablegen, wo andere Zugriff haben.' })), el('img', { src: './img/logo-gb26.png', alt: '' })),
      el('section', { class: 'drsec' }, el('h2', { text: 'Übersicht' }),
        items.length ? el('table', { class: 'grid drt' }, el('thead', {}, el('tr', {}, ['Name', H.bereitschaft_frage, H.rolle_frage, H.verf_frage, 'Stand'].map(h => el('th', { text: h })))),
          el('tbody', {}, items.map(x => { const d = x.data || {}; return el('tr', {}, el('td', {}, el('b', { text: x.name })), el('td', { text: lbl(H.bereitschaft, d.bereitschaft) || '–' }), el('td', { text: d.rolle || '' }),
            el('td', { text: [lbl(H.verf, d.verf), d.verf_text].filter(has).join(' – ') || '–' }), el('td', { text: x.updated ? dmy(x.updated) : '' })); }))) : el('p', { class: 'note', text: 'Keine Einträge.' })),
      el('section', { class: 'drsec pb' }, el('h2', { text: 'Einträge je Person' }), items.map(x => { const d = x.data || {};
        const q = (t, v) => has(v) ? [el('p', { class: 'drq', text: t }), para(v)] : null;
        return el('div', { class: 'drans drg' }, el('h3', { text: x.name }),
          el('p', {}, el('b', { text: H.bereitschaft_frage + ': ' }), lbl(H.bereitschaft, d.bereitschaft) || '–', el('b', { text: ' · ' + H.verf_frage + ': ' }), [lbl(H.verf, d.verf), d.verf_text].filter(has).join(' – ') || '–'),
          q(H.rolle_frage, d.rolle), q(H.trainings_frage, d.trainings), q(H.voraus_frage, d.voraus), q(H.anliegen_frage, d.anliegen)); })),
      el('p', { class: 'drfoot', text: 'Vertraulich – nur für Balthasar Wicki · Debriefing GB26, Teil G · Stand ' + stand }));
    shell('admin',
      el('div', { class: 'noprint' }, el('h1', { text: 'Teil G (vertraulich) als PDF' })),
      el('div', { class: 'card stack noprint' },
        el('p', { text: 'Alle vertraulichen Einträge auf einer Seite. «Drucken» öffnet den Druckdialog des Browsers; dort als Ziel «Als PDF speichern» wählen.' }),
        el('div', { class: 'hinweis', text: 'Dieses PDF enthält persönliche Angaben, die nur für Dich bestimmt sind. Bitte nicht in den Projektordner oder an einen Ort legen, auf den andere Zugriff haben, und nicht am Beamer oder in einer Teams-Freigabe öffnen.' }),
        el('div', { class: 'row' }, el('button', { onclick: () => { const t = document.title; document.title = 'GB26_Debriefing_Teil-G_vertraulich_' + new Date().toISOString().slice(0, 10); window.print(); setTimeout(() => { document.title = t; }, 800); } }, 'Drucken / als PDF speichern'),
          el('a', { class: 'btn sec', href: '#admin' }, '‹ zurück zu Admin'))),
      page);
  }

  // ---------- Regie: Folien bearbeiten, während die Präsentation auf dem anderen Bildschirm läuft (Admin und Redaktion) ----------
  const RG = { sel: 0, d: null, dirty: false };
  async function viewRegie() {
    if (!S.me.editor) return viewStart();
    liveStop();
    let L, W;
    try { [L, W] = await Promise.all([API.admin.live(), API.wiki.get()]); } catch (e) { err(e); return; }
    if (!RG.d) RG.d = clone(C.folien || []);
    const D = RG.d; RG.sel = Math.min(D.length - 1, Math.max(0, RG.sel));
    const f = D[RG.sel], re = () => { const y = window.scrollY; viewRegie().then(() => window.scrollTo(0, y)); }, ch = () => { RG.dirty = true; const s = document.getElementById('rg-st'); if (s) s.textContent = 'Ungespeicherte Änderungen'; };
    const sid = (x, i) => sidOf(x, i);
    async function save(quiet) {
      D.forEach((x, i) => { if (!x.sid) x.sid = 'n' + Date.now().toString(36) + i; });
      const NE = clone(C); NE.folien = clone(D); const ov = diff(DEF, NE);
      try { const r = await API.saveTexts(Object.keys(ov).length ? ov : null, TM && TM.v, 'Präsentation'); TM = r.meta; C = merge(DEF, ov); if (E) E.folien = clone(C.folien); RG.dirty = false;
        if (!quiet) msg('Gespeichert – die Präsentation übernimmt die Änderung innert 2 Sekunden.'); return true; }
      catch (e) { if (e.status !== 409) { err(e); return false; }
        try { await reloadTexts(); } catch (x) { err(x); return false; }
        msg('Jemand anders hat inzwischen Texte gespeichert. Der neue Stand ist geladen – bitte nochmals «Speichern».', 'warn'); return false; }
    }
    const show = async i => { if (RG.dirty && !(await save(true))) return; const vis = D.filter(x => !x.aus), x = D[i];
      try { await API.admin.setBeam({ i: Math.max(0, vis.indexOf(x)), sid: sid(x, i), t: folTitle(x, W, L), by: 'regie' }); msg('Auf dem Beamer: ' + folTitle(x, W, L)); re(); } catch (e) { err(e); } };
    const cur = (f.k === 'wiki' || f.k === 'poll') ? f.k + ':' + f.id : f.k;
    const opts = [...FOL_KINDS, ...W.sections.map(x => ['wiki:' + x.id, 'Pre-Read: ' + x.title]), ...L.polls.map(x => ['poll:' + x.id, 'Abstimmung: ' + x.title])];
    const lab = (t, n) => el('label', { class: 'rgl' }, el('span', { text: t }), n);
    const sec = f.k === 'wiki' ? W.sections.find(x => x.id === f.id) : null, wd = { body: sec ? sec.body : '' };
    const bta = ta(f, 'b', ch, 'Text der Folie'); bta.style.minHeight = '260px';
    const wta = sec ? ta(wd, 'body', () => {}, 'Text des Pre-Read-Abschnitts') : null; if (wta) wta.style.minHeight = '260px';
    const liveSid = L.beam ? L.beam.sid : null, ideas = L.ideas.filter(x => x.sid === sid(f, RG.sel));
    const act = fn => async () => { try { await fn(); re(); } catch (e) { err(e); } };
    shell('regie', titleRow({ title: 'Regie', cls: 'start short' }),
      el('div', { class: 'card stack pol-next' },
        el('p', { text: 'Präsentation auf dem einen Bildschirm, Regie auf dem anderen: Hier Folien anpassen und speichern – die laufende Präsentation übernimmt Texte, Zeiten und Reihenfolge innert 2 Sekunden. «Zeigen» springt auf dem Beamer zu einer Folie.' }),
        el('div', { class: 'row' }, el('a', { class: 'btn', href: '#beamer', onclick: openBeam }, 'Präsentation in eigenem Fenster öffnen ↗'),
          el('a', { class: 'btn sec', href: '#abstimmung' }, 'Abstimmungen'), el('a', { class: 'btn sec', href: '#preread' }, 'Pre-Read'),
          el('button', { onclick: async () => { if (await save()) re(); } }, 'Speichern'), el('span', { id: 'rg-st', class: 'note', text: RG.dirty ? 'Ungespeicherte Änderungen' : 'Alles gespeichert' }),
          el('button', { class: 'ghost', onclick: () => { RG.d = clone(DEF.folien); RG.dirty = true; re(); } }, 'Vorschlag wiederherstellen'))),
      el('div', { class: 'rg' },
        el('div', { class: 'card rglist' }, D.map((x, i) => el('div', { class: 'rgrow' + (i === RG.sel ? ' sel' : '') + (x.aus ? ' aus' : '') + (sid(x, i) === liveSid ? ' live' : ''), 'data-sid': sid(x, i), onclick: () => { RG.sel = i; re(); } },
          el('span', { class: 'rgn', title: x.aus ? 'ausgeblendet – ohne Nummer' : 'Nummer in der Präsentation', text: x.aus ? '–' : String(D.slice(0, i + 1).filter(y => !y.aus).length) }),
          el('span', { class: 'mono small', text: x.z || '' }), el('span', { class: 'rgt', text: folTitle(x, W, L) || '(ohne Titel)' }),
          sid(x, i) === liveSid ? el('span', { class: 'badge g', text: 'live' }) : null,
          el('button', { class: 'ghost', title: 'Auf dem Beamer zeigen', onclick: e => { e.stopPropagation(); show(i); } }, 'zeigen'))),
          el('div', { style: 'padding-top:8px' }, el('button', { class: 'sec', onclick: () => { D.splice(RG.sel + 1, 0, { sid: 'n' + Date.now().toString(36), z: f.e || '', e: f.e || '', k: 'text', t: 'Neue Folie', b: '' }); RG.sel++; RG.dirty = true; re(); } }, '+ Folie nach der gewählten'))),
        el('div', { class: 'stack' },
          el('div', { class: 'card stack' },
            el('div', { class: 'spread' }, el('h2', { text: `Folie ${RG.sel + 1} von ${D.length}` }),
              el('span', { class: 'row' }, el('button', { class: 'ghost', disabled: RG.sel === 0, onclick: () => { D.splice(RG.sel - 1, 0, D.splice(RG.sel, 1)[0]); RG.sel--; RG.dirty = true; re(); } }, '↑'),
                el('button', { class: 'ghost', disabled: RG.sel === D.length - 1, onclick: () => { D.splice(RG.sel + 1, 0, D.splice(RG.sel, 1)[0]); RG.sel++; RG.dirty = true; re(); } }, '↓'),
                el('button', { class: 'ghost', onclick: () => { if (f.aus) delete f.aus; else f.aus = true; RG.dirty = true; re(); } }, f.aus ? 'einblenden' : 'ausblenden'),
                el('button', { class: 'sec', onclick: () => show(RG.sel) }, 'Auf dem Beamer zeigen'))),
            el('div', { class: 'rgf' }, lab('Beginn', tx(f, 'z', ch, '15:40')), lab('Ende', tx(f, 'e', ch, '15:55')), lab('Überzeile', tx(f, 'g', ch, 'z. B. Schlüsselmoment a')),
              lab('Inhalt', el('select', { onchange: e => { const [k, id] = e.target.value.split(':'); f.k = k; if (id) f.id = id; else delete f.id; RG.dirty = true; re(); } }, opts.map(o => el('option', { value: o[0], selected: o[0] === cur ? true : null }, o[1]))))),
            lab('Titel' + (f.k === 'wiki' || f.k === 'poll' ? ' (leer = Titel des Abschnitts bzw. der Frage)' : ''), tx(f, 't', ch, 'Titel der Folie')),
            f.k === 'wiki' ? [el('p', { class: 'note', text: 'Diese Folie zeigt den Pre-Read-Abschnitt «' + (sec ? sec.title : '?') + '». Änderungen hier gelten auch im Pre-Read und werden dort mit Namen vermerkt.' }), wta,
                el('div', {}, el('button', { class: 'sec', onclick: act(async () => { await API.wiki.save(sec.id, sec.rev, sec.title, wd.body); msg('Abschnitt gespeichert.'); }) }, 'Abschnitt speichern'))]
              : f.k === 'poll' ? el('p', { class: 'note' }, 'Frage und Antworten bearbeitest Du unter ', el('a', { href: '#abstimmung', text: 'Abstimmungen' }), '. Geöffnet und geschlossen wird direkt in der Präsentation.')
              : ['zeit', 'park', 'ideen', 'team27'].includes(f.k) ? el('p', { class: 'note', text: 'Der Inhalt dieser Folie entsteht automatisch.' })
              : f.k === 'diashow' ? el('p', { class: 'note', text: 'Zeigt nur Bilder, ohne Titel und Text. Mit dem Teilen-Link einer Diashow aus diashow.wicki.aero (https://diashow.wicki.aero/s/…) im Feld «Link» läuft diese Diashow; das Passwort gibst Du einmal im Präsentationsfenster ein. Ohne Link läuft der Bilderfilm aus den GB26-Bildern der App. Solange die Diashow angeklickt ist, gehören die Pfeiltasten ihr – weiter mit dem Knopf «weiter ›».' })
              : [lab('Text (**fett**, - Aufzählung; «**Frage:**» und «**Vorschlag:**» am Absatzanfang werden hervorgehoben)', bta)],
            ['zeit', 'poll', 'diashow'].includes(f.k) ? null : el('div', { class: 'rgf' }, lab('Eigenes Bild oder Grafik rechts (Adresse; ersetzt Polaroid und Film)', tx(f, 'img', ch, './img/….png oder https://…'))),
            ['zeit', 'poll', 'diashow'].includes(f.k) ? null : el('div', { class: 'rgf' },
              lab('Bild rechts auf der Folie', el('select', { onchange: e => { if (e.target.value) f.film = e.target.value; else { delete f.film; delete f.filmurl; } RG.dirty = true; re(); } },
                [['', 'Polaroid (ein Bild)'], ['bilder', 'Film im angepinnten Rahmen']].map(o => el('option', { value: o[0], selected: (f.film || '') === o[0] ? true : null }, o[1])))),
              f.film ? lab('Video-Adresse (MP4, https://…) – leer = Bilderfilm aus den GB26-Bildern', tx(f, 'filmurl', ch, 'https://…/film.mp4')) : null,
              f.film ? lab('Bildlegende (leer = Legende des jeweiligen Bildes)', tx(f, 'filmt', ch, '')) : null),
            el('div', { class: 'rgf' }, lab('Link auf der Folie (z. B. Website der Vortragenden)', tx(f, 'url', ch, 'https://…')), lab('Beschriftung des Link-Knopfs', tx(f, 'urlt', ch, 'Präsentation öffnen'))),
            el('div', {}, el('button', { onclick: async () => { if (await save()) re(); } }, 'Speichern'))),
          el('div', { class: 'card stack' }, el('h3', { text: 'Ideen und Inputs zu dieser Folie (' + ideas.length + ')' }),
            ideas.length ? ideas.map(x => el('div', { class: 'pk' }, el('span', { text: x.text }), el('span', { class: 'small muted', text: ' · ' + x.by }), el('button', { class: 'ghost', onclick: act(() => API.admin.deleteIdea(x.id)) }, '✕'))) : el('p', { class: 'note', text: 'Noch keine.' }),
            el('h3', { text: 'Parkplatz (' + L.park.length + ')' }),
            L.park.length ? L.park.map(x => el('div', { class: 'pk' + (x.done ? ' done' : '') }, el('span', { text: x.text }), el('span', { class: 'small muted', text: ' · ' + x.by }), el('button', { class: 'ghost', onclick: act(() => API.admin.deletePark(x.id)) }, '✕'))) : el('p', { class: 'note', text: 'Leer.' })))));    // welche Folie gerade läuft: alle 3 Sekunden nachführen, ohne die Eingabe zu stören
    LIVE_T = setInterval(async () => { try { const l = await API.admin.live(), ls = l.beam ? l.beam.sid : null;
      document.querySelectorAll('.rgrow').forEach(r => r.classList.toggle('live', r.dataset.sid === ls)); } catch (e) { /* nächster Abruf */ } }, 3000);
  }

  // ---------- Admin ----------
  let A = { list: [], link: null };
  async function viewAdmin() {
    if (!S.me.admin) return viewStart();
    try { A.list = await API.admin.participants(); } catch (e) { err(e); }
    renderAdmin();
  }
  function renderAdmin() {
    const box = A.link ? (() => {
      const p = A.list.find(x => x.id === A.link.id) || { name: '' };
      const link = CFG.appUrl + '#t=' + A.link.token;
      const t = el('textarea', { value: fill(C.texte.whatsapp, { vorname: p.name.split(' ')[0], link }), style: 'min-height:160px' });
      return el('div', { class: 'linkbox' },
        el('b', { text: A.link.existing ? 'Bestehender Link für ' + p.name + ' – bleibt gültig' : 'Neuer persönlicher Link für ' + p.name }),
        el('code', { text: link }), t,
        el('div', { class: 'row' },
          el('button', { onclick: () => { window.open('https://wa.me/?text=' + encodeURIComponent(t.value), '_blank', 'noopener'); } }, 'In WhatsApp öffnen'),
          el('button', { class: 'sec', onclick: () => navigator.clipboard.writeText(link).then(() => msg('Link kopiert.')) }, 'Link kopieren'),
          el('button', { class: 'sec', onclick: () => navigator.clipboard.writeText(t.value).then(() => msg('Nachricht kopiert.')) }, 'Nachricht kopieren'),
          el('button', { class: 'ghost', onclick: () => { A.link = null; renderAdmin(); } }, 'Schliessen')),
        el('p', { class: 'note', text: 'Der Text kommt aus «Texte → WhatsApp-Einladung» und lässt sich hier für diese Nachricht anpassen. In WhatsApp wählst du den Kontakt selbst. Ein neuer Link ersetzt den bisherigen. Wer den Link hat, ist in der App diese Person – nur an sie selbst schicken.' }));
    })() : null;

    const mkLink = async p => { try { const t = await API.admin.link(p.id); A.link = { id: p.id, token: t }; await viewAdmin(); window.scrollTo(0, 0); } catch (e) { err(e); } };
    const cpLink = async p => {                     // bestehenden Link nochmals verschicken, ohne neuen zu erzeugen
      try {
        const t = await API.admin.getLink(p.id);
        let ok = false; try { await navigator.clipboard.writeText(CFG.appUrl + '#t=' + t); ok = true; } catch (e) { /* dann über den Kasten oben */ }
        A.link = { id: p.id, token: t, existing: true }; await viewAdmin(); window.scrollTo(0, 0);
        if (ok) msg('Link von ' + p.name + ' kopiert.');
      } catch (e) { err(e); }
    };
    const rows = A.list.map(p => {
      const confirm = el('span', { hidden: true },
        el('button', { class: 'danger', onclick: () => mkLink(p) }, 'Ja, neuer Link'),
        el('button', { class: 'ghost', onclick: () => { confirm.hidden = true; } }, 'Abbrechen'));
      return el('tr', {},
        el('td', {}, el('b', { text: p.name }), p.rolle === 'admin' ? el('span', { class: 'badge', text: 'Admin' }) : p.rolle === 'redaktion' ? el('span', { class: 'badge', text: 'Redaktion' }) : null, el('div', { class: 'small muted', text: [p.funktion, p.team].filter(Boolean).join(' · ') })),
        el('td', {}, el('span', { class: 'badge ' + (p.link_state === 'aktiv' ? 'g' : p.link_state === 'widerrufen' ? 'r' : ''), text: p.link_state })),
        el('td', { class: 'mono small', text: partsText(p) }),
        el('td', {}, p.done ? el('span', { class: 'badge g', text: 'abgeschlossen' }) : el('span', { class: 'muted', text: '–' })),
        el('td', {}, el('div', { class: 'row' },
          p.link_state === 'aktiv'
            ? [el('button', { class: 'sec', disabled: !p.link_stored, onclick: () => cpLink(p),
                 title: p.link_stored ? 'Bestehenden Link kopieren und nochmals verschicken' : 'Noch nicht hinterlegt: wird beim nächsten Öffnen durch die Person gespeichert. Sonst «Neuer Link».' }, 'Link kopieren'),
               el('button', { class: 'sec', onclick: () => { confirm.hidden = false; } }, 'Neuer Link'), confirm,
               el('button', { class: 'ghost', onclick: async () => { try { await API.admin.revoke(p.id); msg('Link von ' + p.name + ' widerrufen.', 'warn'); viewAdmin(); } catch (e) { err(e); } } }, 'Widerrufen')]
            : el('button', { onclick: () => mkLink(p) }, 'Link erstellen'),
          p.rolle === 'admin' ? null : el('button', { class: 'ghost', title: 'Redaktion: Texte, Ablauf und Unterlagen bearbeiten; keine Antworten, keine Links', onclick: async () => {
            try { await API.admin.patchParticipant(p.id, { rolle: p.rolle === 'redaktion' ? 'teilnehmer' : 'redaktion' }); msg(p.name + (p.rolle === 'redaktion' ? ': Redaktion entzogen.' : ': Redaktion erteilt.')); viewAdmin(); } catch (e) { err(e); }
          } }, p.rolle === 'redaktion' ? 'Redaktion entziehen' : 'Redaktion geben'))));
    });

    const nf = { name: '', funktion: '', team: '' };
    const doneN = A.list.filter(p => p.done).length, activeN = A.list.filter(p => p.link_state === 'aktiv').length;
    const dl = el('input', { type: 'datetime-local', value: S.deadline ? toLocalInput(S.deadline) : '' });

    shell('admin', el('h1', { text: 'Admin' }), box,
      el('div', { class: 'card stack' },
        el('div', { class: 'spread' }, el('h2', { text: 'Teilnehmende' }), el('span', { class: 'small muted', text: `${A.list.length} Personen · ${activeN} Links aktiv · ${doneN} abgeschlossen` })),
        el('div', { class: 'tablewrap' }, el('table', { class: 'grid' },
          el('thead', {}, el('tr', {}, ['Name', 'Link', 'Teile mit Namen', 'Vorbereitung', ''].map(t => el('th', { text: t })))),
          el('tbody', {}, rows))),
        el('p', { class: 'note', text: '«Link kopieren» holt den bestehenden Link, ohne ihn zu ersetzen – zum nochmaligen Verschicken. Bei Links von vor dem 29.11.2026 geht das erst, wenn die Person ihren Link einmal geöffnet hat; sonst bleibt nur «Neuer Link». Jeder Abruf steht im Protokoll.' }),
        el('p', { class: 'note', text: 'Anonym abgeschickte Teile erscheinen hier nicht – sie sind keiner Person zugeordnet. Redaktion: bearbeitet unter «Texte» alle Texte und den Ablauf sowie die Unterlagen unter «Links und Infos zum Debriefing», sieht aber keine Antworten, keine Links und diese Admin-Seite nicht.' }),
        el('div', { class: 'row' }, tx(nf, 'name', () => {}, 'Name'), tx(nf, 'funktion', () => {}, 'Funktion'), tx(nf, 'team', () => {}, 'Team'),
          el('button', { class: 'sec', onclick: async () => { try { await API.admin.addParticipant(nf); msg(nf.name + ' hinzugefügt.'); viewAdmin(); } catch (e) { err(e); } } }, '+ Person'))),
      el('div', { class: 'card stack' }, el('h2', { text: 'Frist' }),
        el('div', { class: 'row' }, dl, el('button', { class: 'sec', onclick: async () => { try { await API.admin.setDeadline(new Date(dl.value).toISOString()); const m = await API.me(); S.deadline = m.deadline; S.open = m.open; msg('Frist geändert.'); renderAdmin(); } catch (e) { err(e); } } }, 'Frist speichern')),
        el('p', { class: 'note', text: 'Anonyme Einträge gibt die API erst nach der Frist heraus.' })),
      el('div', { class: 'card stack' }, el('h2', { text: 'Ausdrucken (PDF)' }),
        el('div', { class: 'row' },
          el('a', { class: 'btn sec', href: '#druck' }, 'Gesamt-PDF (ohne Teil G)'),
          el('a', { class: 'btn sec', href: '#druck-g' }, 'Teil G (vertraulich) als PDF')),
        el('p', { class: 'note', text: 'Teil G steht nur hier und nur für den Admin zur Verfügung; im Gesamt-PDF ist er nie enthalten.' })),
      el('div', { class: 'card stack' }, el('h2', { text: 'Auswertung (JSON)' }),
        el('div', { class: 'row' },
          el('button', { class: 'sec', onclick: () => dump('gb26debrief_namentlich', API.admin.named) }, 'Teile mit Namen'),
          el('button', { class: 'sec', onclick: () => dump('gb26debrief_teil_G_vertraulich', API.admin.confidential) }, 'Teil G (vertraulich)'),
          el('button', { class: 'sec', disabled: S.open ? true : null, onclick: () => dump('gb26debrief_anonym', API.admin.anon) }, S.open ? 'Anonyme Teile (ab Frist)' : 'Anonyme Teile'),
          el('button', { class: 'sec', onclick: () => dump('gb26debrief_texte', async () => C) }, 'Texte und Fragen')),
        el('p', { class: 'note', text: 'Die Antworten enthalten die Kennungen der Fragen; «Texte und Fragen» liefert dazu den Wortlaut.' })),
      el('div', { class: 'card stack' }, el('h2', { text: 'Bilder für das Polaroid' }),
        el('p', { class: 'note', text: 'Die Bilder liefert nur die API aus, mit gültigem persönlichem Link. Beim Hochladen schneidet die App jedes Bild quadratisch zu (480 × 480 px). Die Bildlegende erscheint unter dem Bild.' }),
        el('label', { class: 'btn sec', style: 'align-self:flex-start' }, '+ Bilder hochladen', el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,.json,application/json', multiple: true, hidden: true, onchange: e => uploadImages(e.target.files) })),
        el('p', { class: 'note', text: 'Liegt eine «bildlegenden.json» bei (Dateiname → Kennung, Reihenfolge, Bildlegende), übernimmt die App die Legenden; ein Bild mit gleicher Kennung wird ersetzt.' }),
        el('div', { id: 'imgsadmin' })),
      el('div', { class: 'card stack' }, el('h2', { text: 'Unterlagen' }),
        el('p', { class: 'note' }, 'Unterlagen fügen Admin und Redaktion direkt unter ', el('a', { href: '#gemeinsam', text: '«Links und Infos zum Debriefing»' }), ' hinzu oder entfernen sie dort.')));
    imagesAdmin();
  }
  async function imagesAdmin() {
    const box = document.getElementById('imgsadmin'); if (!box) return;
    let list = [];
    try { list = await API.images(); POL.list = list; polStart(); } catch (e) { return err(e); }
    box.replaceChildren(el('p', { class: 'small muted', text: list.length + ' Bilder' }), el('div', { class: 'imgs' }, list.map(x => {
      const im = el('img', { alt: x.cap || 'Bild' });
      polUrl(x.id).then(u => { im.src = u; }).catch(() => {});
      const cap = el('input', { type: 'text', value: x.cap || '', placeholder: 'Bildlegende', 'aria-label': 'Bildlegende', onchange: async e => {
        try { await API.admin.patchImage(x.id, { cap: e.target.value }); x.cap = e.target.value; msg('Bildlegende gespeichert.'); } catch (er) { err(er); }
      } });
      const ok = el('span', { hidden: true },
        el('button', { class: 'danger', onclick: async () => { try { await API.admin.deleteImage(x.id); POL.urls.delete(x.id); msg('Bild entfernt.', 'warn'); imagesAdmin(); } catch (er) { err(er); } } }, 'Ja'),
        el('button', { class: 'ghost', onclick: () => { ok.hidden = true; } }, 'Nein'));
      return el('div', { class: 'it' }, im, cap, el('div', { class: 'row' }, el('button', { class: 'ghost', onclick: () => { ok.hidden = false; } }, 'entfernen'), ok));
    })));
  }
  const fileData = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(f); });
  async function squareJpeg(file) {
    const bmp = await createImageBitmap(file);
    if (bmp.width === 480 && bmp.height === 480 && file.type === 'image/jpeg') return fileData(file);   // schon zugeschnitten
    const m = Math.min(bmp.width, bmp.height), c = document.createElement('canvas');
    c.width = c.height = 480;
    c.getContext('2d').drawImage(bmp, (bmp.width - m) / 2, (bmp.height - m) / 2, m, m, 0, 0, 480, 480);
    return c.toDataURL('image/jpeg', 0.82);
  }
  async function uploadImages(files) {
    const list = [...files], meta = {};
    for (const f of list.filter(f => /\.json$/i.test(f.name))) {
      try { Object.assign(meta, JSON.parse(await f.text())); } catch (e) { msg(f.name + ': ' + e.message, 'err'); }
    }
    const imgs = list.filter(f => !/\.json$/i.test(f.name));
    const many = imgs.length > 3;
    let n = 0;
    for (const f of imgs) {
      const m = meta[f.name] || {};
      try { await API.admin.addImage({ id: m.id, sort: m.sort, cap: m.cap || '', data: await squareJpeg(f), mime: 'image/jpeg', nolog: many }); n++; }
      catch (e) { msg(f.name + ': ' + ((e && e.message) || 'Bild lässt sich nicht lesen (HEIC bitte zuerst in JPEG umwandeln)'), 'err'); }
    }
    if (n && many) API.admin.note(n + ' Bilder für das Polaroid hochgeladen').catch(() => {});
    if (n) msg(n + (n === 1 ? ' Bild hinzugefügt.' : ' Bilder hinzugefügt.'));
    imagesAdmin();
  }

  // ---------- Protokoll (Admin) ----------
  let R = { list: [], events: [], more: false, filter: 'alle', remind: null };
  async function viewProtokoll() {
    if (!S.me.admin) return viewStart();
    shell('protokoll', el('h1', { text: 'Protokoll' }), el('div', { class: 'card', text: 'Wird geladen …' }));
    try { const [l, ev] = await Promise.all([API.admin.participants(), API.admin.events()]); R.list = l; R.events = ev.events; R.more = ev.more; }
    catch (e) { err(e); }
    renderProtokoll();
  }
  // Aktivität nach Kalendertagen und Wochen (Montag bis Sonntag, Ortszeit des Browsers) – nicht nach 24-Stunden-Blöcken
  const dayNo = t => { const d = new Date(t); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); };
  const weekNo = n => Math.floor((n + 3) / 7);       // Tag 0 = Donnerstag 01.01.1970, Wochen beginnen am Montag
  const calDays = iso => dayNo(Date.now()) - dayNo(Date.parse(iso));
  function aktivText(iso) {
    const d = calDays(iso);
    if (d <= 0) return 'heute aktiv';
    if (d === 1) return 'gestern aktiv';
    if (d === 2) return 'vorgestern aktiv';
    const w = weekNo(dayNo(Date.now())) - weekNo(dayNo(Date.parse(iso)));
    return w === 0 ? 'diese Woche aktiv' : w === 1 ? 'letzte Woche aktiv' : 'vor ' + w + ' Wochen aktiv';
  }
  const when = iso => iso ? whenText(iso) : '–';
  const partsText = p => (p.named_parts.filter(x => x !== 'E').map(ltr).join(' ') || '–') + (p.confidential ? ' · G' : '');
  function renderProtokoll() {
    const t0 = iso => iso ? Date.parse(iso) : 0;
    const people = R.list.filter(p => p.rolle !== 'admin').slice()
      .sort((a, b) => (a.done - b.done) || (t0(a.last_seen) - t0(b.last_seen)) || a.name.localeCompare(b.name));
    const state = p => {
      if (p.done) return (p.review || []).length ? el('span', { class: 'badge g', text: 'abgeschlossen – Änderungen noch nicht geprüft' }) : el('span', { class: 'badge g', text: 'abgeschlossen' });
      if (p.link_state !== 'aktiv') return el('span', { class: 'badge', text: p.link_state === 'neu' ? 'noch kein Link' : 'Link widerrufen' });
      if (!p.first_seen) return el('span', { class: 'badge r', text: 'Link noch nie geöffnet' });
      return el('span', { class: 'badge' + (calDays(p.last_seen) >= 4 ? ' y' : ''), text: aktivText(p.last_seen) });
    };
    const remindBox = R.remind ? (() => {
      const p = R.remind, v = R.vorlage || 'erinnerung';
      const t = el('textarea', { value: fill(C.texte[v] || '', { vorname: p.name.split(' ')[0] }), style: 'min-height:' + (v === 'anpassung' ? 300 : 130) + 'px' });
      const pick = (k, txt) => el('button', { 'aria-pressed': v === k ? 'true' : 'false', onclick: () => { R.vorlage = k; renderProtokoll(); } }, txt);
      return el('div', { class: 'linkbox' },
        el('div', { class: 'spread' }, el('b', { text: 'Nachricht an ' + p.name }), el('div', { class: 'seg' }, pick('erinnerung', 'Erinnerung'), pick('anpassung', 'Hinweis Anpassungen'))),
        (p.review || []).length ? el('p', { class: 'small', text: 'Mit Namen gespeichert und seit der Umstellung noch nicht geprüft: Teil ' + p.review.map(ltr).join(', ') + '.' }) : null, t,
        el('div', { class: 'row' },
          el('button', { onclick: () => { window.open('https://wa.me/?text=' + encodeURIComponent(t.value), '_blank', 'noopener'); } }, 'In WhatsApp öffnen'),
          el('button', { class: 'sec', onclick: () => navigator.clipboard.writeText(t.value).then(() => msg('Erinnerung kopiert.')) }, 'Text kopieren'),
          el('button', { class: 'ghost', onclick: () => { R.remind = null; renderProtokoll(); } }, 'Schliessen')),
        el('p', { class: 'note', text: 'Vorlagen unter «Texte → WhatsApp-Texte». Den Kontakt wählst du in WhatsApp selbst.' }));
    })() : null;
    const rows = people.map(p => el('tr', {},
      el('td', {}, el('b', { text: p.name }), el('div', { class: 'small muted', text: [p.funktion, p.team].filter(Boolean).join(' · ') })),
      el('td', {}, state(p)),
      el('td', { class: 'small', text: when(p.first_seen) }),
      el('td', { class: 'small', text: when(p.last_seen) }),
      el('td', {}, el('div', { class: 'mono small', text: partsText(p) }),
        (p.review || []).length ? el('span', { class: 'badge y', text: 'prüfen: ' + p.review.map(ltr).join(' ') }) : null),
      el('td', {}, p.done && !(p.review || []).length ? null : el('button', { class: 'sec', onclick: () => { R.remind = p; R.vorlage = (p.review || []).length ? 'anpassung' : 'erinnerung'; renderProtokoll(); window.scrollTo(0, 0); } }, 'Erinnern'))));
    const shown = R.events.filter(e => R.filter === 'alle' || e.kind === R.filter);
    const copyText = shown.map(e => when(e.at) + '\t' + (e.name || '–') + '\t' + e.text).join('\n');
    const seg = (k, t) => el('button', { 'aria-pressed': R.filter === k ? 'true' : 'false', onclick: () => { R.filter = k; renderProtokoll(); } }, t);
    shell('protokoll', el('h1', { text: 'Protokoll' }), remindBox,
      el('div', { class: 'card stack' },
        el('div', { class: 'spread' }, el('h2', { text: 'Stand je Person' }), el('span', { class: 'small muted', text: 'oben: wer am längsten nicht aktiv war' })),
        el('div', { class: 'tablewrap' }, el('table', { class: 'grid' },
          el('thead', {}, el('tr', {}, ['Name', 'Stand', 'Link erstmals geöffnet', 'Zuletzt aktiv', 'Teile mit Namen', ''].map(t => el('th', { text: t })))),
          el('tbody', {}, rows))),
        el('p', { class: 'note', text: '«Aktiv» heisst: Seite mit dem persönlichen Link geöffnet. Anonym abgeschickte Teile erscheinen hier nicht und werden nicht protokolliert – wer nur anonym abgibt, meldet sich am besten mit «Persönliche Vorbereitung als abgeschlossen melden».' })),
      el('div', { class: 'card stack' },
        el('div', { class: 'spread' }, el('h2', { text: 'Ereignisse und Systemmeldungen' }),
          el('div', { class: 'row' }, el('div', { class: 'seg' }, seg('alle', 'Alle'), seg('teilnahme', 'Teilnehmende'), seg('system', 'System'), seg('fehler', 'Fehler')),
            el('button', { class: 'ghost', onclick: () => navigator.clipboard.writeText(copyText).then(() => msg('Liste kopiert.')) }, 'Liste kopieren'))),
        shown.length ? el('div', {}, shown.map(e => el('div', { class: 'ev ' + e.kind }, el('time', { text: when(e.at) }), el('span', { class: 'who', text: e.name || (e.kind === 'system' ? 'System' : '–') }), el('span', { text: e.text }))))
          : el('p', { class: 'note', text: 'Noch keine Einträge.' }),
        R.more ? el('div', {}, el('button', { class: 'sec', onclick: async () => {
          try { const ev = await API.admin.events(R.events[R.events.length - 1].id); R.events = R.events.concat(ev.events); R.more = ev.more; renderProtokoll(); } catch (e) { err(e); }
        } }, 'Ältere laden')) : null));
  }
  function toLocalInput(iso) { const d = new Date(iso); const z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; }
  function download(name, obj) {
    const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' })), download: name + '_' + new Date().toISOString().slice(0, 10) + '.json' });
    document.body.append(a); a.click(); a.remove();
  }
  async function dump(name, fn) { try { download(name, await fn()); } catch (e) { err(e); } }

  // ---------- Texte (Admin) ----------
  let E = null, dirty = false;
  const FREF = { loaded: false, wiki: [], polls: [] };
  function viewTexte() {
    if (!S.me.editor) return viewStart();
    if (!E) E = clone(C);
    if (!E.folien) E.folien = clone(C.folien || []);
    if (!FREF.loaded) { FREF.loaded = true;   // Abschnitte und Fragen für die Auswahl bei den Folien
      Promise.all([API.wiki.get().then(w => { FREF.wiki = w.sections; }).catch(() => {}), API.admin.live().then(l => { FREF.polls = l.polls; }).catch(() => {})])
        .then(() => { if (location.hash === '#texte' && !document.activeElement.matches('input, textarea')) viewTexte(); }); }
    const ch = () => { dirty = true; const s = document.getElementById('texte-st'); if (s) s.textContent = 'Ungespeicherte Änderungen'; };
    const rr = () => { const y = window.scrollY; const open = [...document.querySelectorAll('details[data-sec]')].filter(x => x.open).map(x => x.dataset.sec); viewTexte(); document.querySelectorAll('details[data-sec]').forEach(x => { if (open.includes(x.dataset.sec)) x.open = true; }); window.scrollTo(0, y); };
    const fT = (obj, k, lbl, area, hint) => el('div', { class: 'q' }, el('div', { class: 'qt', text: lbl }), hint ? el('div', { class: 'qd', text: hint }) : null,
      area ? el('textarea', { value: obj[k] || '', style: area === 'big' ? 'min-height:150px' : null, oninput: e => { obj[k] = e.target.value; ch(); } })
           : el('input', { type: 'text', value: obj[k] || '', style: 'width:100%', oninput: e => { obj[k] = e.target.value; ch(); } }));
    // Liste mit Einträgen: Felder je Eintrag, Reihenfolge, Ausblenden (Antworten bleiben) oder Entfernen (ohne Antworten)
    function items(arr, fields, opt) {
      opt = opt || {};
      return el('div', { class: 'stack' },
        arr.map((it, i) => el('div', { class: 'item', style: 'grid-template-columns:1fr auto' + (it.aus ? ';opacity:.55' : '') },
          el('div', { class: 'stack' }, fields.map(f => f.sel
            ? el('label', { class: 'small' }, f.l + ' ', el('select', { onchange: e => { it[f.k] = e.target.value; ch(); } }, f.sel().map(o => el('option', { value: o.id, selected: o.id === it[f.k] ? true : null }, o.t))))
            : f.chips
              ? el('div', { class: 'stack' }, el('span', { class: 'small muted', text: f.l }), el('div', { class: 'chips' }, f.chips().map(o => el('button', { class: 'chip', 'aria-pressed': (it[f.k] || []).includes(o.id) ? 'true' : 'false', onclick: () => { const s = it[f.k] || []; it[f.k] = s.includes(o.id) ? s.filter(x => x !== o.id) : s.concat(o.id); ch(); rr(); } }, o.t))))
              : f.area
                ? el('textarea', { placeholder: f.l, value: it[f.k] || '', style: 'min-height:48px', oninput: e => { it[f.k] = e.target.value; ch(); } })
                : el('input', { type: 'text', placeholder: f.l, value: it[f.k] || '', style: f.w ? 'width:' + f.w : 'width:100%', oninput: e => { it[f.k] = e.target.value; ch(); } })),
            opt.sub ? opt.sub(it) : null,
            it.id && opt.showId !== false ? el('span', { class: 'small muted mono', text: 'Kennung ' + it.id + (it.aus ? ' · ausgeblendet' : '') }) : null),
          el('div', { class: 'stack' },
            el('button', { class: 'ghost', title: 'nach oben', disabled: i === 0 ? true : null, onclick: () => { arr.splice(i - 1, 0, arr.splice(i, 1)[0]); ch(); rr(); } }, '↑'),
            el('button', { class: 'ghost', title: 'nach unten', disabled: i === arr.length - 1 ? true : null, onclick: () => { arr.splice(i + 1, 0, arr.splice(i, 1)[0]); ch(); rr(); } }, '↓'),
            opt.remove
              ? el('button', { class: 'ghost', title: 'Entfernen', onclick: () => { arr.splice(i, 1); ch(); rr(); } }, '✕')
              : el('button', { class: 'ghost', title: it.aus ? 'Einblenden' : 'Ausblenden (Antworten bleiben erhalten)', onclick: () => { it.aus = !it.aus; if (!it.aus) delete it.aus; ch(); rr(); } }, it.aus ? 'einblenden' : 'ausblenden')))),
        opt.add ? el('div', {}, el('button', { class: 'sec', onclick: () => { arr.push(opt.add()); ch(); rr(); } }, '+ Eintrag')) : null);
    }
    const nid = p => p + Math.random().toString(36).slice(2, 7);
    const reset = k => el('button', { class: 'ghost', onclick: e => { e.preventDefault(); E[k] = clone(DEF[k]); ch(); rr(); } }, 'Standard');
    let n = 0;
    const sec = (title, resetBtn, ...body) => el('details', { class: 'card', 'data-sec': String(n++) }, el('summary', {}, el('b', { text: title }), ' ', resetBtn || null), el('div', { class: 'stack', style: 'margin-top:10px' }, ...body));

    const bar = el('div', { class: 'card spread', style: 'position:sticky;top:0;z-index:5' },
      el('div', { class: 'stack' }, el('b', { text: 'Texte bearbeiten' }), el('span', { id: 'texte-st', class: 'small muted', text: dirty ? 'Ungespeicherte Änderungen' : 'Gespeicherter Stand' }),
        TM ? el('span', { class: 'small muted', text: 'Zuletzt gespeichert: ' + TM.by + ', ' + whenText(TM.at) }) : null),
      el('div', { class: 'row' },
        el('button', { onclick: saveTexte }, 'Speichern'),
        el('button', { class: 'sec', onclick: () => { E = clone(C); dirty = false; rr(); } }, 'Verwerfen'),
        el('button', { class: 'sec', onclick: () => download('gb26debrief_texte', E) }, 'Export'),
        el('label', { class: 'btn sec' }, 'Import', el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async e => { try { const f = e.target.files[0]; E = merge(DEF, JSON.parse(await f.text())); dirty = true; msg('Import geladen – mit «Speichern» übernehmen.', 'warn'); rr(); } catch (x) { err(x); } } })),
        el('button', { class: 'ghost', onclick: () => { E = clone(DEF); dirty = true; msg('Alle Texte auf Standard gesetzt – mit «Speichern» übernehmen.', 'warn'); rr(); } }, 'Alles auf Standard')),
      el('div', { style: 'flex-basis:100%' }, msgs));

    async function saveTexte() {
      try {
        const ov = diff(DEF, E);
        const r = await API.saveTexts(Object.keys(ov).length ? ov : null, TM && TM.v, changeSummary(C, E));
        TM = r.meta; C = merge(DEF, ov); E = clone(C); dirty = false;
        msg('Texte gespeichert – gelten ab sofort für alle.'); rr();
      } catch (e) {
        if (e.status !== 409) return err(e);
        try {   // jemand anders hat inzwischen gespeichert: eigene Änderungen auf dessen Stand übertragen
          const t = await API.texts(); const theirs = merge(DEF, t.content);
          E = rebase(C, E, theirs); C = theirs; TM = t.meta; dirty = true;
          msg(e.message + ' Deine Änderungen sind auf diesen Stand übertragen; wo ihr beide denselben Text oder dieselbe Liste geändert habt, steht jetzt deine Fassung. Bitte prüfen und nochmals speichern.', 'warn'); rr();
        } catch (x) { err(x); }
      }
    }
    const T = E.texte;
    shell('texte', bar,
      el('p', { class: 'note', text: 'Admin und Redaktion bearbeiten dieselben Texte; wer später speichert, bekommt den neueren Stand angezeigt und speichert dann nochmals. Platzhalter: {vorname}, {frist}, {link}. Antworten hängen an der Kennung eines Eintrags, nicht am Wortlaut: Texte dürfen frei geändert werden. Einträge mit möglichen Antworten werden ausgeblendet statt gelöscht; die Antworten bleiben erhalten. «Standard» stellt einen Abschnitt wieder her; wirksam wird alles erst mit «Speichern».' }),
      sec('Startseite und Allgemein', reset('texte'),
        fT(T, 'termin', 'Termin'), fT(T, 'start_titel', 'Begrüssung'), fT(T, 'start_ziel', 'Ziel', true), fT(T, 'start_frist', 'Hinweis zur Frist', true),
        fT(T, 'start_hinweis', 'Hervorgehobener Hinweis auf der Startseite (leer = keiner)', 'big', 'Zeigt bis zur Frist z. B. Anpassungen an der Vorbereitung an.'),
        fT(T, 'anon_titel', 'Titel Anonymität'), fT(T, 'anon_regeln', 'Regeln zur Anonymität', 'big', 'Eine Regel pro Zeile.'),
        fT(T, 'protokoll_hinweis', 'Hinweis zum Protokoll (Startseite, unter den Regeln)', true),
        fT(T, 'gemeinsam_ergebnisse', 'Links und Infos zum Debriefing: Hinweis zu Ergebnissen und Live-Ansicht', true),
        fT(T, 'gate_text', 'Zugangsseite ohne Link'), fT(T, 'gate_hinweis', 'Zugangsseite: Hinweis', true)),
      sec('WhatsApp-Texte', null, fT(T, 'whatsapp', 'Einladung mit Link', 'big', 'Platzhalter {vorname} und {link} werden beim Erstellen des Links ersetzt.'),
        fT(T, 'erinnerung', 'Erinnerung (Protokoll → «Erinnern»)', 'big', 'Platzhalter {vorname} und {frist}.'),
        fT(T, 'anpassung', 'Hinweis auf Anpassungen (Protokoll → «Erinnern» → «Hinweis Anpassungen»)', 'big', 'Platzhalter {vorname} und {frist}.'),
        el('div', {}, el('button', { class: 'ghost', onclick: () => { T.whatsapp = DEF.texte.whatsapp; T.erinnerung = DEF.texte.erinnerung; T.anpassung = DEF.texte.anpassung; ch(); rr(); } }, 'Standard'))),
      sec('Teile A–G: Titel und Beschreibung', reset('teile'), PART_IDS.map(id => el('div', { class: 'stack' }, el('span', { class: 'label', text: 'Teil ' + ltr(id) }), fT(E.teile[id], 't', 'Titel'), fT(E.teile[id], 'd', 'Beschreibung', true)))),
      sec('Teil A: Funktionen und Teilnahme', null,
        fT(E.a, 'funktion_frage', 'Frage Funktion'), fT(E.a, 'funktion_hinweis', 'Hinweis'), fT(E.a, 'andere_ph', 'Feld «andere Funktion»'),
        el('div', { class: 'row' }, el('b', { text: 'Funktionen' }), reset('funktionen')),
        items(E.funktionen, [{ k: 't', l: 'Funktion' }], { add: () => ({ id: nid('f_'), t: '' }) }),
        fT(E.a, 'teilnahme_frage', 'Frage Teilnahme'),
        items(E.a.teilnahme, [{ k: 't', l: 'Antwort' }], { add: () => ({ id: nid('t_'), t: '' }) }),
        el('div', { class: 'row' }, el('span', { class: 'small muted', text: 'Fragen und Antworten von Teil A' }), reset('a'))),
      sec('Teil B: Themenfelder', reset('felder'), items(E.felder, [{ k: 't', l: 'Themenfeld' }, { k: 'd', l: 'Beschreibung', area: true }], { add: () => ({ id: nid('b_'), t: '', d: '' }) })),
      sec('Teil C: Phasen und Bezugspunkte', null,
        el('div', { class: 'row' }, el('b', { text: 'Phasen' }), reset('phasen')),
        items(E.phasen, [{ k: 't', l: 'Phase' }], { add: () => ({ id: nid('p_'), t: '' }) }),
        el('div', { class: 'row' }, el('b', { text: 'Bezugspunkte' }), reset('bezugspunkte')),
        items(E.bezugspunkte, [{ k: 'p', l: 'Phase', sel: () => E.phasen }, { k: 'z', l: 'Zeit', w: '160px' }, { k: 't', l: 'Text' }], { remove: true, showId: false, add: () => ({ p: (E.phasen[0] || {}).id, z: '', t: '' }) })),
      sec('Teil D: Fragenblöcke', reset('fragen'),
        items(E.fragen, [{ k: 't', l: 'Titel des Blocks' }, { k: 'fn', l: 'Vorgewählt für die Funktionen', chips: () => vis(E.funktionen) }], {
          add: () => ({ id: nid('d_'), t: '', fn: [], q: [] }),
          sub: it => el('div', { class: 'stack', style: 'padding-left:12px;border-left:3px solid var(--hair)' }, el('span', { class: 'small muted', text: 'Fragen' }),
            items(it.q = it.q || [], [{ k: 't', l: 'Frage', area: true }], { add: () => ({ id: nid(it.id + '_'), t: '' }) }))
        })),
      sec('Teil C: Kategorien und Bereiche (Retrospektive)', null,
        el('div', { class: 'row' }, el('b', { text: 'Kategorien' }), reset('kategorien')), items(E.kategorien, [{ k: 't', l: 'Kategorie' }], { add: () => ({ id: nid('k_'), t: '' }) }),
        el('div', { class: 'row' }, el('b', { text: 'Bereiche' }), reset('bereiche')), items(E.bereiche, [{ k: 't', l: 'Bereich' }], { add: () => ({ id: nid('r_'), t: '' }) })),
      sec('Teil E: Runbooks', null,
        el('div', { class: 'row' }, el('b', { text: 'Einstiegsfragen' }), reset('rb')),
        fT(E.rb, 'nutzung_frage', 'Frage Nutzung'), items(E.rb.nutzung, [{ k: 't', l: 'Antwort' }], { add: () => ({ id: nid('n_'), t: '' }) }),
        fT(E.rb, 'warum_frage', 'Frage «warum nicht»'), items(E.rb.warum, [{ k: 't', l: 'Grund' }], { add: () => ({ id: nid('w_'), t: '' }) }), fT(E.rb, 'warum_ph', 'Feld Ergänzung'),
        fT(E.rb, 'fehlte_frage', 'Frage «was hätte gefehlt»', true),
        el('div', { class: 'row' }, el('b', { text: 'Runbooks' }), reset('runbooks')),
        items(E.runbooks, [{ k: 'g', l: 'Abschnitt' }, { k: 't', l: 'Runbook' }], { add: () => ({ id: nid('rb_'), g: '', t: '' }) })),
      sec('Teil F: Fragen', reset('g'), items(E.g, [{ k: 't', l: 'Frage', area: true }], { add: () => ({ id: nid('g_'), t: '' }) })),
      sec('Teil G: Fragen und Antworten', reset('h'),
        fT(E.h, 'bereitschaft_frage', 'Frage Bereitschaft'), items(E.h.bereitschaft, [{ k: 't', l: 'Antwort' }], { add: () => ({ id: nid('h_'), t: '' }) }),
        fT(E.h, 'rolle_frage', 'Frage Wunschrolle'),
        fT(E.h, 'verf_frage', 'Frage Verfügbarkeit'), items(E.h.verf, [{ k: 't', l: 'Antwort' }], { add: () => ({ id: nid('v_'), t: '' }) }), fT(E.h, 'verf_ph', 'Feld Ergänzung'),
        fT(E.h, 'trainings_frage', 'Frage Trainings'), fT(E.h, 'voraus_frage', 'Frage Voraussetzungen'), fT(E.h, 'anliegen_frage', 'Frage Anliegen')),
      sec('Präsentation am Debriefing: Folien', reset('folien'),
        el('p', { class: 'note', text: 'Reihenfolge, Zeiten und Texte der Folien. «Beginn» und «Ende» steuern die Zeitanzeige oben in der Präsentation. Folien vom Typ «Pre-Read» zeigen den gewählten Abschnitt in seiner aktuellen Fassung (Text dort bearbeiten), Folien vom Typ «Abstimmung» die gewählte Frage (unter «Abstimmung» bearbeiten). Ist bei diesen der Titel leer, gilt der Titel des Abschnitts oder der Frage. Im Text: - Aufzählung, **fett**.' }),
        items(E.folien, [{ k: 'z', l: 'Beginn (z. B. 15:40)', w: '160px' }, { k: 'e', l: 'Ende (z. B. 15:55)', w: '160px' }, { k: 'g', l: 'Überzeile (z. B. Schlüsselmoment a)' }, { k: 't', l: 'Titel' }, { k: 'b', l: 'Text der Folie (nur bei «Text», «Eröffnung» und externem Beitrag)', area: true }, { k: 'url', l: 'Link auf der Folie (https://…)' }, { k: 'urlt', l: 'Beschriftung des Link-Knopfs' }],
          { showId: false, add: () => ({ z: '', e: '', k: 'text', t: 'Neue Folie', b: '' }), sub: it => {
            const cur = (it.k === 'wiki' || it.k === 'poll') ? it.k + ':' + it.id : it.k;
            const opts = [...FOL_KINDS,
              ...FREF.wiki.map(x => ['wiki:' + x.id, 'Pre-Read: ' + x.title]), ...FREF.polls.map(x => ['poll:' + x.id, 'Abstimmung: ' + x.title])];
            if (!opts.some(o => o[0] === cur)) opts.push([cur, cur + ' (nicht gefunden)']);
            return el('label', { class: 'small' }, 'Inhalt ', el('select', { onchange: e => { const [k, id] = e.target.value.split(':'); it.k = k; if (id) it.id = id; else delete it.id; ch(); } },
              opts.map(o => el('option', { value: o[0], selected: o[0] === cur ? true : null }, o[1]))));
          } })),
      sec('Links und Infos zum Debriefing: Ablauf 18.12.', reset('ablauf'), items(E.ablauf, [{ k: 'z', l: 'Zeit', w: '120px' }, { k: 't', l: 'Programmpunkt' }], { remove: true, showId: false, add: () => ({ z: '', t: '' }) })));
  }

  const SECTION = { teile: 'Teile A–G', a: 'Teil A', funktionen: 'Funktionen', felder: 'Teil B: Themenfelder', phasen: 'Teil C: Phasen', bezugspunkte: 'Teil C: Bezugspunkte',
    fragen: 'Teil D: Fragenblöcke', kategorien: 'Teil C: Kategorien', bereiche: 'Teil C: Bereiche', rb: 'Teil E: Einstiegsfragen', runbooks: 'Teil E: Runbooks', g: 'Teil F', h: 'Teil G', ablauf: 'Ablauf 18.12.', folien: 'Präsentation' };
  function changeSummary(before, after) {
    const d = diff(before, after), out = new Set();
    for (const k of Object.keys(d)) {
      if (k === 'texte') Object.keys(d.texte).forEach(j => out.add(/whatsapp|erinnerung/.test(j) ? 'WhatsApp-Texte' : 'Startseite und Allgemein'));
      else out.add(SECTION[k] || k);
    }
    return [...out].join(', ');
  }

  // ---------- Zugang und Routen ----------
  function gate(text) {
    app.replaceChildren(el('main', {}, el('div', { class: 'card stack gate' },
      el('div', { class: 'logo' }, el('img', { src: './img/logo.png', alt: 'Wicki Partners Ballonteam' })),
      el('h1', { text: 'Debriefing GB26' }),
      el('p', { text: text }),
      el('p', { class: 'note', text: C.texte.gate_hinweis }))));
  }
  function switchGate(cur, t) {
    const rolle = cur.admin ? 'Admin' : 'Redaktion';
    app.replaceChildren(el('main', {}, el('div', { class: 'card stack gate' },
      el('div', { class: 'logo' }, el('img', { src: './img/logo.png', alt: 'Wicki Partners Ballonteam' })),
      el('h1', { text: 'Anderer Link' }),
      el('p', { text: `Du bist in diesem Browser als ${cur.name} (${rolle}) angemeldet. Der geöffnete Link gehört einer anderen Person.` }),
      el('p', { text: `Übernimmst du ihn, bist du hier nicht mehr ${rolle} – zurück kommst du nur mit deinem eigenen Link. Zum Testen den fremden Link besser in einem privaten Fenster öffnen.` }),
      el('div', { class: 'row' },
        el('button', { onclick: () => { location.hash = cur.admin ? '#admin' : '#start'; boot(); } }, 'Als ' + rolle + ' bleiben'),
        el('button', { class: 'danger', onclick: () => { API.setToken(t); boot(); } }, 'Link übernehmen')))));
  }
  function route() {
    if (!S.me) return;
    liveStop();
    const h = (location.hash || '#start').slice(1);
    if (h.startsWith('teil-')) { const x = h.slice(5).toUpperCase(); return viewPart(FROM_SHOWN[x] || x); }
    if (h === 'gemeinsam') return viewShared();
    if (h.startsWith('preread')) return viewPreread();
    if (h === 'team27') return viewTeam();
    if (h === 'abstimmung') return viewLiveAdmin();
    if (h === 'beamer') return viewBeamer();
    if (h === 'regie') return viewRegie();
    if (h === 'admin') return viewAdmin();
    if (h === 'texte') return viewTexte();
    if (h === 'protokoll') return viewProtokoll();
    if (h === 'druck') return viewDruck();
    if (h === 'druck-g') return viewDruckG();
    return viewStart();
  }
  async function boot() {
    const lv = location.hash.match(/^#live=([A-Za-z0-9_-]{4,40})$/);
    if (lv) return viewLive(lv[1]);          // Abstimmung über den QR-Code: ohne persönlichen Link
    const m = location.hash.match(/^#t=([A-Za-z0-9_-]{20,100})$/);
    if (m) {
      history.replaceState(null, '', location.pathname + '#start');
      if (API.token && API.token !== m[1]) {           // als Admin oder Redaktion angemeldet und fremden Link geöffnet: zuerst fragen
        let cur = null; try { cur = (await API.me()).me; } catch (e) { /* bisheriger Link ungültig: einfach wechseln */ }
        if (cur && (cur.admin || cur.editor)) return switchGate(cur, m[1]);
      }
      API.setToken(m[1]);
    }
    if (!API.token) return gate(C.texte.gate_text);
    try {
      const [j, tx, im] = await Promise.all([API.me(), API.texts().catch(() => null), API.images().catch(() => [])]);
      POL.list = im || []; polStart(); polPreload();
      S = { me: j.me, deadline: j.deadline, open: j.open, wikiOpen: !!j.wiki_open, named: j.named || {}, confidential: j.confidential };
      S.me.editor = !!(S.me.editor || S.me.admin);
      C = merge(DEF, tx && tx.content); TM = (tx && tx.meta) || null; E = null;
    } catch (e) {
      if (e.status === 401) { API.setToken(null); return gate(e.message); }
      return gate('Die App ist im Moment nicht erreichbar: ' + e.message);
    }
    route();
  }
  window.addEventListener('hashchange', () => {
    if (/^#(t|live)=/.test(location.hash)) return boot();       // Link in einem offenen Tab eingefügt
    if (!S.me) return boot();                                 // von der Abstimmung zurück in die App
    if (S.me) { route(); window.scrollTo(0, 0); if (document.getElementById('polaroid')) polNext(); }
  });
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  boot();
})();
