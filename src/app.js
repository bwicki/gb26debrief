/* gb26debrief.wicki.aero – Oberfläche. Seiten: #start, #teil-A … #teil-H (persönliche Vorbereitung), #gemeinsam (Links und Infos zum Debriefing), #admin, #texte.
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
  const PART_IDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const ANON_OK = { B: 1, C: 1, D: 1, E: 1, F: 1, G: 1 };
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

  function partStatus(id) {
    if (id === 'H') return S.confidential ? ['ok', 'gespeichert ' + dmy(S.confidential.updated)] : (LS.get(key('H', 'draft')) ? ['', 'Entwurf'] : ['', 'offen']);
    const sent = LS.get(key(id, 'sent'));
    if (S.named[id]) return ['ok', 'mit Namen ' + dmy(S.named[id].updated)];
    if (sent) return ['ok', 'anonym abgeschickt'];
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
    const nav = [['start', 'Start'], ['teil-A', 'Persönliche Vorbereitung'], ['gemeinsam', 'Links und Infos zum Debriefing']];
    if (S.me.admin) nav.push(['admin', 'Admin'], ['protokoll', 'Protokoll']);
    if (S.me.editor) nav.push(['texte', 'Texte']);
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
      return el('a', { href: '#teil-' + id, class: c, 'aria-current': id === cur ? 'page' : null },
        el('span', { class: 'ic' }, icon(id, 22, id === cur), el('b', { text: id })), el('span', { text: P(id).t }), el('span', { class: 'st', text: st }));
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
        el('p', { text: fill(T.termin) }),
        el('p', { text: fill(T.start_ziel) }),
        el('p', {}, el('b', { text: fill(T.start_frist) }))),
      el('div', { class: 'card stack' },
        el('h2', { text: 'Persönliche Vorbereitung' }), stepsNav(null),
        el('div', { class: 'row' },
          el('a', { class: 'btn', href: '#teil-' + nextOpenPart() }, 'Weiterarbeiten'),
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
    const d = draftOf(id);
    const save = () => LS.set(key(id, 'draft'), d);
    const rerender = () => { const y = window.scrollY; viewPart(id); window.scrollTo(0, y); };
    const mode = part.anon ? (LS.get(key(id, 'mode')) || 'named') : 'named';
    const showFn = LS.get(key(id, 'fn'), false);
    const sent = LS.get(key(id, 'sent'));
    const ro = !S.open;
    const prev = idx > 0 ? el('a', { class: 'btn sec', href: '#teil-' + PART_IDS[idx - 1] }, '← ' + PART_IDS[idx - 1]) : el('span');
    const next = idx < PART_IDS.length - 1 ? el('a', { class: 'btn sec', href: '#teil-' + PART_IDS[idx + 1] }, PART_IDS[idx + 1] + ' →') : el('a', { class: 'btn sec', href: '#start' }, 'Übersicht');

    const modeBox = part.anon ? el('div', { class: 'mode pol-next' },
      el('span', { class: 'label', text: 'Abgabe' }),
      el('div', { class: 'seg' },
        el('button', { 'aria-pressed': mode === 'named' ? 'true' : 'false', onclick: () => { LS.set(key(id, 'mode'), 'named'); rerender(); } }, 'Mit Namen'),
        el('button', { 'aria-pressed': mode === 'anon' ? 'true' : 'false', onclick: () => { LS.set(key(id, 'mode'), 'anon'); rerender(); } }, 'Anonym')),
      mode === 'anon' ? el('label', {}, el('input', { type: 'checkbox', checked: showFn, onchange: e => LS.set(key(id, 'fn'), e.target.checked) }), 'Funktion anzeigen (' + (fnLabels().join(', ') || 'in Teil A noch keine gewählt') + ')') : null,
      mode === 'anon' && S.named[id] ? el('span', { class: 'small', text: 'Beim anonymen Absenden wird deine namentliche Fassung dieses Teils gelöscht.' }) : null) : null;

    const head = titleRow({ icon: icon(id, 52, true), title: 'Teil ' + id + ' – ' + part.t, desc: fill(part.d),
      extra: ro ? el('div', { class: 'confirm', text: 'Die Frist ist abgelaufen; Eingaben sind nicht mehr möglich.' }) : null });

    if (part.anon && mode === 'anon' && sent && !LS.get(key(id, 'draft'))) {
      shell('teil-' + id, stepsNav(id, true), head, modeBox,
        el('div', { class: 'locked' }, 'Teil ' + id + ' wurde am ' + dmy(sent) + ' anonym abgeschickt. Er lässt sich nicht mehr ändern. ',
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
            if (id === 'H') { const r = await API.saveConfidential(d); S.confidential = { data: d, updated: r.updated }; }
            else { const r = await API.saveNamed(id, d); S.named[id] = { data: d, updated: r.updated }; }
            LS.del(key(id, 'draft')); msg('Teil ' + id + ' gespeichert.'); rerender();
          } catch (e) { err(e); }
        } }, id === 'H' ? 'Vertraulich speichern' : 'Mit Namen speichern'));
      } else {
        const confirmBox = el('div', { class: 'confirm', hidden: true },
          el('span', { text: 'Anonym abschicken? Danach lässt sich dieser Eintrag nicht mehr ändern.' }),
          el('button', { onclick: async () => {
            try {
              await API.sendAnon(id, d, LS.get(key(id, 'fn'), false) ? fnLabels().join(', ') : null);
              if (S.named[id]) { await API.deleteNamed(id); delete S.named[id]; }
              LS.set(key(id, 'sent'), new Date().toISOString().slice(0, 10)); LS.del(key(id, 'draft'));
              msg('Teil ' + id + ' anonym abgeschickt.'); rerender();
            } catch (e) { err(e, true); }
          } }, 'Ja, anonym abschicken'),
          el('button', { class: 'sec', onclick: () => { confirmBox.hidden = true; } }, 'Abbrechen'));
        actions.append(confirmBox, el('button', { onclick: () => { confirmBox.hidden = false; } }, 'Anonym abschicken'));
      }
    }
    shell('teil-' + id, stepsNav(id, true), head, modeBox, form, msgs, el('div', { class: 'spread' }, prev, actions, next));
  }

  // ---------- Formularbausteine ----------
  const ta = (obj, k, save, ph) => el('textarea', { placeholder: ph || '', value: obj[k] || '', oninput: e => { obj[k] = e.target.value; save(); } });
  const tx = (obj, k, save, ph) => el('input', { type: 'text', placeholder: ph || '', value: obj[k] || '', oninput: e => { obj[k] = e.target.value; save(); } });
  const q = (title, ...rest) => el('div', { class: 'q' }, el('div', { class: 'qt', text: title }), ...rest);
  function choice(obj, k, opts, save, rr) {
    return el('div', { class: 'chips' }, vis(opts).map(o => el('button', { class: 'chip', 'aria-pressed': obj[k] === o.id ? 'true' : 'false', onclick: () => { obj[k] = obj[k] === o.id ? '' : o.id; save(); rr(); } }, o.t)));
  }
  function sel(value, opts, onchange) { return el('select', { onchange: e => onchange(e.target.value) }, opts.map(o => el('option', { value: o.id, selected: o.id === value ? true : null }, o.t))); }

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
        return el('div', { class: 'q' },
          el('div', { class: 'qt', text: (i + 1) + '  ' + fd.t }), el('div', { class: 'qd', text: fd.d || '' }),
          el('div', { class: 'rate' }, [1, 2, 3, 4, 5, 0].map(v => el('button', { 'aria-pressed': f.r === v ? 'true' : 'false', onclick: () => { f.r = f.r === v ? undefined : v; save(); rr(); } }, v === 0 ? 'k. A.' : String(v)))),
          ta(f, 'k', save, 'Kommentar'));
      }));
    },
    C(d, save, rr) {
      d.marken = d.marken || [];
      const ph = vis(C.phasen);
      return el('div', { class: 'stack' },
        el('details', {}, el('summary', { text: 'Bezugspunkte aus Notion und Fahrtdaten anzeigen' }),
          ph.map(p => [el('div', { class: 'phase', text: p.t }),
            el('ul', { class: 'bez' }, (C.bezugspunkte || []).filter(b => b.p === p.id).map(b => el('li', {}, el('span', { class: 't', text: b.z }), el('span', { text: b.t }))))])),
        d.marken.length ? null : el('p', { class: 'note', text: 'Noch keine Markierung.' }),
        d.marken.map((m, i) => el('div', { class: 'item' },
          sel(m.phase, ph, v => { m.phase = v; save(); }),
          el('div', { class: 'seg' },
            el('button', { class: 'g', 'aria-pressed': m.farbe === 'g' ? 'true' : 'false', onclick: () => { m.farbe = 'g'; save(); rr(); } }, 'grün'),
            el('button', { class: 'r', 'aria-pressed': m.farbe === 'r' ? 'true' : 'false', onclick: () => { m.farbe = 'r'; save(); rr(); } }, 'rot')),
          el('div', { class: 'stack' }, tx(m, 'zeit', save, 'Zeitpunkt (optional, z. B. 30.08. 14:00)'), ta(m, 'text', save, 'Ein Satz: was lief gut oder schlecht?')),
          el('button', { class: 'ghost', title: 'Entfernen', onclick: () => { d.marken.splice(i, 1); save(); rr(); } }, '✕'))),
        el('div', {}, el('button', { class: 'sec', onclick: () => { d.marken.push({ phase: (ph[0] || {}).id, farbe: 'g', zeit: '', text: '' }); save(); rr(); } }, '+ Markierung')));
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
      let grp = null;
      return el('div', { class: 'tablewrap' }, el('table', { class: 'grid' },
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
        el('table', { class: 'grid' }, el('tbody', {}, (C.ablauf || []).map(a => el('tr', {}, el('td', { class: 'mono', text: a.z }), el('td', { text: a.t })))))),
      el('div', { class: 'card stack' }, el('h2', { text: 'Ergebnisse und Live-Ansicht' }), el('p', { class: 'note', text: fill(C.texte.gemeinsam_ergebnisse) })));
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
        el('td', { class: 'mono small', text: (p.named_parts.join(' ') || '–') + (p.confidential ? ' · H' : '') }),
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
      el('div', { class: 'card stack' }, el('h2', { text: 'Auswertung (JSON)' }),
        el('div', { class: 'row' },
          el('button', { class: 'sec', onclick: () => dump('gb26debrief_namentlich', API.admin.named) }, 'Teile mit Namen'),
          el('button', { class: 'sec', onclick: () => dump('gb26debrief_teil_H', API.admin.confidential) }, 'Teil H (vertraulich)'),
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
  function renderProtokoll() {
    const t0 = iso => iso ? Date.parse(iso) : 0;
    const people = R.list.filter(p => p.rolle !== 'admin').slice()
      .sort((a, b) => (a.done - b.done) || (t0(a.last_seen) - t0(b.last_seen)) || a.name.localeCompare(b.name));
    const state = p => {
      if (p.done) return el('span', { class: 'badge g', text: 'abgeschlossen' });
      if (p.link_state !== 'aktiv') return el('span', { class: 'badge', text: p.link_state === 'neu' ? 'noch kein Link' : 'Link widerrufen' });
      if (!p.first_seen) return el('span', { class: 'badge r', text: 'Link noch nie geöffnet' });
      return el('span', { class: 'badge' + (calDays(p.last_seen) >= 4 ? ' y' : ''), text: aktivText(p.last_seen) });
    };
    const remindBox = R.remind ? (() => {
      const p = R.remind;
      const t = el('textarea', { value: fill(C.texte.erinnerung, { vorname: p.name.split(' ')[0] }), style: 'min-height:130px' });
      return el('div', { class: 'linkbox' }, el('b', { text: 'Erinnerung an ' + p.name }), t,
        el('div', { class: 'row' },
          el('button', { onclick: () => { window.open('https://wa.me/?text=' + encodeURIComponent(t.value), '_blank', 'noopener'); } }, 'In WhatsApp öffnen'),
          el('button', { class: 'sec', onclick: () => navigator.clipboard.writeText(t.value).then(() => msg('Erinnerung kopiert.')) }, 'Text kopieren'),
          el('button', { class: 'ghost', onclick: () => { R.remind = null; renderProtokoll(); } }, 'Schliessen')),
        el('p', { class: 'note', text: 'Vorlage unter «Texte → WhatsApp-Texte → Erinnerung». Den Kontakt wählst du in WhatsApp selbst.' }));
    })() : null;
    const rows = people.map(p => el('tr', {},
      el('td', {}, el('b', { text: p.name }), el('div', { class: 'small muted', text: [p.funktion, p.team].filter(Boolean).join(' · ') })),
      el('td', {}, state(p)),
      el('td', { class: 'small', text: when(p.first_seen) }),
      el('td', { class: 'small', text: when(p.last_seen) }),
      el('td', { class: 'mono small', text: (p.named_parts.join(' ') || '–') + (p.confidential ? ' · H' : '') }),
      el('td', {}, p.done ? null : el('button', { class: 'sec', onclick: () => { R.remind = p; renderProtokoll(); window.scrollTo(0, 0); } }, 'Erinnern'))));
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
  function viewTexte() {
    if (!S.me.editor) return viewStart();
    if (!E) E = clone(C);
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
        fT(T, 'anon_titel', 'Titel Anonymität'), fT(T, 'anon_regeln', 'Regeln zur Anonymität', 'big', 'Eine Regel pro Zeile.'),
        fT(T, 'protokoll_hinweis', 'Hinweis zum Protokoll (Startseite, unter den Regeln)', true),
        fT(T, 'gemeinsam_ergebnisse', 'Links und Infos zum Debriefing: Hinweis zu Ergebnissen und Live-Ansicht', true),
        fT(T, 'gate_text', 'Zugangsseite ohne Link'), fT(T, 'gate_hinweis', 'Zugangsseite: Hinweis', true)),
      sec('WhatsApp-Texte', null, fT(T, 'whatsapp', 'Einladung mit Link', 'big', 'Platzhalter {vorname} und {link} werden beim Erstellen des Links ersetzt.'),
        fT(T, 'erinnerung', 'Erinnerung (Protokoll → «Erinnern»)', 'big', 'Platzhalter {vorname} und {frist}. Den Link kennt die App nachträglich nicht mehr.'),
        el('div', {}, el('button', { class: 'ghost', onclick: () => { T.whatsapp = DEF.texte.whatsapp; T.erinnerung = DEF.texte.erinnerung; ch(); rr(); } }, 'Standard'))),
      sec('Teile A–H: Titel und Beschreibung', reset('teile'), PART_IDS.map(id => el('div', { class: 'stack' }, el('span', { class: 'label', text: 'Teil ' + id }), fT(E.teile[id], 't', 'Titel'), fT(E.teile[id], 'd', 'Beschreibung', true)))),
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
      sec('Teil E: Kategorien und Bereiche', null,
        el('div', { class: 'row' }, el('b', { text: 'Kategorien' }), reset('kategorien')), items(E.kategorien, [{ k: 't', l: 'Kategorie' }], { add: () => ({ id: nid('k_'), t: '' }) }),
        el('div', { class: 'row' }, el('b', { text: 'Bereiche' }), reset('bereiche')), items(E.bereiche, [{ k: 't', l: 'Bereich' }], { add: () => ({ id: nid('r_'), t: '' }) })),
      sec('Teil F: Runbooks', reset('runbooks'), items(E.runbooks, [{ k: 'g', l: 'Abschnitt' }, { k: 't', l: 'Runbook' }], { add: () => ({ id: nid('rb_'), g: '', t: '' }) })),
      sec('Teil G: Fragen', reset('g'), items(E.g, [{ k: 't', l: 'Frage', area: true }], { add: () => ({ id: nid('g_'), t: '' }) })),
      sec('Teil H: Fragen und Antworten', reset('h'),
        fT(E.h, 'bereitschaft_frage', 'Frage Bereitschaft'), items(E.h.bereitschaft, [{ k: 't', l: 'Antwort' }], { add: () => ({ id: nid('h_'), t: '' }) }),
        fT(E.h, 'rolle_frage', 'Frage Wunschrolle'),
        fT(E.h, 'verf_frage', 'Frage Verfügbarkeit'), items(E.h.verf, [{ k: 't', l: 'Antwort' }], { add: () => ({ id: nid('v_'), t: '' }) }), fT(E.h, 'verf_ph', 'Feld Ergänzung'),
        fT(E.h, 'trainings_frage', 'Frage Trainings'), fT(E.h, 'voraus_frage', 'Frage Voraussetzungen'), fT(E.h, 'anliegen_frage', 'Frage Anliegen')),
      sec('Links und Infos zum Debriefing: Ablauf 18.12.', reset('ablauf'), items(E.ablauf, [{ k: 'z', l: 'Zeit', w: '120px' }, { k: 't', l: 'Programmpunkt' }], { remove: true, showId: false, add: () => ({ z: '', t: '' }) })));
  }

  const SECTION = { teile: 'Teile A–H', a: 'Teil A', funktionen: 'Funktionen', felder: 'Teil B: Themenfelder', phasen: 'Teil C: Phasen', bezugspunkte: 'Teil C: Bezugspunkte',
    fragen: 'Teil D: Fragenblöcke', kategorien: 'Teil E: Kategorien', bereiche: 'Teil E: Bereiche', runbooks: 'Teil F: Runbooks', g: 'Teil G', h: 'Teil H', ablauf: 'Ablauf 18.12.' };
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
    const h = (location.hash || '#start').slice(1);
    if (h.startsWith('teil-')) return viewPart(h.slice(5).toUpperCase());
    if (h === 'gemeinsam') return viewShared();
    if (h === 'admin') return viewAdmin();
    if (h === 'texte') return viewTexte();
    if (h === 'protokoll') return viewProtokoll();
    return viewStart();
  }
  async function boot() {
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
      S = { me: j.me, deadline: j.deadline, open: j.open, named: j.named || {}, confidential: j.confidential };
      S.me.editor = !!(S.me.editor || S.me.admin);
      C = merge(DEF, tx && tx.content); TM = (tx && tx.meta) || null; E = null;
    } catch (e) {
      if (e.status === 401) { API.setToken(null); return gate(e.message); }
      return gate('Die App ist im Moment nicht erreichbar: ' + e.message);
    }
    route();
  }
  window.addEventListener('hashchange', () => {
    if (/^#t=/.test(location.hash)) return boot();       // Link in einem offenen Tab eingefügt
    if (S.me) { route(); window.scrollTo(0, 0); if (document.getElementById('polaroid')) polNext(); }
  });
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  boot();
})();
