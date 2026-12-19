import { syncHandler, webhookHandler } from '../_shared/handlers';

const LOWER = 'abcdef01-2345-4678-9abc-def012345678';
const UPPER = LOWER.toUpperCase();
const post = (body?: unknown, auth = 's') => ({
  method: 'POST', headers: { get: () => auth }, text: async () => (body ? JSON.stringify(body) : ''),
}) as unknown as Request;
const deps = () => ({
  authenticate: jest.fn(async () => UPPER as string | null), reserve: jest.fn(async () => {}),
  reconcile: jest.fn(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, { verified: true }]))),
});

describe('Abo-Abgleich: UUID unabhängig von Gross-/Kleinschreibung', () => {
  it('Sync gibt die ID klein weiter und findet das Ergebnis', async () => {
    const d = deps();
    expect((await syncHandler(d)(post())).status).toBe(200);
    expect(d.reconcile).toHaveBeenCalledWith([LOWER]);
  });
  it('Webhook zählt dieselbe ID in zwei Schreibweisen nur einmal', async () => {
    const d = deps();
    const event = { type: 'TRANSFER', transferred_from: [UPPER], transferred_to: [LOWER, '$RCAnonymousID:x'] };
    expect((await webhookHandler(d, 's')(post({ event }))).status).toBe(200);
    expect(d.reconcile).toHaveBeenCalledWith([LOWER]);
  });
  it('ohne gültige Anmeldung weiterhin 401', async () => {
    const d = deps(); d.authenticate.mockResolvedValue(null);
    expect((await syncHandler(d)(post())).status).toBe(401);
    d.authenticate.mockResolvedValue('kein-uuid');
    expect((await syncHandler(d)(post())).status).toBe(401);
  });
});
