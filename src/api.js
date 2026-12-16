/* gb26debrief.wicki.aero – Zugriff auf die API. Das Zugangstoken aus dem persönlichen Link bleibt im Browser. */
(function (root) {
  'use strict';
  const LS_T = 'gb26.token';
  let token = null;
  try { token = localStorage.getItem(LS_T); } catch (e) { /* ohne Speicher */ }
  const base = () => String((root.GB26CONFIG || {}).apiBase || '').replace(/\/+$/, '');
  class ApiError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
  function setToken(t) { token = t; try { if (t) localStorage.setItem(LS_T, t); else localStorage.removeItem(LS_T); } catch (e) { /* egal */ } }
  async function call(method, path, body) {
    let r;
    try {
      r = await fetch(base() + path, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) { throw new ApiError(0, 'network', 'Server nicht erreichbar (' + e.message + ')'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(r.status, j.error || 'http', j.message || ('HTTP ' + r.status));
    return j;
  }
  // Bild über die API holen (mit Zugang) und als Objekt-URL zurückgeben
  async function image(id) {
    let r;
    try { r = await fetch(base() + '/api/images/' + encodeURIComponent(id), { headers: token ? { Authorization: 'Bearer ' + token } : {} }); }
    catch (e) { throw new ApiError(0, 'network', 'Server nicht erreichbar (' + e.message + ')'); }
    if (!r.ok) throw new ApiError(r.status, 'http', 'Bild nicht verfügbar (HTTP ' + r.status + ')');
    return URL.createObjectURL(await r.blob());
  }
  root.GB26API = {
    ApiError, setToken, get token() { return token; },
    me: () => call('GET', '/api/me'),
    saveNamed: (part, data) => call('PUT', '/api/named/' + part, { data }),
    deleteNamed: part => call('DELETE', '/api/named/' + part),
    sendAnon: (part, data, funktion) => call('POST', '/api/anon', { part, data, funktion: funktion || null }),
    saveConfidential: data => call('PUT', '/api/confidential', { data }),
    setDone: done => call('POST', '/api/done', { done }),
    docs: () => call('GET', '/api/docs').then(j => j.docs),
    addDoc: o => call('POST', '/api/docs', o),
    deleteDoc: id => call('DELETE', '/api/docs/' + id),
    texts: () => call('GET', '/api/texts'),
    saveTexts: (content, base, summary) => call('PUT', '/api/texts', { content, base: base || null, summary: summary || '' }),
    images: () => call('GET', '/api/images').then(j => j.images),
    log: text => call('POST', '/api/log', { text }),
    live: {
      get: (code, pid, people) => call('GET', '/api/live?code=' + encodeURIComponent(code) + (pid ? '&pid=' + encodeURIComponent(pid) : '') + (people ? '&people=1' : '')),
      idea: (code, pid, text) => call('POST', '/api/live/idea?code=' + encodeURIComponent(code), { pid, text }),
      park: (code, pid, text) => call('POST', '/api/live/park?code=' + encodeURIComponent(code), { pid, text }),
      vote: (code, pid, poll, data) => call('POST', '/api/live/vote?code=' + encodeURIComponent(code), { pid, poll, data })
    },
    park: () => call('GET', '/api/park').then(j => j.park),
    addPark: text => call('POST', '/api/park', { text }),
    team27: () => call('GET', '/api/team27'),
    saveTeam27: o => call('PUT', '/api/team27', o),
    wiki: {
      get: () => call('GET', '/api/wiki'),
      save: (id, base, title, body) => call('PUT', '/api/wiki/' + id, { base, title, body }),
      add: (title, body, after) => call('POST', '/api/wiki', { title, body, after: after || null }),
      remove: id => call('DELETE', '/api/wiki/' + id),
      hist: id => call('GET', '/api/wiki/' + id + '/hist').then(j => j.hist),
      note: (id, text) => call('POST', '/api/wiki/' + id + '/notes', { text }),
      delNote: (id, nid) => call('DELETE', '/api/wiki/' + id + '/notes/' + nid),
      setOpen: open => call('PUT', '/api/wiki/open', { open })
    },
    image,
    admin: {
      participants: () => call('GET', '/api/admin/participants').then(j => j.participants),
      addParticipant: o => call('POST', '/api/admin/participants', o),
      patchParticipant: (id, o) => call('PATCH', '/api/admin/participants/' + id, o),
      link: id => call('POST', '/api/admin/participants/' + id + '/link').then(j => j.token),
      getLink: id => call('GET', '/api/admin/participants/' + id + '/link').then(j => j.token),
      revoke: id => call('POST', '/api/admin/participants/' + id + '/revoke'),
      confidential: () => call('GET', '/api/admin/confidential').then(j => j.items),
      named: () => call('GET', '/api/admin/named').then(j => j.items),
      anon: () => call('GET', '/api/admin/anon').then(j => j.items),
      live: () => call('GET', '/api/admin/live'),
      liveCode: () => call('POST', '/api/admin/live/code'),
      setBeam: o => call('PUT', '/api/admin/live/beam', o),
      addIdea: o => call('POST', '/api/admin/live/ideas', o),
      deleteIdea: id => call('DELETE', '/api/admin/live/ideas/' + id),
      addPark: text => call('POST', '/api/admin/live/park', { text }),
      patchPark: (id, done) => call('PATCH', '/api/admin/live/park/' + id, { done }),
      deletePark: id => call('DELETE', '/api/admin/live/park/' + id),
      addPoll: o => call('POST', '/api/admin/live/polls', o),
      patchPoll: (id, o) => call('PATCH', '/api/admin/live/polls/' + id, o),
      deletePoll: id => call('DELETE', '/api/admin/live/polls/' + id),
      settings: () => call('GET', '/api/admin/settings'),
      setDeadline: d => call('PUT', '/api/admin/settings', { deadline: d }),
      events: before => call('GET', '/api/admin/events' + (before ? '?before=' + before : '')),
      addImage: o => call('POST', '/api/admin/images', o),
      note: text => call('POST', '/api/admin/note', { text }),
      patchImage: (id, o) => call('PATCH', '/api/admin/images/' + encodeURIComponent(id), o),
      deleteImage: id => call('DELETE', '/api/admin/images/' + encodeURIComponent(id))
    }
  };
})(window);
