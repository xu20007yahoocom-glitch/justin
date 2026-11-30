import snapshotJson from "../data/company-directory.json" with { type: "json" };
import type {
  CompanyDirectoryMetadata,
  CompanyDirectoryRecord,
  CompanyDirectorySearchResponse,
  CompanyDirectorySnapshot,
  CompanyExchange,
  CompanySecurityType
} from "../src/types.js";

export const DEFAULT_DIRECTORY_PAGE_SIZE = 25;
export const MAX_DIRECTORY_PAGE_SIZE = 100;
export const UNCLASSIFIED_FACET = "__unclassified__";

export class CompanyDirectoryQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CompanyDirectoryQueryError";
  }
}

export interface CompanyDirectoryQuery {
  q: string;
  exchange: CompanyExchange | null;
  sector: string | null;
  industry: string | null;
  type: CompanySecurityType | null;
  confirmedOnly: boolean;
  page: number;
  pageSize: number;
}

export const companyDirectorySnapshot = snapshotJson as CompanyDirectorySnapshot;

const EXCHANGES = new Set<CompanyExchange>(["NASDAQ", "NYSE", "NYSE_AMERICAN"]);
const SECURITY_TYPES = new Set<CompanySecurityType>(["common_stock", "adr", "unknown"]);

function readOne(query: Record<string, unknown>, key: string): string | undefined {
  const value = query[key];
  if (value === undefined) return undefined;
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === "string") return value[0];
  throw new CompanyDirectoryQueryError(`Invalid ${key} parameter`);
}

function parseInteger(value: string | undefined, defaultValue: number, name: string, maximum: number): number {
  if (value === undefined || value === "") return defaultValue;
  if (!/^\d+$/.test(value)) throw new CompanyDirectoryQueryError(`${name} must be a positive integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new CompanyDirectoryQueryError(`${name} must be between 1 and ${maximum}`);
  }
  return parsed;
}

export function parseCompanyDirectoryQuery(input: unknown): CompanyDirectoryQuery {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new CompanyDirectoryQueryError("Invalid query parameters");
  }
  const query = input as Record<string, unknown>;
  const q = (readOne(query, "q") ?? "").trim();
  if (q.length > 100) throw new CompanyDirectoryQueryError("q must be at most 100 characters");

  const rawExchange = readOne(query, "exchange")?.toUpperCase();
  if (rawExchange && !EXCHANGES.has(rawExchange as CompanyExchange)) {
    throw new CompanyDirectoryQueryError("Unsupported exchange");
  }
  const rawType = readOne(query, "type")?.toLowerCase();
  if (rawType && !SECURITY_TYPES.has(rawType as CompanySecurityType)) {
    throw new CompanyDirectoryQueryError("Unsupported security type");
  }
  const sector = readOne(query, "sector")?.trim() || null;
  const industry = readOne(query, "industry")?.trim() || null;
  const rawConfirmedOnly = readOne(query, "confirmedOnly");
  if (rawConfirmedOnly && !["true", "false", "1", "0"].includes(rawConfirmedOnly.toLowerCase())) {
    throw new CompanyDirectoryQueryError("confirmedOnly must be true or false");
  }
  const pageSize = parseInteger(readOne(query, "pageSize"), DEFAULT_DIRECTORY_PAGE_SIZE, "pageSize", MAX_DIRECTORY_PAGE_SIZE);
  const page = parseInteger(readOne(query, "page"), 1, "page", 100_000);

  return {
    q,
    exchange: rawExchange as CompanyExchange | undefined ?? null,
    sector,
    industry,
    type: rawType as CompanySecurityType | undefined ?? null,
    confirmedOnly: rawConfirmedOnly?.toLowerCase() === "true" || rawConfirmedOnly === "1",
    page,
    pageSize
  };
}

function normalizedText(value: string): string {
  return value.normalize("NFKD").toLocaleLowerCase("en-US");
}

function canonicalSecuritySymbol(symbol: string): string {
  const normalized = symbol.trim().toUpperCase();
  return /^BRK\.([AB])$/.test(normalized) ? normalized.replace(".", "-") : normalized;
}

function matchRank(record: CompanyDirectoryRecord, query: string): number | null {
  if (!query) return 0;
  const symbol = record.security.symbol.toLocaleLowerCase("en-US");
  const name = normalizedText(record.company.name);
  if (symbol === query) return 0;
  if (symbol.startsWith(query)) return 1;
  if (name.startsWith(query)) return 2;
  if (symbol.includes(query)) return 3;
  if (name.includes(query)) return 4;
  return null;
}

function sortedFacet(values: Array<string | null>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value?.trim())))]
    .sort((left, right) => left.localeCompare(right, "en"));
}

export function searchCompanyDirectory(
  records: readonly CompanyDirectoryRecord[],
  metadata: CompanyDirectoryMetadata,
  query: CompanyDirectoryQuery
): CompanyDirectorySearchResponse {
  const facets = {
    exchanges: [...EXCHANGES].sort(),
    securityTypes: [...SECURITY_TYPES].sort(),
    sectors: sortedFacet(records.map((record) => record.company.sector)),
    industries: sortedFacet(records.map((record) => record.company.industry)),
    hasUnclassifiedSector: records.some((record) => !record.company.sector),
    hasUnclassifiedIndustry: records.some((record) => !record.company.industry)
  };
  if (query.sector && query.sector !== UNCLASSIFIED_FACET && !facets.sectors.includes(query.sector)) {
    throw new CompanyDirectoryQueryError("Unknown sector filter");
  }
  if (query.industry && query.industry !== UNCLASSIFIED_FACET && !facets.industries.includes(query.industry)) {
    throw new CompanyDirectoryQueryError("Unknown industry filter");
  }

  const normalizedQuery = normalizedText(canonicalSecuritySymbol(query.q));
  const matching = records.flatMap((record) => {
    if (query.exchange && record.security.exchange !== query.exchange) return [];
    if (query.type && record.security.type !== query.type) return [];
    if (query.confirmedOnly && record.security.type === "unknown") return [];
    if (query.sector === UNCLASSIFIED_FACET && record.company.sector) return [];
    if (query.sector && query.sector !== UNCLASSIFIED_FACET && record.company.sector !== query.sector) return [];
    if (query.industry === UNCLASSIFIED_FACET && record.company.industry) return [];
    if (query.industry && query.industry !== UNCLASSIFIED_FACET && record.company.industry !== query.industry) return [];
    const rank = matchRank(record, normalizedQuery);
    return rank === null ? [] : [{ record, rank }];
  });
  matching.sort((left, right) =>
    left.rank - right.rank ||
    left.record.security.symbol.localeCompare(right.record.security.symbol, "en") ||
    left.record.security.exchange.localeCompare(right.record.security.exchange, "en") ||
    left.record.security.id.localeCompare(right.record.security.id, "en")
  );
  const offset = (query.page - 1) * query.pageSize;
  return {
    records: matching.slice(offset, offset + query.pageSize).map(({ record }) => record),
    resultCount: matching.length,
    page: query.page,
    pageSize: query.pageSize,
    directoryCount: records.length,
    metadata,
    facets
  };
}

export type CompanySecurityLookup =
  | { record: CompanyDirectoryRecord; error: null }
  | { record: null; error: "not_found" | "ambiguous" | "invalid_symbol" };

export function findCompanySecurity(
  symbolInput: string,
  exchangeInput?: string | null,
  records: readonly CompanyDirectoryRecord[] = companyDirectorySnapshot.records
): CompanySecurityLookup {
  const requestedSymbol = symbolInput.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.^-]{0,19}$/.test(requestedSymbol)) return { record: null, error: "invalid_symbol" };
  const symbol = canonicalSecuritySymbol(requestedSymbol);
  const exchange = exchangeInput?.trim().toUpperCase() || null;
  if (exchange && !EXCHANGES.has(exchange as CompanyExchange)) return { record: null, error: "not_found" };
  const matches = records.filter((record) =>
    record.security.symbol === symbol && (!exchange || record.security.exchange === exchange)
  );
  if (matches.length === 0) return { record: null, error: "not_found" };
  if (matches.length > 1) return { record: null, error: "ambiguous" };
  return { record: matches[0], error: null };
}

export function getDirectoryDataTimestamp(snapshot: CompanyDirectorySnapshot = companyDirectorySnapshot): string {
  return snapshot.metadata.generatedAt;
}
