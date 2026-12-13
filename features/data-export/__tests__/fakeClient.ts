// Nachbau des Supabase-Abfrage-Builders für Tests, OHNE Datenbankregeln: Er liefert jede Zeile,
// die zum Filter passt. So zeigen die Tests, dass der Export schon durch seine eigenen Filter
// keine Daten anderer Personen enthält, auch wenn eine Regel (RLS) mehr zeigen würde.
type Row = Record<string, unknown>;

export interface FakeLog { table: string; filters: string[] }

export function fakeClient(tables: Record<string, Row[]>, opts: { failTables?: string[] } = {}) {
  const log: FakeLog[] = [];
  const client = {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = [];
      const desc: string[] = [];
      let orders: string[] = [];
      let inner: { relation: string; column: string } | null = null;
      const b: any = {
        select(cols: string) {
          const m = cols.match(/(\w+)!inner\((\w+)\)/);
          if (m) inner = { relation: m[1], column: m[2] };
          return b;
        },
        eq(col: string, value: unknown) {
          desc.push(`eq:${col}`);
          if (col.includes('.')) {
            const [rel, c] = col.split('.');
            filters.push(r => (tables[rel] ?? []).some(u => u.id === r.unit_id && u[c] === value));
          } else filters.push(r => r[col] === value);
          return b;
        },
        in(col: string, values: unknown[]) { desc.push(`in:${col}`); filters.push(r => values.includes(r[col])); return b; },
        order(col: string) { orders.push(col); return b; },
        range(from: number, to: number) {
          log.push({ table, filters: desc });
          if (!(table in tables)) return Promise.resolve({ data: null, error: { code: 'PGRST205' } });
          if (opts.failTables?.includes(table)) return Promise.resolve({ data: null, error: { code: '500' } });
          const rows = tables[table];
          if (orders.some(o => rows.length && !(o in rows[0]))) return Promise.resolve({ data: null, error: { code: '42703' } });
          const out = rows.filter(r => filters.every(f => f(r)))
            .sort((a, c) => { for (const o of orders) { const x = String(a[o] ?? ''), y = String(c[o] ?? ''); if (x !== y) return x < y ? -1 : 1; } return 0; })
            .slice(from, to + 1)
            .map(r => inner ? { ...r, [inner.relation]: { [inner.column]: 'x' } } : { ...r });
          orders = [];
          return Promise.resolve({ data: out, error: null });
        },
      };
      return b;
    },
  };
  return { client, log };
}
