const { json, cleanSymbol, yahooHistory, yahooQuotes, fetchJson } = require('./lib/shared');

const VN_ALIAS = {
  VNINDEX: ['^VNINDEX.VN', '^VNINDEX', 'VNINDEX.VN'],
  VNI: ['^VNINDEX.VN', '^VNINDEX', 'VNINDEX.VN'],
  VN30: ['^VN30.VN', 'FIVNM30.FGI', 'E1VFVN30.VN', 'FUESSV30.VN', 'VN30.VN', '^VN30'],
  HNXINDEX: ['^HNX.VN', 'HNX.VN'],
  UPCOMINDEX: ['UPCOM.VN']
};

function unixNow() { return Math.floor(Date.now() / 1000); }
function fromYears(years) { return unixNow() - Math.max(1, years) * 365 * 24 * 3600; }
function mapDate(t) {
  if (typeof t === 'number') return new Date((t > 1e12 ? t : t * 1000)).toISOString().slice(0, 10);
  return String(t || '').slice(0, 10);
}
function validRows(rows) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : [])
    .filter(d => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Number.isFinite(d.close) && d.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter(d => { if (seen.has(d.date)) return false; seen.add(d.date); return true; });
}
function parseGenericRows(rows) {
  return validRows((Array.isArray(rows) ? rows : []).map(r => {
    const close = Number(r.adjClose ?? r.close ?? r.c ?? r.priceClose ?? r.closePrice ?? r.matchPrice ?? r.value);
    const adjClose = Number(r.adjClose ?? r.adjustedClose ?? close);
    return {
      date: mapDate(r.tradingDate || r.date || r.d || r.t || r.time),
      open: Number(r.open ?? r.o) || null,
      high: Number(r.high ?? r.h) || null,
      low: Number(r.low ?? r.l) || null,
      close: Number.isFinite(adjClose) && adjClose > 0 ? adjClose : close,
      adjClose: Number.isFinite(adjClose) && adjClose > 0 ? adjClose : close,
      volume: Number(r.volume ?? r.v ?? r.totalVolume) || null,
      adjusted: Boolean(r.adjClose || r.adjustedClose)
    };
  }));
}
function parseVnDirect(data) {
  if (!data) return [];
  if (data.s && String(data.s).toLowerCase() !== 'ok') return [];
  const t = data.t || data.time || [];
  const c = data.c || data.close || [];
  const o = data.o || data.open || [];
  const h = data.h || data.high || [];
  const l = data.l || data.low || [];
  const v = data.v || data.volume || [];
  if (!Array.isArray(t) || !Array.isArray(c) || !t.length) return [];
  return validRows(t.map((ts, i) => {
    const close = Number(c[i]);
    return {
      date: mapDate(ts),
      open: Number(o[i]) || close,
      high: Number(h[i]) || close,
      low: Number(l[i]) || close,
      close,
      adjClose: close,
      volume: Number(v[i]) || null,
      adjusted: false
    };
  }));
}
async function vndirectHistory(symbol, years, kind = 'stock') {
  const from = fromYears(years);
  const to = unixNow();
  const urls = [
    `https://dchart-api.vndirect.com.vn/dchart/history?resolution=D&symbol=${encodeURIComponent(symbol)}&from=${from}&to=${to}`,
    `https://finfo-api.vndirect.com.vn/v4/stock_prices?sort=date&q=code:${encodeURIComponent(symbol)}~date:gte:${new Date(from * 1000).toISOString().slice(0, 10)}&size=5000`
  ];
  const errors = [];
  for (const url of urls) {
    try {
      const data = await fetchJson(url, 2);
      let rows = parseVnDirect(data);
      if (!rows.length) rows = parseGenericRows(data?.data);
      if (rows.length > 20) return rows;
      throw new Error(`VNDIRECT returned ${rows.length} rows`);
    } catch (e) { errors.push(e.message); }
  }
  throw new Error(errors.join(' | '));
}
async function tcbsHistory(symbol, years, type = 'stock') {
  const to = unixNow();
  const from = fromYears(years);
  const urls = [
    `https://apipubaws.tcbs.com.vn/stock-insight/v1/stock/bars-long-term?ticker=${encodeURIComponent(symbol)}&type=${type}&resolution=D&from=${from}&to=${to}`,
    `https://apipubaws.tcbs.com.vn/stock-insight/v1/stock/bars-long-term?ticker=${encodeURIComponent(symbol)}&resolution=D&from=${from}&to=${to}`,
    `https://apipubcks.tcbs.com.vn/api/v1/ticker/${encodeURIComponent(symbol)}/history-price`
  ];
  const errors = [];
  for (const url of urls) {
    try {
      const data = await fetchJson(url, 2);
      const candidates = [data?.data, data?.prices, data?.history, data?.data?.bars, data];
      for (const c of candidates) {
        const rows = parseGenericRows(c);
        if (rows.length > 20) return rows;
      }
      throw new Error('TCBS returned too few rows');
    } catch (e) { errors.push(e.message); }
  }
  throw new Error(errors.join(' | '));
}
async function yahooAliasHistory(symbol, years) {
  const aliases = VN_ALIAS[symbol] || (symbol.includes('.') || symbol.startsWith('^') ? [symbol] : [`${symbol}.VN`, symbol]);
  const errors = [];
  for (const a of aliases) {
    try {
      const rows = await yahooHistory(a, years);
      return { rows, source: `Yahoo Finance (${a})`, resolved: a };
    } catch (e) { errors.push(`${a}: ${e.message}`); }
  }
  throw new Error(errors.join(' | '));
}
async function resolveHistory(symbol, years) {
  const s = cleanSymbol(symbol);
  const isIndex = ['VNINDEX', 'VNI', 'VN30', 'HNXINDEX', 'UPCOMINDEX'].includes(s);
  const errors = [];
  if (isIndex) {
    const vdSymbol = s === 'VNI' ? 'VNINDEX' : s;
    try { return { rows: await vndirectHistory(vdSymbol, years, 'index'), source: `VNDIRECT public index endpoint (${vdSymbol})`, resolved: vdSymbol }; } catch (e) { errors.push(`VNDIRECT ${vdSymbol}: ${e.message}`); }
    try { return { rows: await tcbsHistory(vdSymbol, years, 'index'), source: `TCBS public index endpoint (${vdSymbol})`, resolved: vdSymbol }; } catch (e) { errors.push(`TCBS ${vdSymbol}: ${e.message}`); }
    try { return await yahooAliasHistory(s, years); } catch (e) { errors.push(`Yahoo aliases: ${e.message}`); }
    throw new Error(errors.join(' | '));
  }
  try { return { rows: await tcbsHistory(s, years, 'stock'), source: 'TCBS public stock endpoint', resolved: s }; } catch (e) { errors.push(`TCBS ${s}: ${e.message}`); }
  try { return { rows: await vndirectHistory(s, years, 'stock'), source: 'VNDIRECT public stock endpoint', resolved: s }; } catch (e) { errors.push(`VNDIRECT ${s}: ${e.message}`); }
  try { return await yahooAliasHistory(s, years); } catch (e) { errors.push(`Yahoo aliases: ${e.message}`); }
  throw new Error(errors.join(' | '));
}

exports.handler = async (event) => {
  try {
    if (event.httpMethod === 'OPTIONS') return json(200, { ok: true });
    const qs = event.queryStringParameters || {};
    const symbols = [...new Set(String(qs.symbols || '').split(',').map(cleanSymbol).filter(Boolean))];
    const benchmark = cleanSymbol(qs.benchmark || 'VNINDEX');
    const years = Math.max(1, Math.min(15, Number(qs.years) || 10));
    if (!symbols.length) return json(400, { ok: false, error: 'Missing symbols' });

    const all = [...new Set([...symbols, benchmark])];
    const prices = {}, errors = {}, source = {}, resolved = {};
    for (const s of all) {
      try {
        const h = await resolveHistory(s, years);
        prices[s] = h.rows;
        source[s] = h.source;
        resolved[s] = h.resolved || s;
      } catch (e) { errors[s] = e.message; }
    }
    const quoteSymbols = [...new Set([...Object.values(resolved).filter(Boolean), ...symbols.map(s => `${s}.VN`)])];
    const yahooQ = await yahooQuotes(quoteSymbols);
    const quotes = {};
    for (const s of all) {
      const r = resolved[s];
      quotes[s] = yahooQ[r] || yahooQ[`${s}.VN`] || { symbol: s, name: s, currency: 'VND' };
      if (!quotes[s].currency) quotes[s].currency = 'VND';
    }
    const missingAssets = symbols.filter(s => !prices[s]);
    const ok = missingAssets.length === 0 && Boolean(prices[benchmark] && prices[benchmark].length > 20);
    return json(200, {
      ok,
      market: 'VN',
      symbols,
      benchmark,
      prices,
      quotes,
      errors,
      source,
      resolved,
      warnings: ['Vietnam data uses live public adapters. Index benchmarks are retrieved through VNDIRECT/TCBS first, then Yahoo aliases/ETF proxies if available. No synthetic prices are generated.'],
      generatedAt: new Date().toISOString(),
      note: 'No synthetic price data is generated.'
    }, 120);
  } catch (e) {
    return json(500, { ok: false, error: e.message || 'Vietnam data adapter failed' });
  }
};
