// Breite Bildschirme Teil 2: Verdrahtung in Bildschirmen mit grosser
// Abhängigkeitsfläche direkt im Quelltext prüfen (wie DogHubScreen.heat-gating.test.ts).
import { readFileSync } from 'fs';

const read = (p: string) => readFileSync(p, 'utf8');

describe('Breite Bildschirme – Teil 2', () => {
  it('Absuche: Werte-Spalte rechts nur mit liveSidePanel, Karte endet links davon', () => {
    const run = read('app/track/run.tsx');
    expect(run).toContain('const sidePanel = liveSidePanel(windowWidth, windowHeight);');
    expect(run).toContain('const frameBottom = arming || sidePanel ? 0 : sheetHeight + 8;');
    expect(run).toContain("style={frameRight ? { right: frameRight } : undefined}");
    expect(run).toContain('sidePanel && { left: sidePanel.left, right: 8 }');
  });

  it('Hundeprofil: zwei Spalten nur bei breitem Bildschirm, Handy behält Abstand 14', () => {
    const hub = read('features/dogs/DogHubScreen.tsx');
    expect(hub).toContain('<View style={[s.container, wide && s.containerWide]}>');
    expect(hub).toContain('<View style={wide ? s.colLeft : s.col}>');
    expect(hub).toContain('<View style={wide ? s.colRight : s.col}>');
    expect(hub).toMatch(/col:\s+\{ gap: 14 \}/);
  });

  it('Gesundheitsakte: Übersicht und Verlauf nebeneinander, Handy weiter mit drei Reitern', () => {
    const rec = read('app/dog-health-record/[id].tsx');
    expect(rec).toContain("(wide ? ['overview', 'documents'] : ['overview', 'timeline', 'documents'])");
    expect(rec).toContain("{!weightJournalOnly && wide && tab !== 'documents' && <View style={s.wideRow}>");
    expect(rec).toContain("{!weightJournalOnly && !wide && tab === 'overview' && <Overview");
    expect(rec).toContain("{!weightJournalOnly && !wide && tab === 'timeline' && <Timeline");
  });

  it('Training: Starten links, Sparten rechts nur bei breitem Bildschirm', () => {
    const tr = read('app/(tabs)/training.tsx');
    expect(tr).toContain('<View style={wide ? s.spalten : undefined}>');
    expect(tr.match(/<View style=\{wide \? s\.spalte : undefined\}>/g)).toHaveLength(2);
  });
});
