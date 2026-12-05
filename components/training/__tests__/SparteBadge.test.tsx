import TestRenderer, { act, type ReactTestRenderer, type ReactTestInstance } from 'react-test-renderer';
import { Image } from 'react-native';
import { SparteBadge, SPARTEN_BILD, hatSparteBild, sparteKeyVonLabel } from '@/components/training/SparteBadge';
import { DISCIPLINES } from '@/constants/disciplines';
import { SPARTEN_STIL } from '@/constants/spartenStil';

const BADGE_BG = '#16181b';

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

describe('SparteBadge – Bild-Icon', () => {
  const render = (k: string, size?: number) => {
    let node!: ReactTestRenderer;
    act(() => { node = TestRenderer.create(<SparteBadge sparteKey={k} size={size} />); });
    return node;
  };

  it('zeigt das Bild der Sparte, ohne Buchstaben', () => {
    const node = render('mondioring');
    expect(node.root.findByType(Image).props.source).toBe(SPARTEN_BILD.mondioring);
    expect(node.root.findAll((n: ReactTestInstance) => n.props.testID === 'sparte-badge-mondioring').length).toBeGreaterThan(0);
  });

  it('jede Sparte hat ein eigenes Bild', () => {
    for (const k of Object.keys(SPARTEN_STIL)) expect(SPARTEN_BILD[k]).toBeDefined();
  });

  it('unbekannte Sparte zeigt das Bild von «Eigene»', () => {
    expect(render('custom:x').root.findByType(Image).props.source).toBe(SPARTEN_BILD.eigene);
  });

  it('die Kachel im Bild misst genau die gewünschte Grösse (Schattenrand aussen)', () => {
    const st = render('faehrte', 40).root.findByType(Image).props.style;
    expect(st.width).toBeCloseTo(40 * 1024 / 820);
    expect(st.left).toBeCloseTo((40 - st.width) / 2);
  });

  it('jeder Buchstabe ist auf der dunklen Kachel gut lesbar (≥ 5:1)', () => {
    for (const stil of Object.values(SPARTEN_STIL)) {
      expect(contrast(stil.buchstabenFarbe, BADGE_BG)).toBeGreaterThanOrEqual(5);
    }
  });

  it('alle Buchstaben-Farben sind verschieden', () => {
    const c = Object.values(SPARTEN_STIL).map(s => s.buchstabenFarbe.toUpperCase());
    expect(new Set(c).size).toBe(c.length);
  });
});

describe('sparteKeyVonLabel / hatSparteBild', () => {
  it('findet für jede feste Sparte ihren Bild-Schlüssel', () => {
    for (const d of DISCIPLINES) expect(sparteKeyVonLabel(d.label)).toBe(d.key);
  });
  it('lässt eigene Kategorien und Unbekanntes beim Symbol', () => {
    expect(sparteKeyVonLabel('Meine eigene Kategorie XY')).toBeNull();
    expect(hatSparteBild('custom:123')).toBe(false);
    expect(hatSparteBild(undefined)).toBe(false);
    expect(hatSparteBild('toString')).toBe(false);
  });
});
