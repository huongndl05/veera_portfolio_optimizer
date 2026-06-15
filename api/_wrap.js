function send(res, result) {
  const headers = result.headers || {};
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.status(result.statusCode || 200).send(result.body || '');
}
function adapt(handler) {
  return async function(req, res) {
    try {
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Origin','*');
        res.setHeader('Access-Control-Allow-Headers','Content-Type');
        res.setHeader('Access-Control-Allow-Methods','GET,OPTIONS');
        return res.status(200).json({ ok: true });
      }
      const result = await handler({ httpMethod: req.method || 'GET', queryStringParameters: req.query || {} });
      return send(res, result);
    } catch (e) {
      res.setHeader('Access-Control-Allow-Origin','*');
      return res.status(500).json({ ok: false, error: e.message || 'API route failed' });
    }
  }
}
module.exports = { adapt };
