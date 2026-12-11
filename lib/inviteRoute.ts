import { codeFromInviteUrl } from '@/features/tracking-exchange/groups/joinService';
import { parseContactCode } from '@/services/contactService';
import { normalizeCode } from '@/services/trainerService';

// Einladungslinks https://anyvo.app/beitreten#… (Webseite legal-web/beitreten.html, gleiche Schlüssel
// wie legal-web/assets/join-invite.js). Für Universal Links/App Links ab dem nächsten nativen Build.

/** Ziel je Einladungsart: #trainer=… → Meine Trainer, #kontakt=… → Kontakt hinzufügen, sonst Gruppe/Verein. */
export function inviteRoute(url: string | null | undefined): { pathname: string; params?: { code: string } } {
  const value = url ?? '';
  const trainer = /[#&]trainer=([^&#\s]+)/i.exec(value);
  if (trainer) {
    let raw = trainer[1];
    try { raw = decodeURIComponent(raw); } catch { /* roh weiter */ }
    const code = normalizeCode(raw);
    return /^CANIS-[A-Z0-9]{4}$/.test(code) ? { pathname: '/trainer', params: { code } } : { pathname: '/trainer' };
  }
  if (/[#&]kontakt=/i.test(value)) {
    const code = parseContactCode(value);
    return /^[0-9A-F]{12}$/.test(code) ? { pathname: '/contacts/add', params: { code } } : { pathname: '/contacts/add' };
  }
  const code = codeFromInviteUrl(url);
  return code ? { pathname: '/groups/join', params: { code } } : { pathname: '/groups/join' };
}
