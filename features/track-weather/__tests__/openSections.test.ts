import { parseOpenSections, toggleOpenSection } from '../openSections';

describe('Wetter-Karte: aufgeklappte Sparten', () => {
  it('Standard und kaputte Werte: alle zu', () => {
    expect(parseOpenSections(null)).toEqual([]);
    expect(parseOpenSections('kaputt')).toEqual([]);
    expect(parseOpenSections('{"a":1}')).toEqual([]);
  });
  it('liest bekannte Sparten in fester Reihenfolge, Unbekanntes fällt weg', () => {
    expect(parseOpenSections('["pull","x","track"]')).toEqual(['track', 'pull']);
  });
  it('auf- und zuklappen', () => {
    expect(toggleOpenSection([], 'pull')).toEqual(['pull']);
    expect(toggleOpenSection(['pull'], 'track')).toEqual(['track', 'pull']);
    expect(toggleOpenSection(['track', 'pull'], 'pull')).toEqual(['track']);
  });
});
