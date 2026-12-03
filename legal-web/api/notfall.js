// Notfallkarte: leitet den Schlüssel an die Supabase-Funktion get_emergency_card weiter.
// Benötigt im Vercel-Projekt der Website die Umgebungsvariablen
// ANYVO_SUPABASE_URL und ANYVO_SUPABASE_ANON_KEY (öffentlicher anon-Schlüssel).
// Speichert nichts, protokolliert keinen Schlüssel.
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
  const url = process.env.ANYVO_SUPABASE_URL;
  const key = process.env.ANYVO_SUPABASE_ANON_KEY;
  if (!url || !key) { res.statusCode = 503; return res.end(); }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const token = body && typeof body.token === 'string' ? body.token : '';
  if (!/^[A-Za-z0-9_-]{24,128}$/.test(token)) { res.statusCode = 404; return res.end(); }
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/get_emergency_card`, {
      method: 'POST',
      headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ p_token: token }),
    });
    if (!response.ok) { res.statusCode = 502; return res.end(); }
    const card = await response.json();
    if (!card || typeof card !== 'object' || typeof card.name !== 'string') { res.statusCode = 404; return res.end(); }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify(card));
  } catch {
    res.statusCode = 502; return res.end();
  }
};
