import {
  applyAttendance, attendanceCounts, cleanPollOptions, parseAttendance, parseCancelResult, parseConfirmation, parseUpcomingTrainings,
  directAnnouncementText, parseAnnounceResult, parseHubGroups, pinUntil, roleLabel, singlesOutsideGroups, summarizeRecipients,
} from '../model';

describe('Trainer Hub: Gruppenliste', () => {
  it('liest Gruppen, unbekannte Rolle wird Trainer:in, ungültige Einträge fallen weg', () => {
    const list = parseHubGroups([
      { group_id: 'g1', title: 'Welpen', open: true, my_role: 'owner', member_count: 8, can_announce: true, unread: '2', member_ids: ['a', 'b', 3] },
      { group_id: 'g2', title: 'Fährte', open: false, my_role: 'irgendwas', member_count: -1 },
      { title: 'ohne id' }, null, 'x',
    ]);
    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({ groupId: 'g1', title: 'Welpen', open: true, myRole: 'owner', memberCount: 8, canAnnounce: true, unread: 2, memberIds: ['a', 'b'] });
    expect(list[1]).toMatchObject({ myRole: 'trainer', memberCount: 0, canAnnounce: false, unread: 0, memberIds: [] });
    expect(parseHubGroups(null)).toEqual([]);
  });

  it('Rollen-Text', () => {
    const t = (k: string) => k;
    expect(roleLabel({ myRole: 'owner' }, t)).toBe('roleOwner');
    expect(roleLabel({ myRole: 'organizer' }, t)).toBe('roleOrganizer');
    expect(roleLabel({ myRole: 'trainer' }, t)).toBe('roleTrainer');
  });
});

describe('Trainer Hub: Empfänger', () => {
  const a = { memberIds: ['p1', 'p2', 'p3'] };
  const b = { memberIds: ['p3', 'p4'] };

  it('wer in mehreren Gruppen ist, zählt einmal', () => {
    expect(summarizeRecipients([a, b], [])).toEqual({ people: 4, groups: 2, singles: 0, duplicates: 1 });
  });

  it('Einzelne dazu; Einzelne, die schon in einer Gruppe sind, zählen als doppelt', () => {
    expect(summarizeRecipients([a], ['p9', 'p1', 'p9'])).toEqual({ people: 4, groups: 1, singles: 2, duplicates: 1 });
  });

  it('1:1-Nachricht nur an Einzelne ausserhalb der gewählten Gruppen', () => {
    expect(singlesOutsideGroups([a, b], ['p4', 'p9', 'p9', 'p10'])).toEqual(['p9', 'p10']);
    expect(singlesOutsideGroups([], ['p1'])).toEqual(['p1']);
  });
});

describe('Trainer Hub: Mitteilung', () => {
  it('Anheften bis Ende des n-ten Tages, «nicht» ergibt null', () => {
    const now = new Date(2026, 11, 6, 19, 30);
    expect(pinUntil('none', now)).toBeNull();
    const end3 = new Date(pinUntil('3d', now)!);
    expect([end3.getFullYear(), end3.getMonth(), end3.getDate(), end3.getHours(), end3.getMinutes()]).toEqual([2026, 11, 9, 23, 59]);
    const end7 = new Date(pinUntil('7d', now)!);
    expect(end7.getDate()).toBe(13);
    expect(new Date(pinUntil('1d', now)!).getDate()).toBe(7);
  });

  it('1:1-Text enthält Titel und Text', () => {
    expect(directAnnouncementText(' Platz gesperrt ', ' Wir treffen uns am Wald. ')).toBe('📣 Platz gesperrt\n\nWir treffen uns am Wald.');
  });

  it('Serverantwort: gesendet, übersprungen, Fehler', () => {
    expect(parseAnnounceResult({ broadcast_id: 'b', sent: [{ group_id: 'g1', message: {} }, {}], skipped: [{ group_id: 'g2', reason: 'closed' }, { group_id: 'g3', reason: 'x' }] }))
      .toEqual({ result: { sentGroupIds: ['g1'], skipped: [{ groupId: 'g2', reason: 'closed' }, { groupId: 'g3', reason: 'no_access' }] }, error: null });
    expect(parseAnnounceResult({ error: 'rate_limited' })).toEqual({ result: null, error: 'rate_limited' });
    expect(parseAnnounceResult({ error: 'boom' })).toEqual({ result: null, error: 'failed' });
    expect(parseAnnounceResult(null)).toEqual({ result: null, error: 'failed' });
  });
});

describe('Trainer Hub Stufe 3', () => {
  it('bereinigt Umfrage-Antworten', () => {
    expect(cleanPollOptions([' Ja ', '', 'ja', 'Nein', '  '])).toEqual(['Ja', 'Nein']);
  });
  it('liest kommende Trainings robust', () => {
    expect(parseUpcomingTrainings([
      { plan_id: 'p1', group_id: 'g1', group_title: 'Welpen', title: 'Samstag', starts_at: '2026-12-12T08:30:00Z', yes_count: 3 },
      { plan_id: 'p2', group_id: 'g1', starts_at: '2026-12-13T08:30:00Z', yes_count: 'x' },
      { group_id: 'g1' },
    ])).toEqual([
      { planId: 'p1', groupId: 'g1', groupTitle: 'Welpen', title: 'Samstag', startsAt: '2026-12-12T08:30:00Z', yesCount: 3 },
      { planId: 'p2', groupId: 'g1', groupTitle: '—', title: '—', startsAt: '2026-12-13T08:30:00Z', yesCount: 0 },
    ]);
    expect(parseUpcomingTrainings(null)).toEqual([]);
  });
  it('liest das Ergebnis der Absage', () => {
    expect(parseCancelResult({ cancelled: 2, groups: 1, group_ids: ['g1'] })).toEqual({ cancelled: 2, groupIds: ['g1'], error: null });
    expect(parseCancelResult({ error: 'no_access' }).error).toBe('no_access');
    expect(parseCancelResult({}).error).toBe('failed');
  });
});

describe('Kurs mit Anwesenheit', () => {
  const raw = {
    can_edit: true,
    plan: { plan_id: 'p3', group_id: 'g1', group_title: 'Welpen', title: 'Termin 3', starts_at: '2026-12-09T17:00:00Z', status: 'started', index: 3, total: 8 },
    people: [
      { user_id: 'a', name: 'Anna', dog: 'Bella', response: 'yes', status: 'present', present_so_far: 3, held_so_far: 3 },
      { user_id: 'd', name: 'Daniel', response: 'no', status: 'excused', present_so_far: 1, held_so_far: 3 },
      { user_id: 'e', name: 'Eva', status: 'komisch', present_so_far: 2, held_so_far: 3 },
      { name: 'ohne id' },
    ],
  };
  it('liest die Liste robust', () => {
    const l = parseAttendance(raw)!;
    expect(l.plan).toMatchObject({ index: 3, total: 8, groupTitle: 'Welpen' });
    expect(l.people.map(p => [p.name, p.status, p.declined, p.dog])).toEqual([
      ['Anna', 'present', false, 'Bella'], ['Daniel', 'excused', true, null], ['Eva', 'open', false, null],
    ]);
    expect(attendanceCounts(l.people)).toEqual({ present: 1, excused: 1, absent: 0, open: 1 });
    expect(parseAttendance({ plan: {} })).toBeNull();
  });
  it('führt «bisher» beim Abhaken nach', () => {
    const l = parseAttendance(raw)!;
    const eva = applyAttendance(l, 'e', 'present').people.find(p => p.userId === 'e')!;
    expect([eva.status, eva.presentSoFar]).toEqual(['present', 3]);
    const anna = applyAttendance(l, 'a', 'absent').people.find(p => p.userId === 'a')!;
    expect([anna.status, anna.presentSoFar]).toEqual(['absent', 2]);
  });
  it('liest die Kursbestätigung', () => {
    expect(parseConfirmation({ name: 'Anna', group_title: 'Welpen', held: 3, total: 8, present: 3, dates: ['2026-12-01T17:00:00Z', 5], issued_by: 'Lea' }))
      .toEqual({ name: 'Anna', groupTitle: 'Welpen', held: 3, total: 8, present: 3, dates: ['2026-12-01T17:00:00Z'], issuedBy: 'Lea' });
    expect(parseConfirmation(null)).toBeNull();
  });
});
