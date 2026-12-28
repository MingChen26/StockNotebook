import type { AssetType } from '@/types/stock';

export interface StockInfoResult {
  symbol: string;
  name: string;
  assetType: AssetType;
  market: 'TWSE' | 'TPEX' | 'UNKNOWN';
  price: number | null;
  source: string;
}

export interface DividendEvent {
  id: string;
  year: string;
  exDividendDate: string;
  paymentDate: string;
  cashDividendPerShare: number;
  stockDividendPerShare: number;
  ratio54C?: number | null;
  source: string;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const INFO_CACHE_TTL_MS = 2 * 60 * 1000;
const DIR_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const DIV_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

const stockInfoCache = new Map<string, CacheEntry<StockInfoResult | null>>();
const dividendCache = new Map<string, CacheEntry<DividendEvent[]>>();
let directoryCache: CacheEntry<Map<string, StockInfoResult>> | null = null;

function setBoundedCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  entry: CacheEntry<T>,
): void {
  if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(key)) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, entry);
}

/**
 * Validate Taiwan stock/ETF symbol format (4-8 alphanumeric characters).
 */
export function isValidStockSymbol(symbol: string): boolean {
  return /^[A-Z0-9]{4,8}$/.test(symbol.trim().toUpperCase());
}

/**
 * Infer Taiwan market asset type from stock symbol and name.
 */
export function inferAssetType(symbol: string, name = ''): AssetType {
  const cleanSymbol = symbol.trim().toUpperCase();
  const cleanName = name.trim();
  if (/^00\d+B$/i.test(cleanSymbol) || cleanName.includes('債')) {
    return 'BOND_ETF';
  }
  if (/^00\d+/.test(cleanSymbol) || cleanName.toUpperCase().includes('ETF')) {
    return 'ETF';
  }
  return 'STOCK';
}

function parsePositiveNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const num = Number(String(raw).replace(/,/g, '').trim());
  return Number.isFinite(num) && num > 0 ? num : null;
}

function rocToIsoDate(rocStr: string): string {
  const digits = rocStr.replace(/[^\d]/g, '');
  if (digits.length !== 7) return '';
  const year = Number(digits.slice(0, 3)) + 1911;
  const month = digits.slice(3, 5);
  const day = digits.slice(5, 7);
  if (!Number.isFinite(year) || year < 1990) return '';
  return `${year}-${month}-${day}`;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number): Promise<T | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'StockNoteBook/1.0',
      },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function lookupFromTwseMis(symbol: string): Promise<StockInfoResult | null> {
  interface MisItem {
    c?: string;
    n?: string;
    z?: string;
    y?: string;
    ex?: string;
  }
  interface MisResponse {
    msgArray?: MisItem[];
  }

  const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_${encodeURIComponent(
    symbol,
  )}.tw|otc_${encodeURIComponent(symbol)}.tw&json=1`;
  const data = await fetchJsonWithTimeout<MisResponse>(url, 5000);
  const matched = data?.msgArray?.find(
    (item) => item.c?.trim().toUpperCase() === symbol && item.n?.trim(),
  );
  if (!matched || !matched.n) return null;

  const name = matched.n.trim();
  const price = parsePositiveNumber(matched.z) ?? parsePositiveNumber(matched.y);
  const market =
    matched.ex === 'tse' ? 'TWSE' : matched.ex === 'otc' ? 'TPEX' : 'UNKNOWN';

  return {
    symbol,
    name,
    assetType: inferAssetType(symbol, name),
    market,
    price,
    source: 'TWSE_MIS',
  };
}

async function getDirectoryMap(): Promise<Map<string, StockInfoResult>> {
  if (directoryCache && directoryCache.expiresAt > Date.now()) {
    return directoryCache.value;
  }

  const map = new Map<string, StockInfoResult>();

  const [twseRows, tpexRows] = await Promise.all([
    fetchJsonWithTimeout<Array<{ Code?: string; Name?: string; ClosingPrice?: string }>>(
      'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL',
      6000,
    ),
    fetchJsonWithTimeout<
      Array<{ SecuritiesCompanyCode?: string; CompanyName?: string; Close?: string }>
    >('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes', 6000),
  ]);

  if (Array.isArray(twseRows)) {
    for (const row of twseRows) {
      const sym = row.Code?.trim().toUpperCase();
      const name = row.Name?.trim();
      if (sym && name) {
        map.set(sym, {
          symbol: sym,
          name,
          assetType: inferAssetType(sym, name),
          market: 'TWSE',
          price: parsePositiveNumber(row.ClosingPrice),
          source: 'TWSE_OPENAPI',
        });
      }
    }
  }

  if (Array.isArray(tpexRows)) {
    for (const row of tpexRows) {
      const sym = row.SecuritiesCompanyCode?.trim().toUpperCase();
      const name = row.CompanyName?.trim();
      if (sym && name && !map.has(sym)) {
        map.set(sym, {
          symbol: sym,
          name,
          assetType: inferAssetType(sym, name),
          market: 'TPEX',
          price: parsePositiveNumber(row.Close),
          source: 'TPEX_OPENAPI',
        });
      }
    }
  }

  if (map.size > 0) {
    directoryCache = {
      value: map,
      expiresAt: Date.now() + DIR_CACHE_TTL_MS,
    };
  }

  return map;
}

async function lookupFromFinMind(symbol: string): Promise<StockInfoResult | null> {
  interface FinMindInfoResponse {
    data?: Array<{
      stock_id?: string;
      stock_name?: string;
      type?: string;
    }>;
  }

  const url = `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInfo&data_id=${encodeURIComponent(
    symbol,
  )}`;
  const res = await fetchJsonWithTimeout<FinMindInfoResponse>(url, 6000);
  const item = res?.data?.find(
    (d) => d.stock_id?.trim().toUpperCase() === symbol && d.stock_name?.trim(),
  );
  if (!item || !item.stock_name) return null;

  const name = item.stock_name.trim();
  const market =
    item.type === 'twse' ? 'TWSE' : item.type === 'tpex' ? 'TPEX' : 'UNKNOWN';

  return {
    symbol,
    name,
    assetType: inferAssetType(symbol, name),
    market,
    price: null,
    source: 'FINMIND',
  };
}

/**
 * Look up Taiwan stock/ETF info by symbol using TWSE MIS, TWSE/TPEx OpenAPI, and FinMind.
 */
export async function lookupStockInfo(
  rawSymbol: string,
  bypassCache = false,
): Promise<StockInfoResult | null> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!symbol) return null;

  if (!bypassCache) {
    const cached = stockInfoCache.get(symbol);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  let result = await lookupFromTwseMis(symbol);

  if (!result) {
    const dir = await getDirectoryMap();
    result = dir.get(symbol) ?? null;
  }

  if (!result) {
    result = await lookupFromFinMind(symbol);
  }

  setBoundedCache(stockInfoCache, symbol, {
    value: result,
    expiresAt: Date.now() + INFO_CACHE_TTL_MS,
  });

  return result;
}

async function fetchDividendsFromFinMind(symbol: string): Promise<DividendEvent[]> {
  interface FinMindDividendRow {
    date?: string;
    year?: string;
    CashEarningsDistribution?: number | string;
    CashStatutorySurplus?: number | string;
    StockEarningsDistribution?: number | string;
    StockStatutorySurplus?: number | string;
    CashExDividendTradingDate?: string;
    StockExDividendTradingDate?: string;
    CashDividendPaymentDate?: string;
  }
  interface FinMindDividendResponse {
    data?: FinMindDividendRow[];
  }

  const url = `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockDividend&data_id=${encodeURIComponent(
    symbol,
  )}&start_date=2005-01-01`;
  const res = await fetchJsonWithTimeout<FinMindDividendResponse>(url, 8000);
  if (!Array.isArray(res?.data)) return [];

  const events: DividendEvent[] = [];
  for (const row of res.data) {
    const cash =
      (Number(row.CashEarningsDistribution) || 0) +
      (Number(row.CashStatutorySurplus) || 0);
    const stock =
      (Number(row.StockEarningsDistribution) || 0) +
      (Number(row.StockStatutorySurplus) || 0);
    const exDate = (
      row.CashExDividendTradingDate ||
      row.StockExDividendTradingDate ||
      row.date ||
      ''
    ).trim();

    if (!exDate || (cash <= 0 && stock <= 0)) continue;

    const payDate = (row.CashDividendPaymentDate || exDate).trim();
    const year = (row.year || exDate.slice(0, 4)).trim();

    events.push({
      id: `${symbol}-${exDate}-${cash}-${stock}`,
      year,
      exDividendDate: exDate,
      paymentDate: payDate,
      cashDividendPerShare: Number(cash.toFixed(4)),
      stockDividendPerShare: Number(stock.toFixed(4)),
      source: 'FINMIND',
    });
  }

  events.sort((a, b) => b.exDividendDate.localeCompare(a.exDividendDate));
  return events;
}

async function fetchDividendsFromTwseOpenApi(symbol: string): Promise<DividendEvent[]> {
  type TwseDivRow = Record<string, string | undefined>;
  const rows = await fetchJsonWithTimeout<TwseDivRow[]>(
    'https://openapi.twse.com.tw/v1/opendata/t187ap45_L',
    8000,
  );
  if (!Array.isArray(rows)) return [];

  const events: DividendEvent[] = [];
  for (const row of rows) {
    if (row['公司代號']?.trim().toUpperCase() !== symbol) continue;

    const cash =
      (Number(row['股東配發-盈餘分配之現金股利(元/股)']) || 0) +
      (Number(row['股東配發-法定盈餘公積發放之現金(元/股)']) || 0) +
      (Number(row['股東配發-資本公積發放之現金(元/股)']) || 0);
    const stock =
      (Number(row['股東配發-盈餘轉增資配股(元/股)']) || 0) +
      (Number(row['股東配發-資本公積轉增資配股(元/股)']) || 0);

    const isoDate =
      rocToIsoDate(row['股東會日期'] || '') ||
      rocToIsoDate(row['董事會（擬議）股利分派日'] || '') ||
      rocToIsoDate(row['出表日期'] || '');

    if (!isoDate || (cash <= 0 && stock <= 0)) continue;

    const year = (row['股利年度'] || isoDate.slice(0, 4)).trim();
    events.push({
      id: `${symbol}-${isoDate}-${cash}-${stock}`,
      year,
      exDividendDate: isoDate,
      paymentDate: isoDate,
      cashDividendPerShare: Number(cash.toFixed(4)),
      stockDividendPerShare: Number(stock.toFixed(4)),
      source: 'TWSE_OPENAPI',
    });
  }

  events.sort((a, b) => b.exDividendDate.localeCompare(a.exDividendDate));
  return events;
}

/**
 * Parse ETF 54C (dividend income) percentage map keyed by exDate (YYYY-MM-DD)
 * from etfinfo.tw Nuxt SSR payload.
 */
export function parseNuxt54CMap(html: string): Map<string, number> {
  const result = new Map<string, number>();
  const match = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return result;

  let arr: unknown;
  try {
    arr = JSON.parse(match[1]);
  } catch {
    return result;
  }
  if (!Array.isArray(arr)) return result;

  const resolve = (val: unknown): unknown =>
    typeof val === 'number' && Number.isInteger(val) && val >= 0 && val < arr.length
      ? arr[val]
      : val;

  for (const item of arr) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (!('exDate' in obj) || !('divComposition' in obj)) continue;

    const exDate = resolve(obj.exDate);
    if (typeof exDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(exDate)) continue;

    const comp = resolve(obj.divComposition);
    if (!comp || typeof comp !== 'object' || Array.isArray(comp)) continue;

    const dividendPct = resolve((comp as Record<string, unknown>).dividend);
    if (
      typeof dividendPct === 'number' &&
      Number.isFinite(dividendPct) &&
      dividendPct >= 0 &&
      dividendPct <= 100
    ) {
      result.set(exDate, Number(dividendPct.toFixed(2)));
    }
  }

  return result;
}

async function fetchEtf54CMap(symbol: string): Promise<Map<string, number>> {
  try {
    const res = await fetch(`https://etfinfo.tw/etf/${encodeURIComponent(symbol)}`, {
      signal: AbortSignal.timeout(6000),
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'text/html',
      },
      cache: 'no-store',
    });
    if (!res.ok) return new Map();
    const html = await res.text();
    return parseNuxt54CMap(html);
  } catch {
    return new Map();
  }
}

function match54CRatio(exDate: string, map54C: Map<string, number>): number | null {
  if (map54C.size === 0 || !exDate) return null;
  const exact = map54C.get(exDate);
  if (exact !== undefined) return exact;

  const targetMs = new Date(exDate).getTime();
  if (!Number.isFinite(targetMs)) return null;
  const threeDaysMs = 3 * 24 * 60 * 60 * 1000;

  for (const [dateKey, pct] of map54C.entries()) {
    const keyMs = new Date(dateKey).getTime();
    if (Number.isFinite(keyMs) && Math.abs(keyMs - targetMs) <= threeDaysMs) {
      return pct;
    }
  }
  return null;
}

/**
 * Fetch historical cash and stock dividend events for a Taiwan stock/ETF symbol.
 */
export async function fetchStockDividends(rawSymbol: string): Promise<DividendEvent[]> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!symbol) return [];

  const cached = dividendCache.get(symbol);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const isEtf = inferAssetType(symbol) === 'ETF';
  const [finMindEvents, map54C] = await Promise.all([
    fetchDividendsFromFinMind(symbol),
    isEtf ? fetchEtf54CMap(symbol) : Promise.resolve(new Map<string, number>()),
  ]);

  let events = finMindEvents;
  if (events.length === 0) {
    events = await fetchDividendsFromTwseOpenApi(symbol);
  }

  if (isEtf && map54C.size > 0) {
    events = events.map((ev) => ({
      ...ev,
      ratio54C: match54CRatio(ev.exDividendDate, map54C),
    }));
  }

  setBoundedCache(dividendCache, symbol, {
    value: events,
    expiresAt: Date.now() + DIV_CACHE_TTL_MS,
  });

  return events;
}
