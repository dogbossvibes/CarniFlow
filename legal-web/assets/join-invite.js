/*
 * ANYVO – Einladungsseite /beitreten
 *
 * Liest den Einladungscode aus dem Fragment (#code=ABCD-EF01-2345). Das Fragment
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

  /** Code aus «#code=…» (oder nur «#…»). null = kein gültiger Code. Nur 0-9/A-F, wie vom Server vergeben. */
  function parseInviteCode(hash) {
    let raw = String(hash || '').replace(/^#/, '');
    let m = /(?:^|&)code=([^&]*)/i.exec(raw);
    let value = m ? m[1] : raw;
    try { value = decodeURIComponent(value); } catch (_e) { /* roh weiter */ }
    let code = value.replace(/[^0-9a-z]/gi, '').toUpperCase();
    if (code.length !== CODE_LENGTH || !/^[0-9A-F]+$/.test(code)) return null;
    return code;
  }

  /** ABCD-EF01-2345 zum Abtippen. */
  function formatCode(code) {
    return code.replace(/(.{4})(?=.)/g, '$1-');
  }

  /** Ziel für «In ANYVO öffnen». Nur das feste ANYVO-Scheme, der Code ist vorher geprüft. */
  function appLink(code) {
    return code ? APP_LINK_PREFIX + code : 'anyvo://';
  }

  function init(win, doc) {
    let code = parseInviteCode(win.location.hash);
    let open = doc.querySelector('[data-open-app]');
    if (open) open.setAttribute('href', appLink(code));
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

  return { APP_LINK_PREFIX: APP_LINK_PREFIX, CODE_LENGTH: CODE_LENGTH, parseInviteCode: parseInviteCode, formatCode: formatCode, appLink: appLink, init: init };
});
