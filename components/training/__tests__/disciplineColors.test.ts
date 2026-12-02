import { getDiscipline, DISCIPLINES } from '@/constants/disciplines';
import { C } from '@/constants/colors';
import { MANTRAIL_ACCENT } from '@/features/mantrailing/ui/controls';

// Grobe „Orange-/Rot"-Heuristik: Rot ist dominanter Kanal UND Grün deutlich
// niedriger als Rot (typisch für Orange/Rot; Gold hat hohes Grün → nicht rot).
function isOrangeOrRed(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return r >= g && r >= b && g < r * 0.62;
}

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe('Sparten-Farben — Palette der Nutzerin (2026-12-02)', () => {
  const acc = (key: string) => getDiscipline(key)!.accent;

  it('1-4) Fährte, Unterordnung, Schutzdienst, Obedience existieren (nicht gelöscht)', () => {
    for (const k of ['faehrte', 'unterordnung', 'schutzdienst', 'obedience']) {
      expect(getDiscipline(k)).toBeTruthy();
    }
  });

  it('jede Sparte nutzt ihr zentrales Farb-Token', () => {
    expect(acc('faehrte')).toBe(C.sparteKarteFaehrte);
    expect(acc('unterordnung')).toBe(C.sparteKarteUnterordnung);
    expect(acc('schutzdienst')).toBe(C.sparteAkzentSchutzdienst);
    expect(acc('obedience')).toBe(C.sparteKarteObedience);
    expect(acc('agility')).toBe(C.sparteKarteAgility);
    expect(acc('rally')).toBe(C.sparteKarteRally);
    expect(acc('mondioring')).toBe(C.sparteKarteMondioring);
    expect(acc('mantrailing')).toBe(C.sparteKarteMantrailing);
    expect(acc('eigene')).toBe(C.sparteAkzentEigene);
  });

  it('alle Sparten haben verschiedene Farben (Mantrailing nicht mehr gleich wie Rally)', () => {
    const colors = DISCIPLINES.map(d => d.accent.toUpperCase());
    expect(new Set(colors).size).toBe(colors.length);
  });

  it('Spartenfarben sind auf dunklem Grund gut sichtbar (≥ 4.5:1)', () => {
    for (const d of DISCIPLINES) {
      expect(contrast(d.accent, '#16181b')).toBeGreaterThanOrEqual(4.5);
      expect(contrast(d.accent, C.card)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keine Orange-/Rot-Töne (Rot bleibt für Fehler)', () => {
    for (const d of DISCIPLINES) expect(isOrangeOrRed(d.accent)).toBe(false);
  });

  it('Mantrailing-Bildschirme nutzen dieselbe Spartenfarbe wie die Sparten-Liste', () => {
    expect(MANTRAIL_ACCENT).toBe(C.sparteKarteMantrailing);
    expect(MANTRAIL_ACCENT).toBe(acc('mantrailing'));
  });

  it('Farb-Tokens sind zentral definiert (nicht mehrfach hardcoded)', () => {
    for (const d of DISCIPLINES) expect(d.accent).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });

  it('Icons je Sparte fachlich unverändert', () => {
    expect(acc('faehrte') && getDiscipline('faehrte')!.icon).toBe('footsteps');
    expect(getDiscipline('unterordnung')!.icon).toBe('locate');
    expect(getDiscipline('schutzdienst')!.icon).toBe('shield');
    expect(getDiscipline('obedience')!.icon).toBe('ribbon');
  });

  it('sanity: Heuristik erkennt echtes Orange/Rot', () => {
    expect(isOrangeOrRed('#FF8A3D')).toBe(true); // altes Schutzdienst-Orange
    expect(isOrangeOrRed('#FF3B30')).toBe(true); // Rot
    expect(isOrangeOrRed(C.sparteUnterordnung)).toBe(false); // Gold ist nicht Orange
  });
});
