import type { GeoPoint, GroundField, GroundTerrain } from '@/features/tracking-exchange/groups/groundService';

// Gleichzeitig planen: eigene, noch nicht gespeicherte Änderungen auf den neuen Stand vom Server
// legen (Drei-Wege-Abgleich pro Feld). Was nur ich geändert habe, bleibt; was nur andere geändert
// haben, kommt dazu. Haben beide dasselbe geändert, bleibt meine Version und es gibt einen Hinweis.

export interface GroundState { outline: GeoPoint[]; fields: GroundField[]; permissionOk: boolean; terrain: GroundTerrain }
export type MergeConflict = { kind: 'field'; fieldId: string; label: string } | { kind: 'outline' | 'terrain' | 'permission' };

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Feldinhalte ohne undefined-Schlüssel vergleichen. */
const norm = (f: GroundField | undefined) => (f ? JSON.stringify(Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== null).sort(([a], [b]) => a.localeCompare(b)))) : null);

function pick<T>(base: T, mine: T, theirs: T, onConflict: () => void): T {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || same(theirs, mine)) return mine;
  onConflict();
  return mine;
}

export function mergeGround(base: GroundState, mine: GroundState, theirs: GroundState): { merged: GroundState; conflicts: MergeConflict[] } {
  const conflicts: MergeConflict[] = [];
  const outline = pick(base.outline, mine.outline, theirs.outline, () => conflicts.push({ kind: 'outline' }));
  const permissionOk = pick(base.permissionOk, mine.permissionOk, theirs.permissionOk, () => conflicts.push({ kind: 'permission' }));
  const terrain = pick(base.terrain, mine.terrain, theirs.terrain, () => conflicts.push({ kind: 'terrain' }));

  const byId = (fs: GroundField[]) => new Map(fs.map(f => [f.fieldId, f]));
  const b = byId(base.fields), m = byId(mine.fields), t = byId(theirs.fields);
  const ids = (fs: GroundField[]) => fs.map(f => f.fieldId).join(',');
  const myStructure = ids(mine.fields) !== ids(base.fields);
  const theirStructure = ids(theirs.fields) !== ids(base.fields);

  let fields: GroundField[];
  if (myStructure && theirStructure && ids(mine.fields) !== ids(theirs.fields)) {
    // Beide haben Felder neu eingeteilt: meine Einteilung bleibt.
    if (!conflicts.some(c => c.kind === 'outline')) conflicts.push({ kind: 'outline' });
    fields = mine.fields;
  } else {
    // Reihenfolge: wer die Einteilung geändert hat, gibt sie vor.
    const order = myStructure ? mine.fields : theirs.fields;
    fields = [];
    for (const o of order) {
      const id = o.fieldId, bf = b.get(id), mf = m.get(id), tf = t.get(id);
      if (!mf || !tf) {
        // Feld nur auf einer Seite: neu dazugekommen bzw. von der anderen Seite entfernt.
        const kept = mf ?? tf!;
        const removedByOther = bf && (!mf ? norm(tf) === norm(bf) : norm(mf) === norm(bf));
        if (bf && removedByOther) continue;               // unverändert, auf der anderen Seite entfernt
        if (bf && !removedByOther) conflicts.push({ kind: 'field', fieldId: id, label: kept.label });
        fields.push(kept);
        continue;
      }
      if (norm(mf) === norm(bf)) { fields.push(tf); continue; }
      if (norm(tf) === norm(bf) || norm(tf) === norm(mf)) { fields.push(mf); continue; }
      conflicts.push({ kind: 'field', fieldId: id, label: mf.label });
      fields.push(mf);
    }
  }
  // Feld von mir entfernt, aber von anderen geändert: bleibt entfernt, mit Hinweis.
  for (const [id, bf] of b) {
    const tf = t.get(id);
    if (!m.has(id) && tf && norm(tf) !== norm(bf) && !fields.some(f => f.fieldId === id)) conflicts.push({ kind: 'field', fieldId: id, label: tf.label });
    // Von anderen neu eingeteilt, aber von mir geändert: die neue Einteilung gilt, mit Hinweis.
    const mf = m.get(id);
    if (!t.has(id) && mf && norm(mf) !== norm(bf) && !fields.some(f => f.fieldId === id)) conflicts.push({ kind: 'field', fieldId: id, label: mf.label });
  }
  // Ein Start gehört zu höchstens einem Feld: bei Doppelungen gewinnt mein Feld.
  const mineIds = new Set(mine.fields.map(f => f.fieldId));
  const used = new Map<string, string>();
  for (const f of [...fields].sort((x, y) => Number(mineIds.has(y.fieldId)) - Number(mineIds.has(x.fieldId)))) {
    if (f.entryId && !used.has(f.entryId)) used.set(f.entryId, f.fieldId);
  }
  fields = fields.map(f => (f.entryId && used.get(f.entryId) !== f.fieldId ? { ...f, entryId: null } : f));
  return { merged: { outline, permissionOk, terrain, fields }, conflicts };
}
