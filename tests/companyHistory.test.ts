import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  allowCompanyHistoryRequest,
  clearCompanyHistoryRateLimit,
  getCompanyHistory
} from "../lib/companyHistory.js";
import { clearQuoteCache } from "../lib/stocksData.js";
import { findCompanySecurity } from "../lib/companyDirectory.js";

const T0 = Date.parse("2026-03-01T12:00:00.000Z");
const noSleep = async () => {};

function providerFetch(status = 200) {
  const urls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    const providerSymbol = decodeURIComponent(new URL(url).pathname.split("/").at(-1) ?? "");
    const body = {
      chart: {
        result: [{
          meta: {
            symbol: providerSymbol,
            regularMarketPrice: 103,
            chartPreviousClose: 100,
            currency: "USD",
            regularMarketTime: T0 / 1_000,
            exchangeTimezoneName: "America/New_York"
          },
          timestamp: [T0 / 1_000 - 86_400, T0 / 1_000],
          indicators: { quote: [{ close: [100, 103] }] }
        }]
      }
    };
    return {
      ok: status === 200,
      status,
      json: async () => body
    } as Response;
  }) as typeof fetch;
  return { fetchImpl, urls };
}

beforeEach(() => {
  clearQuoteCache();
  clearCompanyHistoryRateLimit();
});

test("company history resolves the directory provider mapping and requested sampling interval", async () => {
  const provider = providerFetch();
  const result = await getCompanyHistory("AAPL", "1d", null, {
    fetchImpl: provider.fetchImpl,
    sleep: noSleep,
    now: () => T0
  });
  assert.equal("status" in result, false);
  if ("status" in result) return;
  assert.equal(result.quote.symbol, "AAPL");
  assert.equal(result.quote.companyName, "Apple Inc.");
  assert.equal(result.quote.currency, "USD");
  assert.equal(result.quote.history.length, 2);
  const request = new URL(provider.urls[0]);
  assert.equal(request.hostname, "query1.finance.yahoo.com");
  assert.equal(request.pathname, "/v8/finance/chart/AAPL");
  assert.equal(request.searchParams.get("range"), "1d");
  assert.equal(request.searchParams.get("interval"), "5m");
});

test("directory tickers stay bound to the exact provider security including share classes", async () => {
  for (const [input, expected] of [
    ["TSM", "TSM"],
    ["GOOG", "GOOG"],
    ["GOOGL", "GOOGL"],
    ["BRK.A", "BRK-A"],
    ["BRK.B", "BRK-B"]
  ]) {
    const provider = providerFetch();
    const result = await getCompanyHistory(input, "1y", null, {
      fetchImpl: provider.fetchImpl,
      sleep: noSleep,
      now: () => T0
    });
    assert.equal("status" in result, false, input);
    if ("status" in result) continue;
    assert.equal(result.quote.symbol, expected);
    assert.equal(new URL(provider.urls[0]).pathname.split("/").at(-1), expected);
    assert.equal(new URL(provider.urls[0]).searchParams.get("interval"), "1d");
  }
  assert.equal(findCompanySecurity("BRK.A").record?.security.symbol, "BRK-A");
  assert.equal(findCompanySecurity("BRK.B").record?.security.symbol, "BRK-B");
});

test("invalid and absent directory symbols do not query the provider", async () => {
  const provider = providerFetch();
  const invalid = await getCompanyHistory("../AAPL", "1y", null, { fetchImpl: provider.fetchImpl });
  const unknown = await getCompanyHistory("NOTAREALSECURITY", "1y", null, { fetchImpl: provider.fetchImpl });
  assert.equal("status" in invalid && invalid.status, 400);
  assert.equal("status" in unknown && unknown.status, 404);
  assert.equal(provider.urls.length, 0);
});

test("a provider 404 is a quote availability failure, not a missing company", async () => {
  const result = await getCompanyHistory("AAPL", "1y", null, {
    fetchImpl: providerFetch(404).fetchImpl,
    sleep: noSleep,
    now: () => T0
  });
  assert.equal("status" in result, false);
  if ("status" in result) return;
  assert.equal(result.quote.status, "unavailable");
  assert.match(result.quote.unavailableReason ?? "", /行情來源/);
});

test("history rate limit is bounded by client and fixed window", () => {
  for (let request = 0; request < 30; request += 1) {
    assert.equal(allowCompanyHistoryRequest("client-a", T0), true);
  }
  assert.equal(allowCompanyHistoryRequest("client-a", T0), false);
  assert.equal(allowCompanyHistoryRequest("client-b", T0), true);
  assert.equal(allowCompanyHistoryRequest("client-a", T0 + 60_000), true);
});
