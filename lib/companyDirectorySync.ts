import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  CompanyDirectoryExchangeStats,
  CompanyDirectoryMetadata,
  CompanyDirectoryRecord,
  CompanyDirectorySnapshot,
  CompanyExchange,
  CompanySecurityType
} from "../src/types.js";

export const FINANCE_DATABASE_REPOSITORY = "JerBouma/FinanceDatabase";

export const EXCHANGE_SOURCES = [
  { file: "NMS", exchange: "NASDAQ", exchangeName: "Nasdaq", mic: "XNAS" },
  { file: "NGM", exchange: "NASDAQ", exchangeName: "Nasdaq", mic: "XNAS" },
  { file: "NCM", exchange: "NASDAQ", exchangeName: "Nasdaq", mic: "XNAS" },
  { file: "NYQ", exchange: "NYSE", exchangeName: "NYSE", mic: "XNYS" },
  { file: "ASE", exchange: "NYSE_AMERICAN", exchangeName: "NYSE American", mic: "XASE" }
] as const satisfies ReadonlyArray<{
  file: string;
  exchange: CompanyExchange;
  exchangeName: string;
  mic: string;
}>;

const EXCLUDED_INSTRUMENTS: ReadonlyArray<[string, RegExp]> = [
  ["etf", /\b(?:etf|exchange.traded fund|index fund)\b/i],
  ["fund", /\bfunds?\b/i],
  ["preferred", /\b(?:preferred|preference|pfd\.?)\b/i],
  ["unit", /\bunits?\b/i],
  ["warrant", /\bwarrants?\b/i],
  ["right", /\brights?\b/i],
  ["debt", /\bdebentures?\b|\b(?:senior|subordinated|secured|unsecured|convertible)\s+(?:notes?|bonds?)\b|\b(?:notes?|bonds?)\s+(?:due|series)\b/i]
];

const SECURITY_TYPE_RULES = [
  "Security type is normalized only from a structured source security/instrument type field; company names and ticker shapes are not type evidence.",
  "When the source has no structured type field, the raw type is null and the normalized type is unknown.",
  "ETF/fund flags or instrument types are excluded only when explicitly supplied in structured source fields.",
  "Name-based ETF/fund/preferred/unit/warrant/right/debt matches are inference-based exclusions and are separately counted with audit samples.",
  "The source delisted flag is retained as a separate source-identified exclusion; it does not establish complete coverage of delisted securities.",
  "The snapshot covers only the supplied Nasdaq NMS/NGM/NCM, NYSE, and NYSE American source files; it is not a complete U.S. equity universe."
];

const TYPE_COLUMNS = ["security_type", "instrument_type", "asset_type", "type"];
const ETF_FUND_FLAG_COLUMNS = ["is_etf", "etf", "is_fund", "fund"];
const EXPLICIT_EXCLUSION_VALUES: ReadonlyArray<[string, RegExp]> = [
  ["etf", /\betf\b|exchange.traded fund/i],
  ["fund", /\bfund\b/i],
  ["preferred", /\bpreferred\b|\bpreference\b/i],
  ["unit", /\bunits?\b/i],
  ["warrant", /\bwarrants?\b/i],
  ["right", /\brights?\b/i],
  ["debt", /\bdebenture|\bnotes?\b|\bbonds?\b/i]
];

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        value += character;
      }
    } else if (character === '"' && value.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(value);
      value = "";
    } else if (character === "\n") {
      row.push(value.replace(/\r$/, ""));
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      value = "";
    } else {
      value += character;
    }
  }
  if (quoted) throw new Error("FinanceDatabase CSV contains an unterminated quoted field");
  if (row.length > 0 || value.length > 0) {
    row.push(value.replace(/\r$/, ""));
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  return rows;
}

function cell(row: string[], header: string[], name: string): string {
  const index = header.indexOf(name);
  return index < 0 ? "" : (row[index] ?? "").trim();
}

function firstPresentColumn(header: string[], aliases: readonly string[]): string | null {
  return aliases.find((alias) => header.includes(alias)) ?? null;
}

function typeFor(rawType: string | null): CompanySecurityType {
  if (!rawType) return "unknown";
  const normalized = rawType.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["common_stock", "common_shares", "ordinary_shares"].includes(normalized)) return "common_stock";
  if (/^(?:adr|adrs|ads|american_(?:depository|depositary)_(?:receipts?|shares?)|(?:depository|depositary)_(?:receipts?|shares?))$/.test(normalized)) return "adr";
  return "unknown";
}

function explicitExclusionReason(row: string[], header: string[]): string | null {
  const typeColumn = firstPresentColumn(header, TYPE_COLUMNS);
  if (typeColumn) {
    const rawType = cell(row, header, typeColumn);
    for (const [reason, expression] of EXPLICIT_EXCLUSION_VALUES) {
      if (expression.test(rawType)) return reason;
    }
  }
  for (const column of ETF_FUND_FLAG_COLUMNS) {
    if (header.includes(column) && /^(?:true|1|yes)$/i.test(cell(row, header, column))) {
      return column.includes("etf") ? "etf" : "fund";
    }
  }
  return null;
}

function exclusionReason(symbol: string, name: string): string | null {
  for (const [reason, expression] of EXCLUDED_INSTRUMENTS) {
    if (expression.test(name)) return reason;
  }
  if (/\^/.test(symbol) && /\b(?:preferred|preference|pfd\.?)\b/i.test(name)) return "preferred";
  return null;
}

export function yahooSymbolFor(sourceSymbol: string): string | null {
  const normalized = sourceSymbol.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.-]{0,19}$/.test(normalized)) return null;
  if (normalized.endsWith(".") || normalized.includes("..")) return null;
  return normalized.replace(/\./g, "-");
}

function parseFile(
  text: string,
  source: (typeof EXCHANGE_SOURCES)[number],
  sourceCommit: string,
  generatedAt: string
): {
  columns: string[];
  sourceRecords: number;
  activeRecords: number;
  delistedRecords: number;
  sourceExcludedByReason: Record<string, number>;
  excludedByReason: Record<string, number>;
  excludedSamples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }>;
  possibleEquitySamples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }>;
  possibleEquityRecordCount: number;
  possibleMultipleClassSamples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }>;
  possibleMultipleClassRecordCount: number;
  duplicateRecordsRemoved: number;
  records: CompanyDirectoryRecord[];
} {
  const rows = parseCsv(text);
  const header = (rows.shift() ?? []).map((name) => name.trim().toLowerCase());
  for (const required of ["symbol", "name", "delisted"]) {
    if (!header.includes(required)) throw new Error(`${source.file}.csv is missing required column "${required}"`);
  }
  if (rows.length === 0) throw new Error(`${source.file}.csv contains no records`);

  const activeRows: string[][] = [];
  let delistedRecords = 0;
  const sourceExcludedByReason: Record<string, number> = {};
  for (const row of rows) {
    const symbol = cell(row, header, "symbol");
    const name = cell(row, header, "name");
    const delisted = cell(row, header, "delisted").toLowerCase();
    if (!symbol || !name || (delisted !== "true" && delisted !== "false")) {
      throw new Error(`${source.file}.csv contains a row with an invalid symbol, name, or delisted flag`);
    }
    const mic = cell(row, header, "mic");
    if (mic && mic !== source.mic) {
      throw new Error(`${source.file}.csv contains unexpected MIC "${mic}" for ${source.file}`);
    }
    const sourceExchange = cell(row, header, "exchange");
    if (sourceExchange && sourceExchange !== source.file) {
      throw new Error(`${source.file}.csv contains unexpected exchange "${sourceExchange}" for ${source.file}`);
    }
    if (delisted === "true") {
      delistedRecords += 1;
      continue;
    }
    const sourceExcluded = explicitExclusionReason(row, header);
    if (sourceExcluded) {
      sourceExcludedByReason[sourceExcluded] = (sourceExcludedByReason[sourceExcluded] ?? 0) + 1;
      continue;
    }
    activeRows.push(row);
  }

  const excludedByReason: Record<string, number> = {};
  const excludedSamples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }> = [];
  const possibleEquitySamples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }> = [];
  const possibleMultipleClassSamples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }> = [];
  let possibleEquityRecordCount = 0;
  let possibleMultipleClassRecordCount = 0;
  const deduplicated = new Map<string, CompanyDirectoryRecord>();
  let duplicateRecordsRemoved = 0;
  for (const row of activeRows) {
    const sourceSymbol = cell(row, header, "symbol");
    const symbol = sourceSymbol.toUpperCase();
    const name = cell(row, header, "name");
    const typeColumn = firstPresentColumn(header, TYPE_COLUMNS);
    const rawType = typeColumn ? cell(row, header, typeColumn) || null : null;
    const securityType = typeFor(rawType);
    const excluded = securityType === "unknown" ? exclusionReason(symbol, name) : null;
    if (excluded) {
      excludedByReason[excluded] = (excludedByReason[excluded] ?? 0) + 1;
      const sample = { exchange: source.exchange, symbol, name, reason: excluded };
      if (excludedSamples.filter((entry) => entry.reason === excluded).length < 5) excludedSamples.push(sample);
      if (/\b(?:common stock|common shares|ordinary shares|american depositary (?:shares?|receipts?)|american depository (?:shares?|receipts?)|sponsored ADR|ADR|ADS)\b/i.test(name)) {
        possibleEquityRecordCount += 1;
        if (possibleEquitySamples.length < 20) possibleEquitySamples.push(sample);
      }
      if (/\bclass [A-Z]\b/i.test(name) && !/\b(?:preferred|preference|unit|warrant|right)\b/i.test(name)) {
        possibleMultipleClassRecordCount += 1;
        if (possibleMultipleClassSamples.length < 20) possibleMultipleClassSamples.push(sample);
      }
      continue;
    }

    const key = `${source.exchange}:${symbol}`;
    const shareClassFigi = cell(row, header, "shareclass_figi");
    const figi = cell(row, header, "figi");
    const isin = cell(row, header, "isin");
    const securityId = shareClassFigi || figi || isin || `listing:${source.mic}:${symbol}`;
    const classificationBasis = typeColumn
      ? rawType
        ? `source_field:${typeColumn}`
        : `source_field_empty:${typeColumn}`
      : "source_type_field_missing";
    const record: CompanyDirectoryRecord = {
      company: {
        id: null,
        name,
        summary: cell(row, header, "summary") || null,
        country: cell(row, header, "country") || null,
        sector: cell(row, header, "sector") || null,
        industry: cell(row, header, "industry") || null,
        website: cell(row, header, "website") || null
      },
      security: {
        id: securityId,
        symbol,
        sourceSymbol,
        quoteSymbol: yahooSymbolFor(sourceSymbol),
        exchange: source.exchange,
        exchangeName: source.exchangeName,
        market: cell(row, header, "market") || null,
        mic: source.mic,
        type: securityType,
        rawType,
        classificationBasis
      },
      source: {
        name: "FinanceDatabase",
        version: sourceCommit,
        updatedAt: generatedAt
      }
    };

    const previous = deduplicated.get(key);
    if (previous) {
      if (previous.company.name !== record.company.name) {
        throw new Error(`Conflicting duplicate listing in ${source.file}.csv: ${symbol}`);
      }
      duplicateRecordsRemoved += 1;
      continue;
    }
    deduplicated.set(key, record);
  }

  return {
    columns: header,
    sourceRecords: rows.length,
    activeRecords: rows.length - delistedRecords,
    delistedRecords,
    sourceExcludedByReason,
    excludedByReason,
    excludedSamples,
    possibleEquitySamples,
    possibleEquityRecordCount,
    possibleMultipleClassSamples,
    possibleMultipleClassRecordCount,
    duplicateRecordsRemoved,
    records: [...deduplicated.values()]
  };
}

export function buildCompanyDirectorySnapshot(
  sources: ReadonlyArray<{ file: string; csv: string }>,
  sourceCommit: string,
  generatedAt = new Date().toISOString()
): CompanyDirectorySnapshot {
  if (!/^[a-f0-9]{40}$/i.test(sourceCommit)) throw new Error("Invalid FinanceDatabase commit SHA");
  const filesByName = new Map(sources.map((source) => [source.file, source.csv]));
  const exchangeStats: Record<CompanyExchange, CompanyDirectoryExchangeStats> = {
    NASDAQ: { sourceRecords: 0, activeRecords: 0, delistedRecords: 0, excludedRecords: 0, importedRecords: 0 },
    NYSE: { sourceRecords: 0, activeRecords: 0, delistedRecords: 0, excludedRecords: 0, importedRecords: 0 },
    NYSE_AMERICAN: { sourceRecords: 0, activeRecords: 0, delistedRecords: 0, excludedRecords: 0, importedRecords: 0 }
  };
  const excludedByReason: Record<string, number> = {};
  const sourceExcludedByReason: Record<string, number> = {};
  const allColumns = new Set<string>();
  const columnsByFile: Record<string, string[]> = {};
  let possibleEquityRecordCount = 0;
  let possibleMultipleClassRecordCount = 0;
  const inferredExclusionSamples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }> = [];
  const possibleEquitySamples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }> = [];
  const possibleMultipleClassSamples: Array<{ exchange: CompanyExchange; symbol: string; name: string; reason: string }> = [];
  const records: CompanyDirectoryRecord[] = [];
  let sourceRecordCount = 0;
  let activeRecordCount = 0;
  let delistedRecordCount = 0;
  let duplicateRecordsRemoved = 0;

  for (const source of EXCHANGE_SOURCES) {
    const csv = filesByName.get(source.file);
    if (!csv) throw new Error(`Missing FinanceDatabase source file ${source.file}.csv`);
    const result = parseFile(csv, source, sourceCommit, generatedAt);
    columnsByFile[source.file] = result.columns;
    result.columns.forEach((column) => allColumns.add(column));
    const stats = exchangeStats[source.exchange];
    const inferredExcluded = Object.values(result.excludedByReason).reduce((sum, count) => sum + count, 0);
    const sourceExcluded = Object.values(result.sourceExcludedByReason).reduce((sum, count) => sum + count, 0);
    const excluded = inferredExcluded + sourceExcluded;
    stats.sourceRecords += result.sourceRecords;
    stats.activeRecords += result.activeRecords;
    stats.delistedRecords += result.delistedRecords;
    stats.excludedRecords += excluded;
    stats.importedRecords += result.records.length;
    sourceRecordCount += result.sourceRecords;
    activeRecordCount += result.activeRecords;
    delistedRecordCount += result.delistedRecords;
    duplicateRecordsRemoved += result.duplicateRecordsRemoved;
    for (const [reason, count] of Object.entries(result.excludedByReason)) {
      excludedByReason[reason] = (excludedByReason[reason] ?? 0) + count;
    }
    for (const [reason, count] of Object.entries(result.sourceExcludedByReason)) {
      sourceExcludedByReason[reason] = (sourceExcludedByReason[reason] ?? 0) + count;
    }
    inferredExclusionSamples.push(...result.excludedSamples);
    possibleEquitySamples.push(...result.possibleEquitySamples);
    possibleEquityRecordCount += result.possibleEquityRecordCount;
    possibleMultipleClassSamples.push(...result.possibleMultipleClassSamples);
    possibleMultipleClassRecordCount += result.possibleMultipleClassRecordCount;
    records.push(...result.records);
  }

  if (records.length === 0) throw new Error("FinanceDatabase import produced an empty directory");
  records.sort((left, right) =>
    left.security.symbol.localeCompare(right.security.symbol, "en") ||
    left.security.exchange.localeCompare(right.security.exchange, "en") ||
    left.security.id.localeCompare(right.security.id, "en")
  );
  const securityTypeCounts: Record<CompanySecurityType, number> = {
    common_stock: 0,
    adr: 0,
    unknown: 0
  };
  const classificationBasisCounts: Record<string, number> = {};
  const exchangeCounts: Record<CompanyExchange, number> = {
    NASDAQ: 0,
    NYSE: 0,
    NYSE_AMERICAN: 0
  };
  for (const record of records) {
    securityTypeCounts[record.security.type] += 1;
    exchangeCounts[record.security.exchange] += 1;
    classificationBasisCounts[record.security.classificationBasis] =
      (classificationBasisCounts[record.security.classificationBasis] ?? 0) + 1;
  }

  const orderedColumns = [...allColumns].sort();
  const typeColumns = TYPE_COLUMNS.filter((column) => allColumns.has(column));
  const etfFundIdentifierColumns = [...ETF_FUND_FLAG_COLUMNS, ...TYPE_COLUMNS]
    .filter((column) => allColumns.has(column));
  const typeColumn = typeColumns[0] ?? null;
  const listingStatusColumn = allColumns.has("delisted") ? "delisted" : null;
  const exchangeColumn = allColumns.has("exchange") ? "exchange" : null;
  const micColumn = allColumns.has("mic") ? "mic" : null;
  const marketColumn = allColumns.has("market") ? "market" : null;
  const metadata: CompanyDirectoryMetadata = {
    source: "FinanceDatabase",
    sourceCommit,
    generatedAt,
    sourceRecordCount,
    activeRecordCount,
    delistedRecordCount,
    excludedRecordCount: activeRecordCount - records.length - duplicateRecordsRemoved,
    duplicateRecordsRemoved,
    recordCount: records.length,
    exchangeStats,
    exchangeCounts,
    securityTypeCounts,
    excludedByReason,
    sourceFieldAudit: {
      columns: orderedColumns,
      columnsByFile,
      securityTypeColumns: typeColumns,
      etfFundIdentifierColumns,
      listingStatusColumn,
      exchangeColumn,
      micColumn,
      marketColumn,
      fieldMappings: {
        symbol: "symbol",
        sourceSymbol: "symbol",
        companyName: "name",
        companySummary: "summary",
        sector: "sector",
        industry: "industry",
        country: "country",
        website: "website",
        listingExchange: exchangeColumn
          ? "exchange source code + source file mapping -> security.exchange / security.exchangeName"
          : null,
        mic: micColumn ? "mic -> security.mic (validated against the source file)" : null,
        market: marketColumn ? "market -> security.market" : null,
        listingStatus: listingStatusColumn ? "delisted -> active/delisted record counts" : null,
        rawSecurityType: typeColumn,
        figi: allColumns.has("figi") ? "figi" : null,
        shareClassFigi: allColumns.has("shareclass_figi") ? "shareclass_figi" : null,
        isin: allColumns.has("isin") ? "isin" : null
      }
    },
    exclusionAudit: {
      sourceIdentified: {
        delistedRecordCount,
        activeInstrumentRecordCount: Object.values(sourceExcludedByReason).reduce((sum, count) => sum + count, 0),
        byReason: sourceExcludedByReason
      },
      inferredByName: {
        recordCount: Object.values(excludedByReason).reduce((sum, count) => sum + count, 0),
        byReason: excludedByReason,
        samples: inferredExclusionSamples.slice(0, 35),
        possibleEquitySamples: possibleEquitySamples.slice(0, 20),
        possibleEquityRecordCount,
        possibleMultipleClassSamples: possibleMultipleClassSamples.slice(0, 20),
        possibleMultipleClassRecordCount
      }
    },
    classificationBasisCounts,
    filteringRules: SECURITY_TYPE_RULES
  };
  return { metadata, records };
}

export interface SyncCompanyDirectoryOptions {
  fetchImpl?: typeof fetch;
  outputPath?: string;
  now?: () => Date;
}

async function fetchText(fetchImpl: typeof fetch, url: string, accept: string): Promise<string> {
  const response = await fetchImpl(url, {
    headers: {
      Accept: accept,
      "User-Agent": "justin-company-directory-sync/1.0"
    }
  });
  if (!response.ok) throw new Error(`FinanceDatabase source request failed with HTTP ${response.status}`);
  return response.text();
}

export async function syncCompanyDirectory(options: SyncCompanyDirectoryOptions = {}): Promise<CompanyDirectorySnapshot> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const commitUrl = `https://api.github.com/repos/${FINANCE_DATABASE_REPOSITORY}/commits/main`;
  const commitResponse = await fetchImpl(commitUrl, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "justin-company-directory-sync/1.0"
    }
  });
  if (!commitResponse.ok) {
    throw new Error(`FinanceDatabase commit lookup failed with HTTP ${commitResponse.status}`);
  }
  const commitBody: unknown = await commitResponse.json();
  if (typeof commitBody !== "object" || commitBody === null || !("sha" in commitBody) ||
      typeof commitBody.sha !== "string" || !/^[a-f0-9]{40}$/i.test(commitBody.sha)) {
    throw new Error("FinanceDatabase commit lookup returned an invalid SHA");
  }
  const sourceCommit = commitBody.sha;
  const sourceFiles = await Promise.all(EXCHANGE_SOURCES.map(async ({ file }) => ({
    file,
    csv: await fetchText(
      fetchImpl,
      `https://raw.githubusercontent.com/${FINANCE_DATABASE_REPOSITORY}/${sourceCommit}/database/equities/${file}.csv`,
      "text/csv"
    )
  })));
  const snapshot = buildCompanyDirectorySnapshot(
    sourceFiles,
    sourceCommit,
    (options.now ?? (() => new Date()))().toISOString()
  );
  const outputPath = options.outputPath ?? fileURLToPath(new URL("../data/company-directory.json", import.meta.url));
  const directory = path.dirname(outputPath);
  const temporaryPath = path.join(directory, `.company-directory-${randomUUID()}.tmp`);
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(temporaryPath, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: "wx" });
    await rename(temporaryPath, outputPath);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
  return snapshot;
}
