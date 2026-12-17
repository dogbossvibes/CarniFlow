jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

import { availableSparten, selectableSparteQuickActions } from '@/lib/availableSparten';
import { DEFAULT_SPARTEN } from '@/constants/sparten';

describe('selectableSparteQuickActions', () => {
  it('bietet jede im Profil aktive Sparte an (Fährte immer), ohne «Eigene»', () => {
    expect(selectableSparteQuickActions(['Unterordnung', 'Zughundesport', 'Agility', 'Obedience', 'Mondioring', 'Mantrailing', 'Rally', 'Schutzdienst']))
      .toEqual(['track_gps', 'start_obedience', 'sparte_schutzdienst', 'sparte_obedience', 'sparte_agility', 'sparte_rally', 'sparte_mondioring', 'sparte_mantrailing', 'sparte_zughund']);
  });
  it('Fährte und Unterordnung immer, auch wenn im Profil nichts oder nur «IGP» aktiv ist', () => {
    expect(selectableSparteQuickActions([])).toEqual(['track_gps', 'start_obedience']);
    expect(selectableSparteQuickActions(['IGP'])).toEqual(['track_gps', 'start_obedience']);
  });
  it('Training-Tab unverändert: Unterordnung nur, wenn aktiv', () => {
    expect(availableSparten(['IGP']).map(d => d.key)).toEqual(['faehrte', 'eigene']);
  });
  it('Zughundesport erscheint nur, wenn aktiv', () => {
    expect(selectableSparteQuickActions(['Unterordnung'])).not.toContain('sparte_zughund');
    expect(selectableSparteQuickActions(['Zughundesport'])).toContain('sparte_zughund');
  });
  it('Standard-Sparten ohne Profilwahl', () => {
    expect(selectableSparteQuickActions(DEFAULT_SPARTEN)).toEqual(['track_gps', 'start_obedience', 'sparte_schutzdienst', 'sparte_agility']);
  });
});
