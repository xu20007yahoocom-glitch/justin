import { readFile } from "node:fs/promises";
import type { CompanyDirectorySnapshot } from "../src/types.js";
import { syncCompanyDirectory } from "../lib/companyDirectorySync.js";

try {
  const snapshotPath = new URL("../data/company-directory.json", import.meta.url);
  let previous: CompanyDirectorySnapshot | null = null;
  try {
    previous = JSON.parse(await readFile(snapshotPath, "utf8")) as CompanyDirectorySnapshot;
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }

  const snapshot = await syncCompanyDirectory();
  const previousTypes = previous?.metadata.securityTypeCounts ?? null;
  const currentTypes = snapshot.metadata.securityTypeCounts;
  const currentById = new Map(snapshot.records.map((record) => [record.security.id, record]));
  const previousById = new Map((previous?.records ?? []).map((record) => [record.security.id, record]));
  const addedRecordSamples = snapshot.records
    .filter((record) => !previousById.has(record.security.id))
    .slice(0, 10)
    .map((record) => ({
      symbol: record.security.symbol,
      name: record.company.name,
      exchange: record.security.exchange,
      type: record.security.type,
      classificationBasis: record.security.classificationBasis
    }));
  const removedRecordSamples = (previous?.records ?? [])
    .filter((record) => !currentById.has(record.security.id))
    .slice(0, 10)
    .map((record) => ({ symbol: record.security.symbol, name: record.company.name, exchange: record.security.exchange }));
  const reclassifiedSamples = (previous?.records ?? [])
    .filter((record) => record.security.type !== "unknown")
    .flatMap((record) => {
      const current = currentById.get(record.security.id);
      return current && current.security.type !== record.security.type
        ? [{ symbol: record.security.symbol, name: record.company.name, before: record.security.type, after: current.security.type }]
        : [];
    })
    .slice(0, 10);
  console.log(JSON.stringify({
    countsBeforeAndAfter: {
      recordsBefore: previous?.metadata.recordCount ?? null,
      recordsAfter: snapshot.metadata.recordCount,
      recordCountChange: previous ? snapshot.metadata.recordCount - previous.metadata.recordCount : null,
      securityTypesBefore: previousTypes,
      securityTypesAfter: currentTypes
    },
    recordChangeSamples: { added: addedRecordSamples, removed: removedRecordSamples },
    classificationChanges: reclassifiedSamples,
    sourceFieldAudit: snapshot.metadata.sourceFieldAudit,
    exclusionAudit: snapshot.metadata.exclusionAudit
  }, null, 2));
} catch (error) {
  console.error("Company directory sync failed:", error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
}
