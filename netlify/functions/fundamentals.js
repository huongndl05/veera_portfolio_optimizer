const { json, cleanSymbol, fetchJson } = require('./lib/shared');

function notAvailable(source, note = 'Provider did not return standardized statement fields') {
  return {
    altmanZ: { value: 'N/A', reliability: 'Data Not Available', source, note },
    beneishM: { value: 'N/A', reliability: 'Data Not Available', source, note },
    fcf: { value: 'N/A', reliability: 'Data Not Available', source, note },
    leverage: { value: 'N/A', reliability: 'Data Not Available', source, note },
    marketCap: { value: 'N/A', reliability: 'Data Not Available', source, note },
    quality: 'Data Not Available'
  };
}
function raw(x) { return Number(x?.raw ?? x); }
async function usFundamentals(symbol) {
  const url = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=financialData,defaultKeyStatistics,price`;
  const payload = await fetchJson(url, 2);
  const result = payload?.quoteSummary?.result?.[0];
  if (!result) return notAvailable('Yahoo_Finance_Open', 'quoteSummary returned no result');
  const fin = result.financialData || {}, stats = result.defaultKeyStatistics || {}, price = result.price || {};
  const freeCashflow = raw(fin.freeCashflow);
  const marketCap = raw(stats.marketCap ?? price.marketCap);
  const totalDebt = raw(fin.totalDebt);
  const fcfYield = Number.isFinite(freeCashflow) && Number.isFinite(marketCap) && marketCap > 0 ? freeCashflow / marketCap : NaN;
  const leverage = Number.isFinite(totalDebt) && Number.isFinite(marketCap) && marketCap > 0 ? totalDebt / marketCap : NaN;
  return {
    altmanZ: { value: 'N/A', reliability: 'Data Not Available', source: 'Yahoo_Finance_Open', note: 'True Altman Z needs full standardized statements that the open endpoint does not reliably expose.' },
    beneishM: { value: 'N/A', reliability: 'Data Not Available', source: 'Yahoo_Finance_Open', note: 'True Beneish M needs multi-year accounting detail that is not consistently available in this open source.' },
    fcf: { value: Number.isFinite(fcfYield) ? fcfYield : 'N/A', reliability: Number.isFinite(fcfYield) ? 'Yahoo Fundamental Field' : 'Data Not Available', source: 'Yahoo_Finance_Open' },
    leverage: { value: Number.isFinite(leverage) ? leverage : 'N/A', reliability: Number.isFinite(leverage) ? 'Yahoo Fundamental Field' : 'Data Not Available', source: 'Yahoo_Finance_Open' },
    marketCap: { value: Number.isFinite(marketCap) ? marketCap : 'N/A', reliability: Number.isFinite(marketCap) ? 'Yahoo Fundamental Field' : 'Data Not Available', source: 'Yahoo_Finance_Open' },
    quality: Number.isFinite(fcfYield) || Number.isFinite(leverage) ? 'Partial Data' : 'Data Not Available'
  };
}
async function vnFundamentals(symbol) {
  const url = `https://apipubcks.tcbs.com.vn/api/v1/ticker/${encodeURIComponent(symbol)}/financial-indicators`;
  const payload = await fetchJson(url, 2);
  const rows = payload?.data || payload?.financialIndicators || payload;
  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row || typeof row !== 'object') return notAvailable('TCBS_Public_API', 'financial indicators not available');
  const debtOnAsset = Number(row.debtOnAsset ?? row.debtToAsset ?? row.debtAsset);
  const marketCap = Number(row.marketCap ?? row.marketCapitalization ?? row.market_cap ?? row.capitalization);
  const lev = Math.abs(debtOnAsset) > 1 ? debtOnAsset / 100 : debtOnAsset;
  return {
    altmanZ: { value: 'N/A', reliability: 'Data Not Available', source: 'TCBS_Public_API', note: 'A true Altman Z score needs full statement detail, so Veera does not fabricate this value.' },
    beneishM: { value: 'N/A', reliability: 'Data Not Available', source: 'TCBS_Public_API', note: 'A true Beneish M score needs multi-year standardized statements, so Veera leaves this as unavailable.' },
    fcf: { value: 'N/A', reliability: 'Data Not Available', source: 'TCBS_Public_API', note: 'Free-cash-flow yield is not published consistently by this open endpoint, so Veera marks it as unavailable instead of estimating a proxy.' },
    leverage: { value: Number.isFinite(lev) ? lev : 'N/A', reliability: Number.isFinite(lev) ? 'TCBS Indicator' : 'Data Not Available', source: 'TCBS_Public_API' },
    marketCap: { value: Number.isFinite(marketCap) && marketCap > 0 ? marketCap : 'N/A', reliability: Number.isFinite(marketCap) && marketCap > 0 ? 'TCBS Indicator' : 'Data Not Available', source: 'TCBS_Public_API' },
    quality: Number.isFinite(lev) ? 'Partial Data' : 'Data Not Available'
  };
}
exports.handler = async (event) => {
  try {
    if (event.httpMethod === 'OPTIONS') return json(200, { ok: true });
    const qs = event.queryStringParameters || {};
    const symbols = String(qs.symbols || '').split(',').map(cleanSymbol).filter(Boolean);
    const market = cleanSymbol(qs.market || 'US');
    const data = {};
    for (const s of symbols) {
      try {
        data[s] = market === 'VN' ? await vnFundamentals(s) : await usFundamentals(s);
      } catch (e) {
        data[s] = notAvailable(market === 'VN' ? 'TCBS_Public_API' : 'Yahoo_Finance_Open', e.message);
      }
    }
    return json(200, { ok: true, data, note: 'Only open-data fields are returned. When a provider does not publish a metric, Veera shows Data not available instead of fabricating a proxy.' }, 300);
  } catch (err) {
    return json(500, { ok: false, error: err.message || 'Unknown fundamentals error' });
  }
};
