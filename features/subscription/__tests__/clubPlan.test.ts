import { parseClubStatus, NO_CLUB } from '../clubPlan';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

it('liest nur echte Wahrheitswerte', () => {
  expect(parseClubStatus(null)).toEqual(NO_CLUB);
  expect(parseClubStatus({ clubRights: 'true', clubPlus: 1 })).toEqual(NO_CLUB);
  expect(parseClubStatus({ clubRights: true })).toEqual({ clubRights: true, clubPlus: false });
});
it('Verein Plus schliesst Vereinsrechte ein', () => {
  expect(parseClubStatus({ clubRights: false, clubPlus: true })).toEqual({ clubRights: true, clubPlus: true });
});

describe('parseGroupClub', () => {
  const { parseGroupClub } = jest.requireActual('../clubPlan') as typeof import('../clubPlan');
  it('ohne Plan oder bei fremden Werten: keine Anzeige', () => {
    expect(parseGroupClub(null)).toBeNull();
    expect(parseGroupClub({ club: null })).toBeNull();
    expect(parseGroupClub({ club: { tier: 'gold', mySeat: true } })).toBeNull();
  });
  it('Mitglied sieht nur den eigenen Stand', () => {
    expect(parseGroupClub({ club: { tier: 'club', mySeat: false } })).toEqual({ tier: 'club', mySeat: false,
      seatLimit: undefined, seatsUsed: undefined, activeUntilMs: undefined, seatUserIds: undefined });
  });
  it('Besitzer:in sieht Zahlen und Plätze', () => {
    expect(parseGroupClub({ club: { tier: 'club_plus', mySeat: true, seatLimit: 60, seatsUsed: 12, activeUntilMs: 1, seatUserIds: ['a', 3, 'b'] } }))
      .toEqual({ tier: 'club_plus', mySeat: true, seatLimit: 60, seatsUsed: 12, activeUntilMs: 1, seatUserIds: ['a', 'b'] });
  });
});
