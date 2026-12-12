// ZIP-Datei Stück für Stück schreiben (fflate). Fotos/Videos werden unverändert gespeichert
// («stored»), Text wird komprimiert. Die fertigen Stücke gehen sofort an den Speicherort
// (Datei auf dem Telefon bzw. Download im Browser); so liegt nie der ganze Export im Speicher.
import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from 'fflate';

export interface ZipSink { write(chunk: Uint8Array): Promise<void> | void }

/** fflate schreibt kein ZIP64: unter 4 GB und 65 535 Einträgen bleiben (mit Reserve). */
export const ZIP_MAX_BYTES = 3_900_000_000;
export const ZIP_MAX_ENTRIES = 65_000;

export class ZipWriter {
  private queue: Uint8Array[] = [];
  private error: Error | null = null;
  private zip: Zip;
  bytes = 0;
  entries = 0;

  constructor(private sink: ZipSink, private mtime: Date) {
    this.zip = new Zip((err, chunk) => {
      if (err) { this.error = err; return; }
      this.queue.push(chunk);
      this.bytes += chunk.length;
    });
  }

  private async flush(): Promise<void> {
    if (this.error) throw this.error;
    while (this.queue.length) await this.sink.write(this.queue.shift()!);
    if (this.error) throw this.error;
  }

  /** Passt eine weitere Datei dieser Grösse noch in die ZIP-Datei? */
  fits(size: number): boolean {
    return this.entries + 2 < ZIP_MAX_ENTRIES && this.bytes + size + 1_000_000 < ZIP_MAX_BYTES;
  }

  async addText(name: string, text: string): Promise<void> {
    const entry = new ZipDeflate(name, { level: 6 });
    entry.mtime = this.mtime;
    this.zip.add(entry);
    entry.push(strToU8(text), true);
    this.entries++;
    await this.flush();
  }

  /** Datei aus Stücken (z. B. 1 MB je Stück vom Telefon gelesen), ohne Neukomprimierung. */
  async addChunks(name: string, chunks: AsyncIterable<Uint8Array>): Promise<number> {
    const entry = new ZipPassThrough(name);
    entry.mtime = this.mtime;
    this.zip.add(entry);
    this.entries++;
    let size = 0;
    try {
      for await (const chunk of chunks) {
        size += chunk.length;
        entry.push(chunk, false);
        await this.flush();
      }
    } finally {
      // Auch nach einem Lesefehler den Eintrag abschliessen, sonst bleibt die ZIP-Datei kaputt.
      entry.push(new Uint8Array(0), true);
      await this.flush();
    }
    return size;
  }

  async finish(): Promise<void> {
    this.zip.end();
    await this.flush();
  }
}
