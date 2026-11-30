import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  STALE_MAX_AGE_MS,
  clearQuoteCache,
  fetchStockFromYahoo,
  normalizeRange,
  parseYahooChart,
  QuoteFetchError,
  unavailableQuote
} from "../lib/stocksData.js";

const DAY = 86_400;
const T0 = Date.parse("2023-11-14T22:13:20.000Z");

function chartPayload(opts: {
  meta?: Record<string, unknown>;
  timestamps?: number[];
  closes?: (number | null)[];
}) {
  return {
    chart: {
      result: [
        {
          meta: opts.meta ?? {},
          timestamp: opts.timestamps ?? [],
          indicators: { quote: [{ close: opts.closes ?? [] }] }
        }
      ]
    }
  };
}

function responseFetch(response: { ok: boolean; status: number; body: unknown }) {
  let calls = 0;
  const impl = (async () => {
    calls += 1;
    return {
      ok: response.ok,
      status: response.status,
      json: async () => response.body
    } as Response;
  }) as typeof fetch;
  return { impl, calls: () => calls };
}

function throwingFetch() {
  let calls = 0;
  const impl = (async () => {
    calls += 1;
    throw new Error("network down");
  }) as typeof fetch;
  return { impl, calls: () => calls };
}

const noSleep = async () => {};
beforeEach(() => clearQuoteCache());

test("normal quote keeps market and fetch timestamps distinct", async () => {
  const payload = chartPayload({
    meta: {
      regularMarketPrice: 105,
      chartPreviousClose: 100,
      regularMarketTime: 1_699_999_900,
      currency: "USD",
      exchangeTimezoneName: "America/New_York",
      regularMarketOpen: 101,
      regularMarketDayHigh: 106,
      regularMarketDayLow: 99.5,
      regularMarketVolume: 12_345
    },
    timestamps: [1_700_000_000, 1_700_000_300],
    closes: [101, 105]
  });
  const f = responseFetch({ ok: true, status: 200, body: payload });
  const quote = await fetchStockFromYahoo("UGI", "1d", { fetchImpl: f.impl, sleep: noSleep, now: () => T0 });
  assert.equal(quote.status, "ok");
  assert.equal(quote.price, 105);
  assert.equal(quote.change, 5);
  assert.equal(quote.changePercent, 5);
  assert.equal(quote.marketTime, new Date(1_699_999_900 * 1_000).toISOString());
  assert.equal(quote.fetchedAt, new Date(T0).toISOString());
  assert.equal(quote.lastSuccessAt, new Date(T0).toISOString());
  assert.notEqual(quote.marketTime, quote.fetchedAt);
  assert.equal(quote.history[0].timestamp, 1_700_000_000);
  assert.equal(quote.source, "Yahoo Finance");
});

test("failure without cache returns unavailable with null numeric fields", async () => {
  const quote = await fetchStockFromYahoo("UGI", "1mo", {
    fetchImpl: responseFetch({ ok: false, status: 500, body: {} }).impl,
    sleep: noSleep,
    now: () => T0
  });
  assert.equal(quote.status, "unavailable");
  for (const key of ["price", "change", "changePercent", "previousClose", "rangeChange", "rangeChangePercent", "open", "high", "low", "volume"] as const) {
    assert.equal(quote[key], null, key);
  }
  assert.equal(quote.marketTime, null);
  assert.equal(quote.lastSuccessAt, null);
  assert.deepEqual(quote.history, []);
});

test("failure with fresh cache returns stale values without changing last success time", async () => {
  const payload = chartPayload({ meta: { regularMarketPrice: 50, chartPreviousClose: 49 }, timestamps: [1_700_000_000], closes: [50] });
  const first = await fetchStockFromYahoo("LNG", "1d", {
    fetchImpl: responseFetch({ ok: true, status: 200, body: payload }).impl,
    sleep: noSleep,
    now: () => T0
  });
  const later = T0 + 60_000;
  const second = await fetchStockFromYahoo("LNG", "1d", {
    fetchImpl: responseFetch({ ok: false, status: 503, body: {} }).impl,
    sleep: noSleep,
    now: () => later + 1
  });
  assert.equal(second.status, "stale");
  assert.equal(second.price, 50);
  assert.equal(second.lastSuccessAt, first.lastSuccessAt);
  assert.equal(second.fetchedAt, new Date(later + 1).toISOString());
});

test("quote cache distinguishes security identity and range while reusing matching requests", async () => {
  const provider = responseFetch({
    ok: true,
    status: 200,
    body: chartPayload({
      meta: { symbol: "AAPL", regularMarketPrice: 10, currency: "USD" },
      timestamps: [T0 / 1_000],
      closes: [10]
    })
  });
  const deps = { fetchImpl: provider.impl, sleep: noSleep, now: () => T0 };
  await fetchStockFromYahoo("AAPL", "1d", { ...deps, securityId: "security-a" });
  await fetchStockFromYahoo("AAPL", "1d", { ...deps, securityId: "security-a" });
  await fetchStockFromYahoo("AAPL", "5d", { ...deps, securityId: "security-a" });
  await fetchStockFromYahoo("AAPL", "1d", { ...deps, securityId: "security-b" });
  assert.equal(provider.calls(), 3);
});

test("expired cache is unavailable", async () => {
  const payload = chartPayload({ meta: { regularMarketPrice: 10, chartPreviousClose: 9 }, timestamps: [1_700_000_000], closes: [10] });
  await fetchStockFromYahoo("DXCM", "1d", {
    fetchImpl: responseFetch({ ok: true, status: 200, body: payload }).impl,
    sleep: noSleep,
    now: () => T0
  });
  const quote = await fetchStockFromYahoo("DXCM", "1d", {
    fetchImpl: throwingFetch().impl,
    sleep: noSleep,
    now: () => T0 + STALE_MAX_AGE_MS + 1_000
  });
  assert.equal(quote.status, "unavailable");
  assert.equal(quote.price, null);
});

test("missing metrics and closes stay null; genuine zero remains zero", () => {
  const missing = parseYahooChart("UGI", "1d", chartPayload({ meta: { regularMarketPrice: 10 }, timestamps: [T0 / 1_000], closes: [10] }), "fetched");
  assert.equal(missing.volume, null);
  assert.equal(missing.open, null);
  assert.equal(missing.high, null);
  assert.equal(missing.previousClose, null);
  assert.equal(missing.change, null);
  const zero = parseYahooChart(
    "UGI",
    "1d",
    chartPayload({ meta: { regularMarketPrice: 0, chartPreviousClose: 2, regularMarketVolume: 0, regularMarketOpen: 0 }, timestamps: [T0 / 1_000], closes: [0] }),
    "fetched"
  );
  assert.equal(zero.price, 0);
  assert.equal(zero.volume, 0);
  assert.equal(zero.open, 0);
  assert.equal(zero.change, -2);
});

test("no usable price is unavailable rather than fabricated", async () => {
  const quote = await fetchStockFromYahoo("UGI", "1d", {
    fetchImpl: responseFetch({ ok: true, status: 200, body: chartPayload({}) }).impl,
    sleep: noSleep,
    now: () => T0
  });
  assert.equal(quote.status, "unavailable");
  assert.equal(quote.price, null);
});

test("null closes are skipped without filling history", () => {
  const quote = parseYahooChart(
    "UGI",
    "1mo",
    chartPayload({ meta: { regularMarketPrice: 3 }, timestamps: [T0 / 1_000, T0 / 1_000 + DAY, T0 / 1_000 + 2 * DAY], closes: [1, null, 3] }),
    "fetched"
  );
  assert.deepEqual(quote.history.map((point) => point.price), [1, 3]);
});

test("history points are sorted, duplicate timestamps are deduplicated, and split adjustment is explicit", () => {
  const quote = parseYahooChart(
    "AAPL",
    "1mo",
    chartPayload({
      meta: { symbol: "AAPL", regularMarketPrice: 12, currency: "USD" },
      timestamps: [3, 1, 2, 1],
      closes: [30, 10, null, 11]
    }),
    "fetched"
  );
  assert.deepEqual(quote.history, [
    { timestamp: 1, price: 11 },
    { timestamp: 3, price: 30 }
  ]);
  assert.equal(quote.priceAdjustment, "split_adjusted_not_dividend_adjusted");
});

test("provider symbol mismatch cannot return a different security's history", () => {
  assert.throws(
    () => parseYahooChart("GOOG", "1y", chartPayload({ meta: { symbol: "GOOGL", regularMarketPrice: 1 } }), "fetched"),
    (error) => error instanceof QuoteFetchError && error.code === "symbol_mismatch"
  );
});

test("previous close uses daily session bars across a weekend/holiday gap", () => {
  const friday = Date.parse("2024-11-29T21:00:00.000Z") / 1_000;
  const monday = Date.parse("2024-12-02T21:00:00.000Z") / 1_000;
  const tuesday = Date.parse("2024-12-03T21:00:00.000Z") / 1_000;
  const quote = parseYahooChart(
    "UGI",
    "1mo",
    chartPayload({
      meta: { regularMarketPrice: 104, regularMarketTime: tuesday, gmtoffset: -18_000, chartPreviousClose: 1 },
      timestamps: [friday, monday, tuesday],
      closes: [100, 102, 103]
    }),
    "fetched"
  );
  assert.equal(quote.previousClose, 102);
  assert.equal(quote.change, 2);
  assert.equal(quote.rangeChange, 4);
  assert.equal(quote.rangeChangePercent, 4);
});

test("previous close is null when a close is missing or samples are intraday", () => {
  const latest = Date.parse("2024-12-03T21:00:00.000Z") / 1_000;
  const missingPrior = parseYahooChart(
    "UGI",
    "1mo",
    chartPayload({
      meta: { regularMarketPrice: 10, regularMarketTime: latest, chartPreviousClose: 9 },
      timestamps: [latest - DAY],
      closes: [null]
    }),
    "fetched"
  );
  assert.equal(missingPrior.previousClose, null);
  const oneSession = parseYahooChart(
    "UGI",
    "1mo",
    chartPayload({
      meta: { regularMarketPrice: 10, regularMarketTime: latest, chartPreviousClose: 9 },
      timestamps: [latest],
      closes: [10]
    }),
    "fetched"
  );
  assert.equal(oneSession.previousClose, null);
  assert.equal(oneSession.change, null);

  const intraday = parseYahooChart(
    "UGI",
    "5d",
    chartPayload({ meta: { regularMarketPrice: 10 }, timestamps: [latest - DAY, latest], closes: [9, 10] }),
    "fetched"
  );
  assert.equal(intraday.previousClose, null);
  assert.equal(intraday.change, null);
});

test("HTTP and network retries are bounded; invalid symbols and ranges never make requests", async () => {
  const failed = responseFetch({ ok: false, status: 500, body: {} });
  await fetchStockFromYahoo("UGI", "1d", { fetchImpl: failed.impl, sleep: noSleep, now: () => T0 });
  assert.equal(failed.calls(), 3);

  const network = throwingFetch();
  await fetchStockFromYahoo("UGI", "1d", { fetchImpl: network.impl, sleep: noSleep, now: () => T0 });
  assert.equal(network.calls(), 3);

  const notFound = responseFetch({ ok: false, status: 404, body: {} });
  const missing = await fetchStockFromYahoo("UGI", "1d", {
    fetchImpl: notFound.impl,
    sleep: noSleep,
    now: () => T0
  });
  assert.equal(notFound.calls(), 1);
  assert.equal(missing.status, "unavailable");

  const ok = responseFetch({ ok: true, status: 200, body: chartPayload({}) });
  await fetchStockFromYahoo("../invalid", "1d", { fetchImpl: ok.impl, sleep: noSleep, now: () => T0 });
  await fetchStockFromYahoo("UGI", "10y", { fetchImpl: ok.impl, sleep: noSleep, now: () => T0 });
  assert.equal(ok.calls(), 0);
  assert.equal(normalizeRange("1m")?.canonical, "1mo");
  assert.equal(normalizeRange("10y"), null);
});

test("unavailableQuote contains no quote values", () => {
  const quote = unavailableQuote("UGI", "1d", "fetched", "unavailable");
  assert.equal(quote.price, null);
  assert.equal(quote.volume, null);
  assert.equal(quote.priceAdjustment, "unknown");
  assert.deepEqual(quote.history, []);
});
