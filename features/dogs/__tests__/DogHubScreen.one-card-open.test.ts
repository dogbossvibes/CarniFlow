// Immer nur eine Profil-Karte offen (09.12.2026), inkl. Karte «Betreuung».
// DogHubScreen hat eine sehr grosse Abhängigkeitsfläche; wie in
// DogHubScreen.heat-gating.test.ts wird die Verdrahtung direkt im Quelltext geprüft.
// Das Aufklappverhalten der Betreuungskarte selbst testet DogCareHubCard.test.tsx.
import { readFileSync } from 'fs';

const hub = readFileSync('features/dogs/DogHubScreen.tsx', 'utf8');
const route = readFileSync('app/dog/[id].tsx', 'utf8');

describe('DogHubScreen — immer nur eine Karte offen, Betreuung eingeschlossen', () => {
  it('ein einziger Zustand für alle Karten, Standard: alle zu', () => {
    expect(hub).toMatch(/useState<'care' \| 'tracking' \| 'health' \| 'commands' \| 'goals' \| 'backpack' \| null>\(null\)/);
  });

  it('Umschalten öffnet nur die gewählte Karte (andere klappen damit zu)', () => {
    expect(hub).toMatch(/const toggleSection = \(section: 'care' \| 'tracking' \|/);
    expect(hub).toContain('setExpandedSection(current => current === section ? null : section);');
  });

  it('Betreuung und Fährten hängen an demselben Zustand', () => {
    expect(hub).toContain("carePanel({ expanded: expandedSection === 'care', onToggle: () => toggleSection('care') })");
    expect(hub).toContain("trackingPanel({ expanded: expandedSection === 'tracking', onToggle: () => toggleSection('tracking') })");
  });

  it('das Hundeprofil reicht expanded/onToggle an die Betreuungskarte weiter', () => {
    const block = route.match(/carePanel=\{isOwnerDog \? \(\{ expanded, onToggle \}\) => \([\s\S]{0,1200}?\/>/)?.[0] ?? '';
    expect(block).toContain('<DogCareHubCard');
    expect(block).toContain('expanded={expanded}');
    expect(block).toContain('onToggle={onToggle}');
  });
});
