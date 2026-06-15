const { json, yahooHistory, fetchJson } = require('./lib/shared');

exports.handler = async (event) => {
  try {
    if (event.httpMethod === 'OPTIONS') return json(200, { ok: true });
    const years = Math.max(1, Math.min(15, Number(event.queryStringParameters?.years) || 10));
    let latest = null;
    let latestSource = 'Unavailable';
    try {
      const fx = await fetchJson('https://open.er-api.com/v6/latest/USD', 2);
      if (fx?.rates?.VND) {
        latest = Number(fx.rates.VND);
        latestSource = 'open.er-api.com latest USD/VND';
      }
    } catch (_) {}

    let history = [];
    let histSource = 'Unavailable';
    try {
      history = await yahooHistory('USDVND=X', years);
      histSource = 'Yahoo Finance USDVND=X historical';
      if (!latest && history.at(-1)?.close) latest = history.at(-1).close;
    } catch (e) {
      // If historical FX is unavailable, expose latest only. Frontend will request manual FX if it needs history.
    }

    return json(200, { ok: Boolean(latest), pair: 'USDVND', rate: latest, history, source: latestSource, historicalSource: histSource, note: 'Latest FX uses open.er-api when available; historical FX uses Yahoo Finance USDVND=X.' }, 300);
  } catch (err) {
    return json(200, { ok: false, error: err.message, rate: null, history: [], source: 'Unavailable' });
  }
};
