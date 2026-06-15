const { json, cleanSymbol, yahooHistory, yahooQuotes, fetchJson, stooqHistory } = require('./lib/shared');

async function yahooSearch(q) {
  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=20&newsCount=0&enableFuzzyQuery=false`;
  const data = await fetchJson(url, 2);
  const quotes = Array.isArray(data.quotes) ? data.quotes : [];
  const needle = cleanSymbol(q);
  return quotes
    .filter(x => x.symbol && cleanSymbol(x.symbol).startsWith(needle))
    .filter(x => ['EQUITY', 'ETF', 'INDEX'].includes(String(x.quoteType || '').toUpperCase()))
    .map(x => ({ symbol: cleanSymbol(x.symbol), name: x.shortname || x.longname || x.name || '', exchange: x.exchange || '', type: x.quoteType || '' }))
    .slice(0, 12);
}

exports.handler = async (event) => {
  try {
    if (event.httpMethod === 'OPTIONS') return json(200, { ok: true });
    const qs = event.queryStringParameters || {};

    if (qs.action === 'search') {
      const q = cleanSymbol(qs.q || '');
      if (!q) return json(200, { ok: true, results: [] });
      return json(200, { ok: true, results: await yahooSearch(q), source: 'Yahoo Finance Search' }, 300);
    }

    const symbols = [...new Set(String(qs.symbols || '').split(',').map(cleanSymbol).filter(Boolean))];
    const benchmark = cleanSymbol(qs.benchmark || 'SPY');
    const years = Math.max(1, Math.min(30, Number(qs.years) || 10));
    if (!symbols.length) return json(400, { ok: false, error: 'Missing symbols' });

    const all = [...new Set([...symbols, benchmark])];
    const prices = {}, errors = {}, source = {};
    await Promise.all(all.map(async (sym) => {
      const errs = [];
      try {
        prices[sym] = await yahooHistory(sym, years);
        source[sym] = 'Yahoo Finance Chart API';
      } catch (e) {
        errs.push(`Yahoo: ${e.message}`);
        try {
          prices[sym] = await stooqHistory(sym, years);
          source[sym] = 'Stooq historical EOD fallback';
        } catch (e2) {
          errs.push(`Stooq: ${e2.message}`);
          errors[sym] = errs.join(' | ');
        }
      }
    }));
    const quotes = await yahooQuotes(all);
    return json(200, {
      ok: Object.keys(prices).length >= Math.min(2, all.length),
      market: 'US', symbols, benchmark, prices, quotes, errors, source,
      warnings: [], generatedAt: new Date().toISOString(),
      note: 'No synthetic price data is generated. US prices try Yahoo first and Stooq EOD as a real-data fallback.'
    }, 60);
  } catch (e) {
    return json(500, { ok: false, error: e.message || 'US data adapter failed' });
  }
};
