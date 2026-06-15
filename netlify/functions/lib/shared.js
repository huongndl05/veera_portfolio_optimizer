const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125 Safari/537.36';
const mem = new Map();
function json(statusCode, body, maxAge=60) { return { statusCode, headers: { 'Content-Type':'application/json; charset=utf-8', 'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'Content-Type', 'Access-Control-Allow-Methods':'GET,OPTIONS', 'Cache-Control':`public, max-age=${maxAge}` }, body: JSON.stringify(body) }; }
function cleanSymbol(s){ return String(s||'').trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g,''); }
async function fetchText(url, attempts=3){ const key=url; const cached=mem.get(key); if(cached && Date.now()-cached.t < cached.ttl) return cached.v; let last; for(let i=0;i<attempts;i++){ const ctrl=new AbortController(); const timer=setTimeout(()=>ctrl.abort(),6500); try{ const res=await fetch(url,{signal:ctrl.signal,headers:{'User-Agent':UA,'Accept':'application/json,text/plain,*/*'}}); const text=await res.text(); if(!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0,160)}`); mem.set(key,{t:Date.now(),ttl:120_000,v:text}); return text; }catch(e){ last=e; await new Promise(r=>setTimeout(r,350*(i+1))); } finally { clearTimeout(timer); } } throw last; }
async function fetchJson(url, attempts=3){ return JSON.parse(await fetchText(url,attempts)); }
function parseYahooChart(symbol, data){ const result=data?.chart?.result?.[0], error=data?.chart?.error; if(!result || error) throw new Error(error?.description || `No chart data for ${symbol}`); const ts=result.timestamp||[], quote=result.indicators?.quote?.[0]||{}, adj=result.indicators?.adjclose?.[0]?.adjclose||[]; const rows=[]; for(let i=0;i<ts.length;i++){ const close=Number(quote.close?.[i]), adjClose=Number(adj[i]); const value=Number.isFinite(adjClose)?adjClose:close; if(Number.isFinite(value)&&value>0){ rows.push({ date:new Date(ts[i]*1000).toISOString().slice(0,10), open:Number.isFinite(quote.open?.[i])?quote.open[i]:null, high:Number.isFinite(quote.high?.[i])?quote.high[i]:null, low:Number.isFinite(quote.low?.[i])?quote.low[i]:null, close:value, adjClose:value, volume:Number.isFinite(quote.volume?.[i])?quote.volume[i]:null, adjusted:Number.isFinite(adjClose) }); } } if(rows.length<20) throw new Error(`Too few price points for ${symbol}`); return rows; }
async function yahooHistory(symbol, years=10){ const y=Math.max(1,Math.min(30,Number(years)||10)); const now=Math.floor(Date.now()/1000), p1=now-y*365*24*3600; const endpoints=[
  `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${y}y&interval=1d&events=history%7Cdiv%7Csplit&includeAdjustedClose=true`,
  `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${y}y&interval=1d&events=history%7Cdiv%7Csplit&includeAdjustedClose=true`,
  `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${now}&interval=1d&events=history%7Cdiv%7Csplit&includeAdjustedClose=true`,
  `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${now}&interval=1d&events=history%7Cdiv%7Csplit&includeAdjustedClose=true`
]; const errs=[]; for(const url of endpoints){ try{ return parseYahooChart(symbol, await fetchJson(url,2)); }catch(e){ errs.push(e.message); } } throw new Error(errs.join(' | ')); }
async function yahooQuotes(symbols){ if(!symbols.length)return{}; try{ const data=await fetchJson(`https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent(symbols.join(','))}`,2); const rows=data?.quoteResponse?.result||[]; const out={}; for(const q of rows) out[q.symbol]={symbol:q.symbol, name:q.shortName||q.longName||q.symbol, price:q.regularMarketPrice, currency:q.currency, marketCap:q.marketCap, beta:q.beta, trailingPE:q.trailingPE, volume:q.regularMarketVolume}; return out; }catch(e){ return {}; } }

function parseCsvLine(line){
  const out=[]; let cur='', q=false;
  for(let i=0;i<line.length;i++){
    const ch=line[i];
    if(ch==='"') q=!q; else if(ch===','&&!q){out.push(cur);cur='';} else cur+=ch;
  }
  out.push(cur); return out;
}
function parseStooqCsv(symbol, text){
  const lines=String(text||'').trim().split(/\r?\n/).filter(Boolean);
  if(lines.length<3 || /^No data/i.test(lines[0])) throw new Error(`No Stooq data for ${symbol}`);
  const headers=parseCsvLine(lines[0]).map(x=>x.toLowerCase());
  const dateIdx=headers.indexOf('date'), openIdx=headers.indexOf('open'), highIdx=headers.indexOf('high'), lowIdx=headers.indexOf('low'), closeIdx=headers.indexOf('close'), volIdx=headers.indexOf('volume');
  const rows=[];
  for(const line of lines.slice(1)){
    const c=parseCsvLine(line); const close=Number(c[closeIdx]);
    if(c[dateIdx] && Number.isFinite(close)&&close>0){
      rows.push({date:c[dateIdx],open:Number(c[openIdx])||null,high:Number(c[highIdx])||null,low:Number(c[lowIdx])||null,close,adjClose:close,volume:Number(c[volIdx])||null,adjusted:false});
    }
  }
  if(rows.length<20) throw new Error(`Too few Stooq price points for ${symbol}`);
  return rows;
}
function stooqSymbol(symbol){
  const s=cleanSymbol(symbol).replace('^','').replace('-','.');
  const known={GSPC:'^spx', DJI:'dji.us', IXIC:'ndq.us'};
  if(known[s]) return known[s];
  return `${s.toLowerCase()}.us`;
}
async function stooqHistory(symbol, years=30){
  const url=`https://stooq.com/q/d/l/?s=${encodeURIComponent(stooqSymbol(symbol))}&i=d`;
  let rows=parseStooqCsv(symbol, await fetchText(url,2));
  const y=Math.max(1,Math.min(40,Number(years)||30));
  const last=new Date(rows[rows.length-1].date); const cutoff=new Date(last); cutoff.setFullYear(cutoff.getFullYear()-y);
  rows=rows.filter(r=>new Date(r.date)>=cutoff);
  if(rows.length<20) throw new Error(`Too few Stooq rows for ${symbol} in ${years} years`);
  return rows;
}

module.exports={json,cleanSymbol,fetchJson,fetchText,yahooHistory,yahooQuotes,stooqHistory};
