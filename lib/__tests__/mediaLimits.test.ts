import {
  CHAT_VIDEO_MAX_BYTES, DOG_DOCUMENT_MAX_BYTES, dogDocumentMime, dogDocumentProblem, megabytes,
} from '@/lib/mediaLimits';

describe('Hunde-Dokumente: Typ und Grösse vor dem Hochladen', () => {
  it('nimmt den Typ der Auswahl, vereinheitlicht image/jpg', () => {
    expect(dogDocumentMime('application/pdf', 'impfpass.pdf')).toBe('application/pdf');
    expect(dogDocumentMime('image/jpg', 'foto.jpg')).toBe('image/jpeg');
    expect(dogDocumentMime('IMAGE/PNG', 'x.png')).toBe('image/png');
  });
  it('fehlt der Typ, zählt die Dateiendung', () => {
    expect(dogDocumentMime(null, 'Impfpass.PDF')).toBe('application/pdf');
    expect(dogDocumentMime('application/octet-stream', 'scan.heic')).toBe('image/heic');
    expect(dogDocumentMime(undefined, 'ohne-endung')).toBe('application/octet-stream');
  });
  it('erlaubte Typen bis 10 MB passen', () => {
    for (const mime of ['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp']) {
      expect(dogDocumentProblem({ mime, size: 1024 })).toBeNull();
    }
    expect(dogDocumentProblem({ mime: 'application/pdf', size: DOG_DOCUMENT_MAX_BYTES })).toBeNull();
    expect(dogDocumentProblem({ mime: 'application/pdf', size: undefined })).toBeNull();
  });
  it('zu gross oder falscher Typ wird erkannt', () => {
    expect(dogDocumentProblem({ mime: 'application/pdf', size: DOG_DOCUMENT_MAX_BYTES + 1 })).toBe('too_large');
    expect(dogDocumentProblem({ mime: 'image/gif', size: 10 })).toBe('unsupported_type');
    expect(dogDocumentProblem({ mime: 'image/heif', size: 10 })).toBe('unsupported_type');
    expect(dogDocumentProblem({ mime: 'application/octet-stream', size: 10 })).toBe('unsupported_type');
  });
  it('Megabyte für die Meldung', () => {
    expect(megabytes(DOG_DOCUMENT_MAX_BYTES)).toBe(10);
    expect(megabytes(CHAT_VIDEO_MAX_BYTES)).toBe(50);
  });
});
