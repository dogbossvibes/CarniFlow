import { readFileSync } from 'fs';
import { catalog } from '../_shared/provider';

// Die Datenbank muss jedes Produkt annehmen, das der Server-Katalog als Beleg liefert.
const sql = readFileSync('supabase/migrations/20270101120000_active_yearly_authority.sql', 'utf8');
const news = [...sql.matchAll(/\$b\$([\s\S]*?)\$b\$/g)].map(m => m[1]);

describe('Migration: Active-Jahresabo in den Beleg-Funktionen', () => {
  it('lässt jedes Produkt aus dem Katalog zu', () => {
    for (const product of Object.keys(catalog.products)) expect(news[0]).toContain(`'${product}'`);
  });
  it('verlangt beim Jahresprodukt das Active-Entitlement aus dem Katalog', () => {
    const ent = catalog.products.anyvo_active_yearly.entitlement;
    expect(news[0]).toContain(`when 'anyvo_active_yearly' then '${ent}' else r->>'product' end`);
  });
  it('reiht das Jahresabo gleich wie das Monatsabo ein, nie über Trainer', () => {
    expect(news[1]).toContain("when 'anyvo_active_monthly_10' then 1 when 'anyvo_active_yearly' then 1 else 99");
  });
  it('akzeptiert beide Produkte für den Plan active', () => {
    expect(news[2]).toContain("p_snapshot->>'productId'='anyvo_active_yearly'");
    expect(news[2]).toContain("else 'anyvo_active_monthly_10' end) when");
  });
  it('bricht bei unbekannter Live-Fassung ab und fasst keine Tabellen an', () => {
    expect(sql).toContain("raise exception 'ACTIVE_YEARLY_PATCH_MISMATCH'");
    const body = sql.replace(/--.*$/gm, '');
    expect(body).not.toMatch(/\b(delete\s+from|truncate|alter\s+table|drop\s+table|update\s+public|insert\s+into)\b/i);
  });
});
