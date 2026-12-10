// Sicherheits-Header der Website anyvo.app (legal-web/vercel.json).
// Die Seiten laden nur eigene Dateien; die Notfallkarte ruft nur /api/notfall auf.
// Kommt eine fremde Quelle dazu, muss die CSP hier bewusst erweitert werden.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const config = require('../vercel.json') as {
  headers: { source: string; headers: { key: string; value: string }[] }[];
};

const all = config.headers.find(h => h.source === '/(.*)');
const header = (key: string) => all?.headers.find(h => h.key === key)?.value ?? '';

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') return [];
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

describe('Website-Sicherheits-Header', () => {
  it('setzt die Grund-Header für alle Pfade', () => {
    expect(header('X-Content-Type-Options')).toBe('nosniff');
    expect(header('X-Frame-Options')).toBe('DENY');
    expect(header('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(header('Permissions-Policy')).toContain('camera=()');
  });

  it('CSP erlaubt nur eigene Quellen und verbietet Einbetten', () => {
    const csp = header('Content-Security-Policy');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/\*/);
  });

  it('keine Seite lädt Skripte, Styles, Bilder oder Schriften von fremden Servern', () => {
    const files = htmlFiles(root);
    expect(files.length).toBeGreaterThan(3);
    for (const file of files) {
      const html = readFileSync(file, 'utf8');
      const external = html.match(/<(script|img|link|iframe|source)\b[^>]*\b(src|href)="https?:\/\/[^"]+"/gi) ?? [];
      const loads = external.filter(tag => !/rel="(canonical|alternate)"/i.test(tag));
      expect({ file, loads }).toEqual({ file, loads: [] });
    }
    expect(readFileSync(join(root, 'assets/site.css'), 'utf8')).not.toMatch(/url\(["']?https?:/i);
  });
});
