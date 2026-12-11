/*
 * ANYVO – Einladungsseite /beitreten
 *
 * Liest den Einladungscode aus dem Fragment: #code=ABCD-EF01-2345 (Verein/Gruppe),
 * #kontakt=ABCD-EF01-2345 (Kontakt, z. B. für eine Betreuung) oder #trainer=CANIS-1234. Das Fragment
 * geht nie an den Server: Vercel sieht nur /beitreten, nicht den Code.
 * Nichts wird gespeichert, geloggt oder an Dritte geschickt (keine Cookies, kein Storage).
 * Läuft im Browser (window.AnyvoJoinInvite) und ist als CommonJS-Modul testbar.
 */
(function (root, factory) {
  let api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.AnyvoJoinInvite = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Gleich wie GROUP_JOIN_APP_LINK_PREFIX und GROUP_CODE_LENGTH in der App (joinService.ts).
  let APP_LINK_PREFIX = 'anyvo://groups/join?code=';
  let CODE_LENGTH = 12;
  // Gleich wie CONTACT_LINK_PREFIX (contactService.ts) und die Trainer-Seite (app/trainer/index.tsx, Parameter code).
  let CONTACT_APP_LINK_PREFIX = 'anyvo://contacts/add?code=';
  let TRAINER_APP_LINK_PREFIX = 'anyvo://trainer?code=';
  // Je Art ein fester Schlüssel und ein festes Ziel. Was nicht passt, wird verworfen.
  let KINDS = ['group', 'contact', 'trainer'];

  function param(raw, key) {
    let m = new RegExp('(?:^|&)' + key + '=([^&]*)', 'i').exec(raw);
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch (_e) { return m[1]; }
  }

  function hex12(value) {
    let code = String(value).replace(/[^0-9a-z]/gi, '').toUpperCase();
    return code.length === CODE_LENGTH && /^[0-9A-F]+$/.test(code) ? code : null;
  }

  /** CANIS-1234 (wie normalizeCode in trainerService.ts, aber streng: genau 4 Zeichen). */
  function trainerCode(value) {
    let v = String(value).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (v.indexOf('CANIS') === 0) v = v.slice(5);
    return /^[A-Z0-9]{4}$/.test(v) ? 'CANIS-' + v : null;
  }

  /**
   * Art und Code aus dem Fragment. null = kein gültiger Code.
   * #trainer=… und #kontakt=… haben Vorrang vor #code=…; ein nacktes #… gilt als Gruppencode.
   */
  function parseInvite(hash) {
    let raw = String(hash || '').replace(/^#/, '');
    let t = param(raw, 'trainer');
    if (t !== null) { let c = trainerCode(t); return c ? { kind: 'trainer', code: c } : null; }
    let k = param(raw, 'kontakt');
    if (k !== null) { let c = hex12(k); return c ? { kind: 'contact', code: c } : null; }
    let g = param(raw, 'code');
    let c = hex12(g !== null ? g : raw);
    return c ? { kind: 'group', code: c } : null;
  }

  /** Gruppencode aus «#code=…» (oder nur «#…»). null = kein gültiger Code. Nur 0-9/A-F, wie vom Server vergeben. */
  function parseInviteCode(hash) {
    let inv = parseInvite(hash);
    return inv && inv.kind === 'group' ? inv.code : null;
  }

  /** ABCD-EF01-2345 zum Abtippen. Trainer-Codes haben ihren Bindestrich schon. */
  function formatCode(code) {
    if (/^CANIS-/.test(code)) return code;
    return code.replace(/(.{4})(?=.)/g, '$1-');
  }

  /** Ziel für «In ANYVO öffnen». Nur das feste ANYVO-Scheme, der Code ist vorher geprüft. */
  function appLink(code) {
    return code ? APP_LINK_PREFIX + code : 'anyvo://';
  }

  /** Ziel je Art. Nur feste ANYVO-Ziele, der Code ist vorher geprüft. */
  function inviteAppLink(inv) {
    if (!inv) return 'anyvo://';
    if (inv.kind === 'contact') return CONTACT_APP_LINK_PREFIX + inv.code;
    if (inv.kind === 'trainer') return TRAINER_APP_LINK_PREFIX + inv.code;
    return APP_LINK_PREFIX + inv.code;
  }

  function init(win, doc) {
    let inv = parseInvite(win.location.hash);
    let code = inv ? inv.code : null;
    let kind = inv ? inv.kind : 'group';
    // Texte je Art: [data-for="group|contact|trainer"]. Ohne gültigen Code bleiben die Vereinstexte.
    let parts = doc.querySelectorAll('[data-for]');
    for (let i = 0; i < parts.length; i++) parts[i].hidden = parts[i].getAttribute('data-for') !== kind;
    let titles = { group: 'Einladung in deinen Verein – ANYVO', contact: 'Einladung zu ANYVO', trainer: 'Einladung von deiner Trainer:in – ANYVO' };
    if (titles[kind]) doc.title = titles[kind];
    let open = doc.querySelector('[data-open-app]');
    if (open) open.setAttribute('href', inviteAppLink(inv));
    let codeBox = doc.querySelector('[data-code]');
    let codeStep = doc.querySelector('[data-code-step]');
    let noCode = doc.querySelector('[data-no-code]');
    if (code) {
      if (codeBox) codeBox.textContent = formatCode(code);
    } else {
      if (codeStep) codeStep.hidden = true;
      if (noCode) noCode.hidden = false;
    }
  }

  return {
    APP_LINK_PREFIX: APP_LINK_PREFIX, CONTACT_APP_LINK_PREFIX: CONTACT_APP_LINK_PREFIX, TRAINER_APP_LINK_PREFIX: TRAINER_APP_LINK_PREFIX,
    CODE_LENGTH: CODE_LENGTH, KINDS: KINDS, parseInvite: parseInvite, parseInviteCode: parseInviteCode, formatCode: formatCode,
    appLink: appLink, inviteAppLink: inviteAppLink, init: init,
  };
});
