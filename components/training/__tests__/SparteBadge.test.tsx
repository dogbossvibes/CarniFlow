import TestRenderer, { act, type ReactTestRenderer, type ReactTestInstance } from 'react-test-renderer';
import { Text } from 'react-native';
import { SparteBadge, BADGE_BG } from '@/components/training/SparteBadge';
import { SPARTEN_STIL } from '@/constants/spartenStil';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));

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

describe('SparteBadge – Buchstaben-Icon', () => {
  it('zeigt den Buchstaben der Sparte', () => {
    let node!: ReactTestRenderer;
    act(() => { node = TestRenderer.create(<SparteBadge sparteKey="mondioring" />); });
    expect(node.root.findByType(Text).props.children).toBe('MR');
  });

  it('Eigene zeigt den Stern statt eines Buchstabens', () => {
    let node!: ReactTestRenderer;
    act(() => { node = TestRenderer.create(<SparteBadge sparteKey="eigene" />); });
    expect(node.root.findAllByType(Text)).toHaveLength(0);
    expect(node.root.findAll((n: ReactTestInstance) => (n.type as unknown) === 'Ionicons' && n.props.name === 'star').length).toBeGreaterThan(0);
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
