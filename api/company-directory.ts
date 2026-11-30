import type { VercelRequest, VercelResponse } from "@vercel/node";
import {
  CompanyDirectoryQueryError,
  companyDirectorySnapshot,
  parseCompanyDirectoryQuery,
  searchCompanyDirectory
} from "../lib/companyDirectory.js";

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } });
    return;
  }
  try {
    const query = parseCompanyDirectoryQuery(req.query);
    const response = searchCompanyDirectory(companyDirectorySnapshot.records, companyDirectorySnapshot.metadata, query);
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=900");
    res.status(200).json(response);
  } catch (error) {
    if (error instanceof CompanyDirectoryQueryError) {
      res.setHeader("Cache-Control", "no-store");
      res.status(400).json({ error: { code: "INVALID_DIRECTORY_QUERY", message: error.message } });
      return;
    }
    console.error("/api/company-directory failed:", error instanceof Error ? error.message : "unknown error");
    res.setHeader("Cache-Control", "no-store");
    res.status(500).json({ error: { code: "DIRECTORY_UNAVAILABLE", message: "Company directory is unavailable." } });
  }
}
