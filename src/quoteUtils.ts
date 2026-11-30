import type { PriceHistoryPoint, QuoteStatus, StockQuote } from "./types.js";

export const MISSING = "—";
export const STOP_LOSS_MAX_QUOTE_AGE_MS = 5 * 60 * 1_000;

export function toFiniteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function toStringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const STATUSES: readonly QuoteStatus[] = ["ok", "stale", "unavailable"];
const NUMERIC_FIELDS = [
  "price",
  "change",
  "changePercent",
  "previousClose",
  "rangeChange",
  "rangeChangePercent",
  "open",
  "high",
  "low",
  "volume"
] as const;

export function normalizeQuote(raw: unknown): StockQuote | null {
  if (!isRecord(raw)) return null;
  const symbol = toStringOrNull(raw.symbol);
  if (!symbol) return null;

  const price = toFiniteOrNull(raw.price);
  const validStatus = typeof raw.status === "string" && STATUSES.includes(raw.status as QuoteStatus);
  const status: QuoteStatus =
    validStatus && raw.status !== "unavailable" && price !== null ? raw.status as QuoteStatus : "unavailable";
  const usable = status !== "unavailable";

  const historyByTimestamp = new Map<number, number>();
  if (usable && Array.isArray(raw.history)) {
    for (const point of raw.history) {
      if (!isRecord(point)) continue;
      const timestamp = toFiniteOrNull(point.timestamp);
      const historyPrice = toFiniteOrNull(point.price);
      if (timestamp !== null && historyPrice !== null) historyByTimestamp.set(timestamp, historyPrice);
    }
  }
  const history: PriceHistoryPoint[] = [...historyByTimestamp]
    .map(([timestamp, historyPrice]) => ({ timestamp, price: historyPrice }))
    .sort((left, right) => left.timestamp - right.timestamp);

  const numericFields = Object.fromEntries(
    NUMERIC_FIELDS.map((field) => [field, usable ? toFiniteOrNull(raw[field]) : null])
  ) as Pick<StockQuote, (typeof NUMERIC_FIELDS)[number]>;
  numericFields.price = usable ? price : null;

  return {
    symbol,
    companyName: toStringOrNull(raw.companyName) ?? symbol,
    status,
    source: toStringOrNull(raw.source),
    unavailableReason: toStringOrNull(raw.unavailableReason),
    range: toStringOrNull(raw.range) ?? "",
    currency: toStringOrNull(raw.currency),
    priceAdjustment: raw.priceAdjustment === "split_adjusted_not_dividend_adjusted"
      ? "split_adjusted_not_dividend_adjusted"
      : "unknown",
    timezone: toStringOrNull(raw.timezone),
    ...numericFields,
    marketTime: toStringOrNull(raw.marketTime),
    fetchedAt: toStringOrNull(raw.fetchedAt) ?? "",
    lastSuccessAt: toStringOrNull(raw.lastSuccessAt),
    history
  };
}

export function normalizeQuotes(raw: unknown): StockQuote[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeQuote).filter((quote): quote is StockQuote => quote !== null);
}

export function hasPrice(quote: StockQuote | undefined | null): quote is StockQuote & { price: number } {
  return !!quote && quote.price !== null && quote.status !== "unavailable";
}

export function isLivePrice(
  quote: StockQuote | undefined | null,
  nowMs = Date.now(),
  maxAgeMs = STOP_LOSS_MAX_QUOTE_AGE_MS
): quote is StockQuote & { price: number; status: "ok" } {
  if (!quote || quote.status !== "ok" || quote.price === null || !quote.marketTime) return false;
  const marketTimeMs = Date.parse(quote.marketTime);
  return Number.isFinite(marketTimeMs) && marketTimeMs <= nowMs && nowMs - marketTimeMs <= maxAgeMs;
}

export function formatNumber(value: number | null, digits = 2): string {
  return value === null ? MISSING : value.toFixed(digits);
}

export function formatPrice(value: number | null, digits = 2): string {
  return value === null ? MISSING : `$${value.toFixed(digits)}`;
}

export function formatCurrencyPrice(value: number | null, currency: string | null, digits = 2): string {
  if (value === null) return MISSING;
  if (!currency) return value.toFixed(digits);
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    }).format(value);
  } catch {
    return `${value.toFixed(digits)} ${currency}`;
  }
}

export function historyCoverageMessage(quote: StockQuote, range: string): string | null {
  if (quote.status === "unavailable") {
    return `${statusLabel(quote.status)}${quote.unavailableReason ? `：${quote.unavailableReason}` : ""}`;
  }
  if (quote.history.length === 0) return "行情供应商没有返回此区间的有效历史数据";
  if (quote.history.length === 1) return "目前只有 1 个有效数据点，无法绘制趋势线";
  if (
    range === "1y" &&
    quote.history.at(-1)!.timestamp - quote.history[0].timestamp < 330 * 86_400
  ) {
    return "此证券的可用上市历史不足一年；图表仅显示供应商实际提供的数据";
  }
  return null;
}

export function formatSigned(value: number | null, digits = 2): string {
  if (value === null) return MISSING;
  return `${value > 0 ? "+" : ""}${value.toFixed(digits)}`;
}

export function formatPercent(value: number | null, digits = 2): string {
  if (value === null) return MISSING;
  return `${value > 0 ? "+" : ""}${value.toFixed(digits)}%`;
}

export function formatVolume(value: number | null): string {
  if (value === null) return MISSING;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
}

export function formatRangeText(low: number | null, high: number | null): string {
  if (low === null || high === null) return MISSING;
  return `$${low.toFixed(1)}-$${high.toFixed(1)}`;
}

export function direction(value: number | null): "up" | "down" | "flat" | "unknown" {
  if (value === null) return "unknown";
  if (value > 0) return "up";
  if (value < 0) return "down";
  return "flat";
}

function validTimeZone(timeZone: string | null): timeZone is string {
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function formatChartTime(timestamp: number, range: string, timezone: string | null, detailed = false): string {
  const timeZone = validTimeZone(timezone) ? timezone : undefined;
  const date = new Date(timestamp * 1_000);
  const intraday = range === "1d" || range === "5d";
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone,
    ...(intraday ? (range === "5d" || detailed ? { month: "2-digit", day: "2-digit" } : {}) : {}),
    ...(!intraday && (detailed || range === "1y") ? { year: "numeric" } : {}),
    ...(!intraday ? { month: "2-digit", day: "2-digit" } : {}),
    ...(intraday ? { hour: "2-digit", minute: "2-digit", hour12: false } : {})
  }).format(date);
}

export function formatIsoTime(iso: string | null, timezone: string | null = null): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return MISSING;
  const timeZone = validTimeZone(timezone) ? timezone : undefined;
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZoneName: "short"
  }).format(new Date(iso));
}

export function statusLabel(status: QuoteStatus): string {
  if (status === "ok") return "即時取得";
  if (status === "stale") return "舊資料（最後有效值）";
  return "資料不可用";
}

export interface ComparisonRow {
  timestamp: number;
  [symbol: string]: number | null;
}

export function buildComparisonRows(stocks: StockQuote[]): { rows: ComparisonRow[]; symbols: string[] } {
  const usable = stocks.filter((stock) => stock.status !== "unavailable" && stock.history.length > 0);
  const bases = new Map<string, number>();
  const byTime = new Map<number, ComparisonRow>();

  for (const stock of usable) {
    const first = stock.history[0].price;
    if (first === 0) continue;
    bases.set(stock.symbol, first);
    for (const point of stock.history) {
      let row = byTime.get(point.timestamp);
      if (!row) {
        row = { timestamp: point.timestamp };
        byTime.set(point.timestamp, row);
      }
      row[stock.symbol] = Math.round(((point.price - first) / first) * 10_000) / 100;
      row[`${stock.symbol}__price`] = point.price;
    }
  }

  const symbols = [...bases.keys()];
  const rows = [...byTime.values()].sort((a, b) => a.timestamp - b.timestamp);
  for (const row of rows) {
    for (const symbol of symbols) {
      if (row[symbol] === undefined) {
        row[symbol] = null;
        row[`${symbol}__price`] = null;
      }
    }
  }
  return { rows, symbols };
}
