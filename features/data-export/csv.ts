// CSV-Tabellen für Excel/Numbers: Semikolon als Trenner (Standard in der Schweiz/DE),
// UTF-8 mit BOM, damit Umlaute in Excel richtig erscheinen. Listen und Objekte stehen als JSON
// in der Zelle, nichts geht verloren.
import type { Row } from './collect';

const BOM = '﻿';

function cell(value: unknown): string {
  if (value == null) return '';
  const text = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : JSON.stringify(value);
  // Formel-Einschleusung in Tabellenprogrammen verhindern (=, +, -, @ am Anfang).
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d/.test(text) ? `'${text}` : text;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Spalten in der Reihenfolge des ersten Auftretens; `lead` kommt zuerst (z. B. Hundename). */
export function rowsToCsv(rows: readonly Row[], lead: readonly string[] = []): string {
  const columns: string[] = [...lead];
  const seen = new Set(columns);
  for (const row of rows) for (const key of Object.keys(row)) if (!seen.has(key)) { seen.add(key); columns.push(key); }
  const lines = [columns.map(cell).join(';')];
  for (const row of rows) lines.push(columns.map(c => cell(row[c])).join(';'));
  return BOM + lines.join('\r\n') + '\r\n';
}
