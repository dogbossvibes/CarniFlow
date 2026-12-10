// Kacheln «Gewicht» und «Tierarzt» in der Gesundheitsakte-Karte des Hundeprofils
// reagierten nicht (10.12.2026): sie waren reine Views. Wie in den übrigen
// DogHubScreen-Tests wird die Verdrahtung direkt im Quelltext geprüft.
import { readFileSync } from 'fs';

const hub = readFileSync('features/dogs/DogHubScreen.tsx', 'utf8');
const route = readFileSync('app/dog/[id].tsx', 'utf8');
const record = readFileSync('app/dog-health-record/[id].tsx', 'utf8');

describe('DogHubScreen — Gesundheitskacheln sind antippbar', () => {
  it('beide Kacheln sind Knöpfe mit Ziel und Fallback auf die Gesundheitsakte', () => {
    expect(hub).toContain('onPress={actions.onOpenWeight ?? actions.onOpenHealthRecord}');
    expect(hub).toContain('onPress={actions.onOpenVetVisits ?? actions.onOpenHealthRecord}');
    expect(hub).not.toMatch(/<View style=\{s\.healthPreviewTile\}>/);
  });

  it('das Hundeprofil führt «Gewicht» zum Gewichtsverlauf und «Tierarzt» zum gefilterten Verlauf', () => {
    expect(route).toContain('onOpenWeight:       () => dog && router.push(`/dog-weight/${dog.id}` as never)');
    expect(route).toMatch(/onOpenVetVisits:\s+\(\) => dog && router\.push\(\{ pathname: '\/dog-health-record\/\[id\]', params: \{ id: dog\.id, filter: 'vet' \} \}/);
  });

  it('die Gesundheitsakte übernimmt nur bekannte Filter und öffnet dann den Verlauf', () => {
    expect(record).toContain('const initialFilter = FILTERS.find(item => item.key === filterParam)?.key ?? null;');
    expect(record).toContain("useState<Tab>(initialFilter ? 'timeline' : 'overview')");
  });

  it('Formular der Gesundheitsakte enthält keinen losen Leerraum vor </> (Warnung «Text strings must be rendered within a <Text>»)', () => {
    const form = record.match(/function renderForm\([\s\S]*?\n\/\/ ROOT CAUSE/)?.[0] ?? '';
    expect(form.length).toBeGreaterThan(100);
    expect(form).not.toMatch(/[}>] +<\/>/);
  });
});
