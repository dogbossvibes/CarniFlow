// eslint-disable-next-line @typescript-eslint/no-require-imports
const handler = require('../../legal-web/api/notfall.js');

function run(body: unknown, method = 'POST') {
  const res = { statusCode: 0, headers: {} as Record<string, string>, body: '', setHeader(k: string, v: string) { this.headers[k] = v; }, end(b?: string) { this.body = b ?? ''; } };
  return handler({ method, body }, res).then(() => res);
}

describe('emergency card web proxy', () => {
  const fetchMock = jest.fn();
  beforeEach(() => { process.env.ANYVO_SUPABASE_URL = 'https://example.supabase.co/'; process.env.ANYVO_SUPABASE_ANON_KEY = 'anon'; fetchMock.mockReset(); (globalThis as { fetch: unknown }).fetch = fetchMock; });

  it('rejects malformed tokens without calling the database', async () => {
    expect((await run({ token: 'kurz' })).statusCode).toBe(404);
    expect((await run({ token: 'a'.repeat(40) }, 'GET')).statusCode).toBe(405);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards a valid token to the RPC and returns the card', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ name: 'Malu' }) });
    const res = await run({ token: 'A'.repeat(32) });
    expect(fetchMock).toHaveBeenCalledWith('https://example.supabase.co/rest/v1/rpc/get_emergency_card', expect.objectContaining({ method: 'POST', body: JSON.stringify({ p_token: 'A'.repeat(32) }) }));
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ name: 'Malu' });
    expect(res.headers['Cache-Control']).toBe('no-store');
  });

  it('answers 404 for unknown, expired or blocked cards', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => null });
    expect((await run({ token: 'B'.repeat(32) })).statusCode).toBe(404);
  });

  it('answers 503 when the website is not configured', async () => {
    delete process.env.ANYVO_SUPABASE_URL;
    expect((await run({ token: 'C'.repeat(32) })).statusCode).toBe(503);
  });
});
