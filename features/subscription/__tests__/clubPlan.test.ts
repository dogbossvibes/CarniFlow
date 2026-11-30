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
