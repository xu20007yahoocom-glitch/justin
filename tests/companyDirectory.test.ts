import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  buildCompanyDirectorySnapshot,
  syncCompanyDirectory,
  yahooSymbolFor
} from "../lib/companyDirectorySync.js";
import {
  companyDirectorySnapshot,
  findCompanySecurity,
  parseCompanyDirectoryQuery,
  searchCompanyDirectory
} from "../lib/companyDirectory.js";

const snapshotPath = path.join(process.cwd(), "data/company-directory.json");

function csv(exchange: string, mic: string, rows: string[]): string {
  return [
    "symbol,name,summary,sector,industry,country,website,isin,figi,shareclass_figi,mic,market,delisted",
    ...rows
  ].join("\n");
}

function row(values: string[]): string {
  return values.join(",");
}

test("directory snapshot is a real deployable snapshot rather than a browser seed", () => {
  assert.equal(existsSync(snapshotPath), true);
  const onDisk = JSON.parse(readFileSync(snapshotPath, "utf8"));
  assert.equal(onDisk.metadata.recordCount, onDisk.records.length);
  assert.ok(onDisk.records.length > 100);
  assert.equal(onDisk.metadata.source, "FinanceDatabase");
  assert.equal(onDisk.metadata.sourceCommit.length, 40);
  assert.ok(onDisk.metadata.generatedAt);
  assert.equal(onDisk.metadata.recordCount, 5830);
  assert.deepEqual(onDisk.metadata.securityTypeCounts, { common_stock: 0, adr: 0, unknown: 5830 });
  assert.deepEqual(onDisk.metadata.sourceFieldAudit.securityTypeColumns, []);
  assert.equal(onDisk.metadata.sourceFieldAudit.listingStatusColumn, "delisted");
  assert.equal(onDisk.metadata.exclusionAudit.inferredByName.recordCount, 923);
});

test("server directory module loads in native Node ESM and executes a directory query", () => {
  const output = execFileSync(process.execPath, [
    "--import",
    "tsx",
    "--input-type=module",
    "-e",
    "import { companyDirectorySnapshot, parseCompanyDirectoryQuery, searchCompanyDirectory } from './lib/companyDirectory.ts'; const result = searchCompanyDirectory(companyDirectorySnapshot.records, companyDirectorySnapshot.metadata, parseCompanyDirectoryQuery({ q: 'AAPL' })); if (result.records[0]?.security.symbol !== 'AAPL') throw new Error('Directory query failed'); console.log(JSON.stringify({ records: companyDirectorySnapshot.records.length, symbol: result.records[0].security.symbol }));"
  ], { cwd: process.cwd(), encoding: "utf8" });
  assert.deepEqual(JSON.parse(output), { records: 5830, symbol: "AAPL" });
});

test("snapshot import keeps name-only type claims unknown and separates delisted from inferred exclusions", () => {
  const nms = csv("NASDAQ", "XNAS", [
    row(["AAPL", "Apple Inc. Common Stock", "", "Technology", "Technology", "US", "https://apple.com", "", "", "", "XNAS", "Nasdaq Global Select", "false"]),
    row(["OLD", "Old Corp Common Stock", "", "Technology", "Technology", "US", "", "", "", "", "XNAS", "Nasdaq Global Select", "true"]),
    row(["UNIT", "Example Unit", "", "Technology", "Technology", "US", "", "", "", "", "XNAS", "Nasdaq Global Select", "false"]),
    row(["PFD", "Example Preferred Stock", "", "Technology", "Technology", "US", "", "", "", "", "XNAS", "Nasdaq Global Select", "false"]),
    row(["BOND", "Our Bond Inc.", "", "Financials", "Financials", "US", "", "", "", "", "XNAS", "Nasdaq Global Select", "false"]),
    row(["NOTE", "Example Senior Notes due 2030", "", "Financials", "Financials", "US", "", "", "", "", "XNAS", "Nasdaq Global Select", "false"]),
    row(["MYSTERY", "Example Holdings", "", "Technology", "Technology", "US", "", "", "", "", "XNAS", "Nasdaq Global Select", "false"])
  ]);
  const nyq = csv("NYSE", "XNYS", [
    row(["IBM", "International Business Machines Corporation Common Stock", "", "Technology", "Technology", "US", "", "", "", "", "XNYS", "New York Stock Exchange", "false"])
  ]);
  const ase = csv("NYSE_AMERICAN", "XASE", [
    row(["GMTL", "Guardian Metal Resources PLC ADS", "", "Materials", "Metals", "GB", "", "", "", "", "XASE", "NYSE American", "false"])
  ]);
  const snapshot = buildCompanyDirectorySnapshot([
    { file: "NMS", csv: nms },
    { file: "NGM", csv: csv("NASDAQ", "XNAS", [row(["NGM", "NGM Test Common Stock", "", "Technology", "Technology", "US", "", "", "", "", "XNAS", "Nasdaq Global Market", "false"])]) },
    { file: "NCM", csv: csv("NASDAQ", "XNAS", [row(["NCM", "NCM Test Common Stock", "", "Technology", "Technology", "US", "", "", "", "", "XNAS", "Nasdaq Capital Market", "false"])]) },
    { file: "NYQ", csv: nyq },
    { file: "ASE", csv: ase }
  ], "be6bd3fafeb3d1889112833ad3e72c6e8b7d44e2");

  assert.equal(snapshot.records.some((record) => record.security.symbol === "OLD"), false);
  assert.equal(snapshot.records.some((record) => record.security.symbol === "UNIT"), false);
  assert.equal(snapshot.records.some((record) => record.security.symbol === "PFD"), false);
  assert.equal(snapshot.records.some((record) => record.security.symbol === "NOTE"), false);
  assert.equal(snapshot.records.find((record) => record.security.symbol === "BOND")?.security.type, "unknown");
  assert.equal(snapshot.records.find((record) => record.security.symbol === "MYSTERY")?.security.type, "unknown");
  assert.equal(snapshot.records.find((record) => record.security.symbol === "AAPL")?.security.type, "unknown");
  assert.equal(snapshot.records.find((record) => record.security.symbol === "GMTL")?.security.type, "unknown");
  assert.equal(snapshot.records.find((record) => record.security.symbol === "AAPL")?.security.rawType, null);
  assert.equal(snapshot.records.find((record) => record.security.symbol === "AAPL")?.security.classificationBasis, "source_type_field_missing");
  assert.equal(snapshot.metadata.sourceFieldAudit.securityTypeColumns.length, 0);
  assert.equal(snapshot.metadata.exclusionAudit.sourceIdentified.delistedRecordCount, 1);
  assert.equal(snapshot.metadata.exclusionAudit.inferredByName.recordCount, 3);
  assert.equal(snapshot.metadata.exclusionAudit.inferredByName.byReason.unit, 1);
  assert.equal(snapshot.metadata.exclusionAudit.inferredByName.byReason.preferred, 1);
  assert.equal(snapshot.metadata.exclusionAudit.inferredByName.byReason.debt, 1);
});

test("structured source types classify records and structured ETF flags exclude explicitly", () => {
  const typedNms = [
    "symbol,name,instrument_type,is_etf,exchange,mic,delisted",
    "EQC,Issuer Name Class A,common_stock,false,NMS,XNAS,false",
    "EQF,Example Fund Corporation,common_stock,false,NMS,XNAS,false",
    "ADR1,Issuer Name,adr,false,NMS,XNAS,false",
    "ADR2,Issuer Name,American Depositary Shares,false,NMS,XNAS,false",
    "FUND1,Generic Listing,etf,true,NMS,XNAS,false",
    "MIXED,Example Fund Class A Common Shares,,false,NMS,XNAS,false"
  ].join("\n");
  const snapshot = buildCompanyDirectorySnapshot([
    { file: "NMS", csv: typedNms },
    { file: "NGM", csv: csv("NASDAQ", "XNAS", [row(["NGM", "NGM Test Common Stock", "", "Technology", "Technology", "US", "", "", "", "", "XNAS", "Nasdaq Global Market", "false"])]) },
    { file: "NCM", csv: csv("NASDAQ", "XNAS", [row(["NCM", "NCM Test Common Stock", "", "Technology", "Technology", "US", "", "", "", "", "XNAS", "Nasdaq Capital Market", "false"])]) },
    { file: "NYQ", csv: csv("NYSE", "XNYS", [row(["NYQ", "NYSE Test", "", "Technology", "Technology", "US", "", "", "", "", "XNYS", "New York Stock Exchange", "false"])]) },
    { file: "ASE", csv: csv("NYSE_AMERICAN", "XASE", [row(["ASE", "American Test", "", "Technology", "Technology", "US", "", "", "", "", "XASE", "NYSE American", "false"])]) }
  ], "be6bd3fafeb3d1889112833ad3e72c6e8b7d44e2");

  assert.equal(snapshot.records.find((record) => record.security.symbol === "EQC")?.security.type, "common_stock");
  assert.equal(snapshot.records.find((record) => record.security.symbol === "EQF")?.security.type, "common_stock");
  assert.equal(snapshot.records.find((record) => record.security.symbol === "ADR1")?.security.type, "adr");
  assert.equal(snapshot.records.find((record) => record.security.symbol === "ADR2")?.security.type, "adr");
  assert.equal(snapshot.records.find((record) => record.security.symbol === "EQC")?.security.rawType, "common_stock");
  assert.equal(snapshot.records.find((record) => record.security.symbol === "EQC")?.security.classificationBasis, "source_field:instrument_type");
  assert.equal(snapshot.records.find((record) => record.security.symbol === "NGM")?.security.type, "unknown");
  assert.equal(snapshot.records.some((record) => record.security.symbol === "FUND1"), false);
  assert.equal(snapshot.metadata.exclusionAudit.sourceIdentified.activeInstrumentRecordCount, 1);
  assert.equal(snapshot.metadata.exclusionAudit.sourceIdentified.byReason.etf, 1);
  assert.equal(snapshot.metadata.exclusionAudit.inferredByName.recordCount, 1);
  assert.equal(snapshot.metadata.exclusionAudit.inferredByName.possibleEquityRecordCount, 1);
  assert.equal(snapshot.metadata.exclusionAudit.inferredByName.possibleMultipleClassRecordCount, 1);
  assert.equal(snapshot.metadata.sourceFieldAudit.listingStatusColumn, "delisted");
  assert.equal(snapshot.metadata.sourceFieldAudit.exchangeColumn, "exchange");
  assert.equal(snapshot.metadata.sourceFieldAudit.micColumn, "mic");
  assert.equal(snapshot.metadata.sourceFieldAudit.etfFundIdentifierColumns.includes("is_etf"), true);
});

test("search ranks exact symbol before prefix and name matches and returns stable pagination", () => {
  const records = companyDirectorySnapshot.records;
  const query = parseCompanyDirectoryQuery({ q: "AAPL", page: "1", pageSize: "25" });
  const response = searchCompanyDirectory(records, companyDirectorySnapshot.metadata, query);
  assert.equal(response.records[0]?.security.symbol, "AAPL");
  assert.ok(response.resultCount >= 1);

  const firstPage = searchCompanyDirectory(records, companyDirectorySnapshot.metadata, parseCompanyDirectoryQuery({ page: "1", pageSize: "25" }));
  const secondPage = searchCompanyDirectory(records, companyDirectorySnapshot.metadata, parseCompanyDirectoryQuery({ page: "2", pageSize: "25" }));
  assert.equal(firstPage.records.length, 25);
  assert.equal(secondPage.records.length, 25);
  assert.equal(firstPage.records[24].security.id, firstPage.records[24].security.id);
  assert.notEqual(firstPage.records[24].security.id, secondPage.records[0].security.id);
  const berkshireClassA = searchCompanyDirectory(records, companyDirectorySnapshot.metadata, parseCompanyDirectoryQuery({ q: "BRK.A" }));
  assert.equal(berkshireClassA.records[0]?.security.symbol, "BRK-A");
});

test("exchange and security type filters use server-side directory records", () => {
  const response = searchCompanyDirectory(
    companyDirectorySnapshot.records,
    companyDirectorySnapshot.metadata,
    parseCompanyDirectoryQuery({ exchange: "NYSE", type: "adr", page: "1", pageSize: "100" })
  );
  assert.equal(response.records.length, 0);
  const unclassified = searchCompanyDirectory(
    companyDirectorySnapshot.records,
    companyDirectorySnapshot.metadata,
    parseCompanyDirectoryQuery({ exchange: "NYSE", type: "unknown", page: "1", pageSize: "100" })
  );
  assert.ok(unclassified.records.length > 0);
  assert.ok(unclassified.records.every((record) => record.security.exchange === "NYSE" && record.security.type === "unknown"));
  assert.equal(searchCompanyDirectory(
    companyDirectorySnapshot.records,
    companyDirectorySnapshot.metadata,
    parseCompanyDirectoryQuery({ confirmedOnly: "true" })
  ).resultCount, 0);
});

test("invalid and oversized pagination parameters are rejected", () => {
  assert.throws(() => parseCompanyDirectoryQuery({ page: "0" }), /page/);
  assert.throws(() => parseCompanyDirectoryQuery({ pageSize: "101" }), /pageSize/);
  assert.throws(() => parseCompanyDirectoryQuery({ exchange: "OTC" }), /exchange/);
  assert.throws(() => parseCompanyDirectoryQuery({ q: "x".repeat(101) }), /100/);
  assert.throws(() => parseCompanyDirectoryQuery({ confirmedOnly: "yes" }), /confirmedOnly/);
});

test("company detail lookup keeps unknown classification and disambiguates exchange listings", () => {
  const result = findCompanySecurity("OBAI", "NASDAQ");
  assert.equal(result.error, null);
  if (result.error !== null) throw new Error("Expected the security detail lookup to succeed");
  assert.equal(result.record?.company.name, "Our Bond, Inc.");
  assert.equal(result.record?.security.type, "unknown");
  assert.equal(result.record?.security.rawType, null);
  assert.equal(findCompanySecurity("not valid").error, "invalid_symbol");
  const secondListing = {
    ...result.record,
    security: { ...result.record.security, exchange: "NYSE" as const }
  };
  assert.equal(findCompanySecurity("OBAI", null, [result.record, secondListing]).error, "ambiguous");
  assert.equal(findCompanySecurity("OBAI", "NASDAQ", [result.record, secondListing]).record?.security.exchange, "NASDAQ");
});

test("Yahoo punctuation mapping separates listing dots and preserves plain symbols", () => {
  assert.equal(yahooSymbolFor("BRK.B"), "BRK-B");
  assert.equal(yahooSymbolFor("CIG.C"), "CIG-C");
  assert.equal(yahooSymbolFor("AAPL"), "AAPL");
  assert.equal(yahooSymbolFor("BAD^"), null);
});

test("sync failure never replaces an existing valid snapshot", async () => {
  const tempPath = path.join(process.cwd(), "data/.company-directory-sync-failure-test.json");
  const previous = existsSync(tempPath) ? readFileSync(tempPath, "utf8") : null;
  const validSnapshot = JSON.stringify({ valid: "last-known-good" });
  writeFileSync(tempPath, validSnapshot);
  try {
    await assert.rejects(async () => syncCompanyDirectory({
      outputPath: tempPath,
      fetchImpl: (async () => ({ ok: false, status: 503, text: async () => "", json: async () => ({}) })) as unknown as typeof fetch
    }), /HTTP 503/);
    assert.equal(readFileSync(tempPath, "utf8"), validSnapshot);
  } finally {
    if (previous === null) rmSync(tempPath, { force: true });
    else writeFileSync(tempPath, previous);
  }
});
