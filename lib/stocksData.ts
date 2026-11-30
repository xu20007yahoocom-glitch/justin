import type { HistoricalDataPoint, PriceAdjustment, QuoteStatus, StockQuote } from "../src/types.js";

export interface StockMetadata {
  companyName: string;
  displayName?: string;
  chineseName?: string;
  exchange?: string;
  sector?: string;
  industry?: string;
  companyType?: "downstream_refiner";
}

export const STOCKS_METADATA: Record<string, StockMetadata> = {
  UGI: { companyName: "UGI Corporation" },
  LNG: { companyName: "Cheniere Energy, Inc." },
  DXCM: { companyName: "Dexcom, Inc." },
  PTEN: { companyName: "Patterson-UTI Energy, Inc." },
  MPC: {
    companyName: "Marathon Petroleum Corporation",
    displayName: "Marathon Petroleum Corporation",
    chineseName: "马拉松石油",
    exchange: "NYSE",
    sector: "Energy",
    industry: "Oil & Gas Refining & Marketing",
    companyType: "downstream_refiner"
  }
};

export const STOCK_SYMBOLS = Object.keys(STOCKS_METADATA);
export const QUOTE_SOURCE = "Yahoo Finance";
export const STALE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1_000;
export const STOCK_PRICE_ADJUSTMENT = "split_adjusted_not_dividend_adjusted" satisfies PriceAdjustment;
export const QUOTE_CACHE_TTL_MS = 60 * 1_000;

const REQUEST_TIMEOUT_MS = 6_000;
const MAX_ATTEMPTS = 3;
const BACKOFF_BASE_MS = 300;
const CACHE_MAX_ENTRIES = 200;
const DAY_SECONDS = 86_400;

export type CanonicalRange = "1d" | "5d" | "1mo" | "6mo" | "1y";

interface RangeConfig {
  canonical: CanonicalRange;
  interval: string;
}

const RANGE_CONFIG: Record<CanonicalRange, RangeConfig> = {
  "1d": { canonical: "1d", interval: "5m" },
  "5d": { canonical: "5d", interval: "15m" },
  "1mo": { canonical: "1mo", interval: "1d" },
  "6mo": { canonical: "6mo", interval: "1d" },
  "1y": { canonical: "1y", interval: "1d" }
};

const RANGE_ALIASES: Record<string, CanonicalRange> = {
  "1d": "1d",
  "5d": "5d",
  "1m": "1mo",
  "1mo": "1mo",
  "30d": "1mo",
  "6m": "6mo",
  "6mo": "6mo",
  "1y": "1y"
};

export function normalizeRange(input: string | undefined | null): RangeConfig | null {
  if (typeof input !== "string") return null;
  const canonical = RANGE_ALIASES[input.trim().toLowerCase()];
  return canonical ? RANGE_CONFIG[canonical] : null;
}

export function isValidSymbol(symbol: string): boolean {
  return /^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(symbol);
}

export class QuoteFetchError extends Error {
  constructor(
    readonly reason: string,
    readonly retryable: boolean,
    readonly code: string
  ) {
    super(code);
    this.name = "QuoteFetchError";
  }
}

export interface FetchDeps {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
  securityId?: string;
  adjustment?: Exclude<PriceAdjustment, "unknown">;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function round(value: number | null, decimals = 4): number | null {
  if (value === null) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function derivePreviousClose(
  meta: Record<string, unknown>,
  range: CanonicalRange,
  history: HistoricalDataPoint[],
  marketTimeSeconds: number | null,
  gmtoffsetSeconds: number
): number | null {
  if (range === "1d" || range === "5d") {
    return finite(meta.chartPreviousClose) ?? finite(meta.previousClose);
  }

  // Intraday samples are not guaranteed to include the previous session's closing bar.
  if (history.length < 2) return null;

  const sessionDay = (timestamp: number) => Math.floor((timestamp + gmtoffsetSeconds) / DAY_SECONDS);
  const latestTimestamp = marketTimeSeconds ?? history[history.length - 1].timestamp;
  const latestDay = sessionDay(latestTimestamp);
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (sessionDay(history[index].timestamp) < latestDay) return history[index].price;
  }
  return null;
}

export function parseYahooChart(
  symbol: string,
  range: CanonicalRange,
  payload: unknown,
  fetchedAt: string
): StockQuote {
  const chart = isRecord(payload) && isRecord(payload.chart) ? payload.chart : null;
  const results = chart && Array.isArray(chart.result) ? chart.result : [];
  const result = isRecord(results[0]) ? results[0] : null;
  if (!result) throw new QuoteFetchError("行情來源回傳資料無法使用", false, "no_result");

  const meta = isRecord(result.meta) ? result.meta : {};
  const providerSymbol = typeof meta.symbol === "string" ? meta.symbol.toUpperCase() : null;
  if (providerSymbol && providerSymbol !== symbol.toUpperCase()) {
    throw new QuoteFetchError("行情來源回傳了不同代號的資料", false, "symbol_mismatch");
  }
  const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
  const indicators = isRecord(result.indicators) ? result.indicators : {};
  const quoteBlocks = Array.isArray(indicators.quote) ? indicators.quote : [];
  const quoteBlock = isRecord(quoteBlocks[0]) ? quoteBlocks[0] : {};
  const closes = Array.isArray(quoteBlock.close) ? quoteBlock.close : [];

  const historyByTimestamp = new Map<number, number>();
  for (let index = 0; index < timestamps.length; index += 1) {
    const timestamp = finite(timestamps[index]);
    const price = finite(closes[index]);
    if (timestamp === null || price === null) continue;
    const rounded = round(price);
    if (rounded !== null) historyByTimestamp.set(timestamp, rounded);
  }
  const history: HistoricalDataPoint[] = [...historyByTimestamp]
    .map(([timestamp, price]) => ({ timestamp, price }))
    .sort((a, b) => a.timestamp - b.timestamp);

  const marketTimeSeconds = finite(meta.regularMarketTime);
  const price = round(finite(meta.regularMarketPrice) ?? history.at(-1)?.price ?? null);
  if (price === null) throw new QuoteFetchError("行情來源未提供可用價格", false, "no_price");

  const gmtoffsetSeconds = finite(meta.gmtoffset) ?? 0;
  const previousClose = round(derivePreviousClose(meta, range, history, marketTimeSeconds, gmtoffsetSeconds));
  const change = previousClose === null ? null : round(price - previousClose);
  const changePercent =
    previousClose === null || previousClose === 0 ? null : round(((price - previousClose) / previousClose) * 100);
  const rangeStart = history[0]?.price ?? null;
  const rangeChange = rangeStart === null ? null : round(price - rangeStart);
  const rangeChangePercent =
    rangeStart === null || rangeStart === 0 ? null : round(((price - rangeStart) / rangeStart) * 100);

  return {
    symbol,
    companyName: STOCKS_METADATA[symbol]?.companyName ?? symbol,
    status: "ok",
    source: QUOTE_SOURCE,
    unavailableReason: null,
    range,
    currency: typeof meta.currency === "string" ? meta.currency : null,
    priceAdjustment: STOCK_PRICE_ADJUSTMENT,
    timezone: typeof meta.exchangeTimezoneName === "string" ? meta.exchangeTimezoneName : null,
    price,
    change,
    changePercent,
    previousClose,
    rangeChange,
    rangeChangePercent,
    open: round(finite(meta.regularMarketOpen)),
    high: round(finite(meta.regularMarketDayHigh)),
    low: round(finite(meta.regularMarketDayLow)),
    volume: finite(meta.regularMarketVolume),
    marketTime: marketTimeSeconds === null ? null : new Date(marketTimeSeconds * 1_000).toISOString(),
    fetchedAt,
    lastSuccessAt: fetchedAt,
    history
  };
}

function statusReason(status: number): string {
  if (status === 404) return "行情來源不支援此證券代號";
  if (status === 429) return "行情來源請求過於頻繁（HTTP 429）";
  if (status >= 500) return `行情來源暫時無法使用（HTTP ${status}）`;
  return `行情來源拒絕請求（HTTP ${status}）`;
}

const sleepDefault = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function requestChart(symbol: string, range: RangeConfig, deps: FetchDeps): Promise<unknown> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? sleepDefault;
  let lastError: QuoteFetchError | null = null;
  const query = new URLSearchParams({
    range: range.canonical,
    interval: range.interval,
    events: "div,splits",
    includeAdjustedClose: "true"
  });
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${query}`;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    if (attempt > 0) await sleep(BACKOFF_BASE_MS * 3 ** (attempt - 1));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), deps.timeoutMs ?? REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; StockTracker/1.0)",
          Accept: "application/json"
        },
        signal: controller.signal
      });
      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        const error = new QuoteFetchError(statusReason(response.status), retryable, `http_${response.status}`);
        if (!retryable) throw error;
        lastError = error;
        continue;
      }
      try {
        return await response.json();
      } catch {
        throw new QuoteFetchError("行情來源回傳資料無法使用", false, "invalid_json");
      }
    } catch (error) {
      if (error instanceof QuoteFetchError && !error.retryable) throw error;
      lastError =
        error instanceof QuoteFetchError
          ? error
          : new QuoteFetchError("行情來源逾時或無法連線", true, "network");
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError ?? new QuoteFetchError("行情來源逾時或無法連線", true, "network");
}

const lastGood = new Map<string, StockQuote>();
const inFlight = new Map<string, Promise<StockQuote>>();

export function clearQuoteCache(): void {
  lastGood.clear();
  inFlight.clear();
}

function cacheKey(symbol: string, range: RangeConfig, deps: FetchDeps): string {
  const securityId = deps.securityId?.trim() || `symbol:${symbol}`;
  const adjustment = deps.adjustment ?? STOCK_PRICE_ADJUSTMENT;
  return `${securityId}|${symbol}|${range.canonical}|${range.interval}|${adjustment}`;
}

function remember(key: string, quote: StockQuote): void {
  lastGood.delete(key);
  lastGood.set(key, quote);
  while (lastGood.size > CACHE_MAX_ENTRIES) {
    const oldest = lastGood.keys().next().value;
    if (oldest === undefined) break;
    lastGood.delete(oldest);
  }
}

export function unavailableQuote(symbol: string, range: string, fetchedAt: string, reason: string): StockQuote {
  return {
    symbol,
    companyName: STOCKS_METADATA[symbol]?.companyName ?? symbol,
    status: "unavailable",
    source: null,
    unavailableReason: reason,
    range,
    currency: null,
    priceAdjustment: "unknown",
    timezone: null,
    price: null,
    change: null,
    changePercent: null,
    previousClose: null,
    rangeChange: null,
    rangeChangePercent: null,
    open: null,
    high: null,
    low: null,
    volume: null,
    marketTime: null,
    fetchedAt,
    lastSuccessAt: null,
    history: []
  };
}

export async function fetchStockFromYahoo(
  symbolInput: string,
  range = "1mo",
  deps: FetchDeps = {}
): Promise<StockQuote> {
  const nowMs = (deps.now ?? Date.now)();
  const fetchedAt = new Date(nowMs).toISOString();
  const symbol = String(symbolInput ?? "").trim().toUpperCase();
  const config = normalizeRange(range);
  if (!isValidSymbol(symbol)) return unavailableQuote(symbol.slice(0, 20), range, fetchedAt, "代號格式無效");
  if (!config) return unavailableQuote(symbol, range, fetchedAt, "不支援的歷史區間");

  const key = cacheKey(symbol, config, deps);
  const cached = lastGood.get(key);
  if (cached?.lastSuccessAt) {
    const age = nowMs - Date.parse(cached.lastSuccessAt);
    if (Number.isFinite(age) && age >= 0 && age <= QUOTE_CACHE_TTL_MS) return cached;
  }
  const pending = inFlight.get(key);
  if (pending) return pending;

  const load = (async (): Promise<StockQuote> => {
    try {
      const payload = await requestChart(symbol, config, deps);
      const quote = parseYahooChart(symbol, config.canonical, payload, fetchedAt);
      remember(key, quote);
      return quote;
    } catch (error) {
      const reason = error instanceof QuoteFetchError ? error.reason : "行情資料處理失敗";
      const code = error instanceof QuoteFetchError ? error.code : "unexpected";
      console.warn("Quote fetch failed", { symbol, range: config.canonical, code });
      const fallback = lastGood.get(key);
      if (fallback?.lastSuccessAt) {
        const age = nowMs - Date.parse(fallback.lastSuccessAt);
        if (Number.isFinite(age) && age >= 0 && age <= STALE_MAX_AGE_MS) {
          return { ...fallback, status: "stale", unavailableReason: reason, fetchedAt };
        }
        lastGood.delete(key);
      }
      return unavailableQuote(symbol, config.canonical, fetchedAt, reason);
    }
  })();
  inFlight.set(key, load);
  try {
    return await load;
  } finally {
    if (inFlight.get(key) === load) inFlight.delete(key);
  }
}

export async function fetchAllStocks(range: string, deps: FetchDeps = {}): Promise<StockQuote[]> {
  return Promise.all(STOCK_SYMBOLS.map((symbol) => fetchStockFromYahoo(symbol, range, deps)));
}
