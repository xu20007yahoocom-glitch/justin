import { companyDirectorySnapshot, findCompanySecurity } from "./companyDirectory.js";
import {
  fetchStockFromYahoo,
  isValidSymbol,
  normalizeRange,
  STOCK_PRICE_ADJUSTMENT,
  unavailableQuote,
  type FetchDeps
} from "./stocksData.js";
import type { StockQuote } from "../src/types.js";

const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 30;
const rateBuckets = new Map<string, { startedAt: number; count: number }>();

export type CompanyHistoryResult =
  | { ok: true; quote: StockQuote; directoryUpdatedAt: string }
  | { ok: false; status: 400 | 404 | 409; code: string; message: string };

export function allowCompanyHistoryRequest(clientKey: string, now = Date.now()): boolean {
  for (const [key, bucket] of rateBuckets) {
    if (now - bucket.startedAt >= RATE_WINDOW_MS) rateBuckets.delete(key);
  }
  const bucket = rateBuckets.get(clientKey);
  if (!bucket || now - bucket.startedAt >= RATE_WINDOW_MS) {
    rateBuckets.set(clientKey, { startedAt: now, count: 1 });
    return true;
  }
  if (bucket.count >= RATE_LIMIT) return false;
  bucket.count += 1;
  return true;
}

export function clearCompanyHistoryRateLimit(): void {
  rateBuckets.clear();
}

export async function getCompanyHistory(
  symbolInput: string,
  rangeInput: string,
  exchangeInput: string | null,
  deps: FetchDeps = {}
): Promise<CompanyHistoryResult> {
  const requestedSymbol = symbolInput.trim().toUpperCase();
  const lookup = findCompanySecurity(requestedSymbol, exchangeInput);
  if (lookup.error !== null) {
    if (lookup.error === "ambiguous") {
      return {
        ok: false,
        status: 409,
        code: "AMBIGUOUS_SYMBOL",
        message: "This symbol is listed on multiple exchanges. Supply an exchange."
      };
    }
    return {
      ok: false,
      status: lookup.error === "invalid_symbol" ? 400 : 404,
      code: lookup.error === "invalid_symbol" ? "INVALID_SYMBOL" : "COMPANY_NOT_FOUND",
      message: lookup.error === "invalid_symbol"
        ? "Invalid security symbol."
        : "Company or security was not found in the directory."
    };
  }
  const range = normalizeRange(rangeInput);
  if (!range) {
    return { ok: false, status: 400, code: "INVALID_RANGE", message: "Unsupported history range." };
  }

  const record = lookup.record;
  const providerSymbol = record.security.quoteSymbol;
  if (!providerSymbol || !isValidSymbol(providerSymbol)) {
    const quote = unavailableQuote(
      record.security.symbol,
      range.canonical,
      new Date((deps.now ?? Date.now)()).toISOString(),
      "此证券没有已验证的行情供应商代号映射"
    );
    return {
      ok: true,
      quote: {
        ...quote,
        companyName: record.company.name
      },
      directoryUpdatedAt: companyDirectorySnapshot.metadata.generatedAt
    };
  }

  const quote = await fetchStockFromYahoo(providerSymbol, range.canonical, {
    ...deps,
    securityId: record.security.id,
    adjustment: STOCK_PRICE_ADJUSTMENT
  });
  return {
    ok: true,
    quote: {
      ...quote,
      symbol: record.security.symbol,
      companyName: record.company.name
    },
    directoryUpdatedAt: companyDirectorySnapshot.metadata.generatedAt
  };
}
