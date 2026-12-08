const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ok = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** Ziel beim Tippen auf eine Gruppen-Mitteilung (Stufe 3). Ungültige IDs führen zur Übersicht. */
export function groupNotificationPath(data: { groupId?: unknown; sessionId?: unknown; trackId?: unknown; planId?: unknown; chat?: unknown; batch?: unknown } | undefined): string {
  if (!data || !ok(data.groupId)) return '/groups';
  // Termine ausgeben: «Neue Trainingstermine» öffnet die Termine dieser Ausgabe.
  if (ok(data.batch)) return `/trainings/batch/${data.batch}`;
  const g = encodeURIComponent(data.groupId);
  // Community Stufe 3: neue Nachricht im Gruppenchat.
  if (data.chat === true) return `/groups/chat/${g}`;
  // Vereinsmodus (PR D): Trainingstag öffnen.
  if (ok(data.planId)) return `/groups/plan/${data.planId}?groupId=${g}`;
  if (ok(data.sessionId) && ok(data.trackId)) return `/groups/track/${data.trackId}?groupId=${g}&sessionId=${data.sessionId}`;
  if (ok(data.sessionId)) return `/groups/session/${data.sessionId}?groupId=${g}`;
  return `/groups/${g}`;
}
