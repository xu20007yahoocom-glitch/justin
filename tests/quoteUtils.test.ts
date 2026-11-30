import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MISSING,
  STOP_LOSS_MAX_QUOTE_AGE_MS,
  buildComparisonRows,
  direction,
  formatPercent,
  formatPrice,
  formatChartTime,
  formatCurrencyPrice,
  formatSigned,
  formatVolume,
  historyCoverageMessage,
  hasPrice,
  isLivePrice,
  normalizeQuote,
  normalizeQuotes
} from "../src/quoteUtils.js";
import type { StockQuote } from "../src/types.js";
import { unavailableQuote } from "../lib/stocksData.js";

function liveQuote(overrides: Partial<StockQuote> = {}): StockQuote {
  return {
    ...unavailableQuote("UGI", "1d", "2026-01-01T10:00:00.000Z", "not available"),
    status: "ok",
    price: 10,
    marketTime: "2026-01-01T10:00:00.000Z",
    history: [{ timestamp: 1, price: 10 }],
    ...overrides
  };
}

test("normalization preserves null versus zero and rejects non-finite numeric fields", () => {
  const quote = normalizeQuote({
    symbol: "UGI",
    status: "ok",
    price: 0,
    volume: 0,
    open: Number.NaN,
    high: Number.POSITIVE_INFINITY,
    change: null
  });
  assert.ok(quote);
  assert.equal(quote.price, 0);
  assert.equal(quote.volume, 0);
  assert.equal(quote.open, null);
  assert.equal(quote.high, null);
  assert.equal(quote.change, null);
  assert.equal(formatPrice(0), "$0.00");
  assert.equal(formatPercent(null), MISSING);
  assert.equal(formatPercent(0), "0.00%");
  assert.equal(formatSigned(null), MISSING);
  assert.equal(formatSigned(0), "0.00");
  assert.equal(formatVolume(null), MISSING);
  assert.equal(formatVolume(0), "0");
  assert.equal(direction(0), "flat");
  assert.equal(direction(null), "unknown");
});

test("malformed history points are dropped rather than coerced to prices", () => {
  const quote = normalizeQuote({
    symbol: "UGI",
    status: "ok",
    price: 3,
    history: [
      { timestamp: 1, price: 2 },
      { timestamp: "invalid", price: 3 },
      { timestamp: 3, price: Number.POSITIVE_INFINITY },
      null
    ]
  });
  assert.ok(quote);
  assert.deepEqual(quote.history, [{ timestamp: 1, price: 2 }]);
});

test("normalized history is sorted and deduplicated; currency formatting keeps denomination", () => {
  const quote = normalizeQuote({
    symbol: "AAPL",
    status: "ok",
    price: 12,
    currency: "USD",
    history: [
      { timestamp: 3, price: 30 },
      { timestamp: 1, price: 10 },
      { timestamp: 1, price: 11 }
    ]
  });
  assert.ok(quote);
  assert.deepEqual(quote.history, [{ timestamp: 1, price: 11 }, { timestamp: 3, price: 30 }]);
  assert.equal(formatCurrencyPrice(12, "USD"), "$12.00");
  assert.equal(formatCurrencyPrice(12, null), "12.00");
});

test("history coverage reports empty, single-point, and shorter-than-one-year data distinctly", () => {
  assert.match(historyCoverageMessage(liveQuote({ status: "unavailable", history: [] }), "1y") ?? "", /資料不可用/);
  assert.match(historyCoverageMessage(liveQuote({ history: [] }), "1y") ?? "", /没有返回此区间/);
  assert.match(historyCoverageMessage(liveQuote({ history: [{ timestamp: 1, price: 10 }] }), "1y") ?? "", /1 个有效数据点/);
  assert.match(historyCoverageMessage(liveQuote({
    range: "1y",
    history: [{ timestamp: 1, price: 10 }, { timestamp: 1 + 200 * 86_400, price: 12 }]
  }), "1y") ?? "", /不足一年/);
});

test("invalid status or missing/non-finite price makes all quote values unavailable", () => {
  for (const raw of [
    { symbol: "UGI", status: "unknown", price: 10, change: 2, history: [{ timestamp: 1, price: 10 }] },
    { symbol: "UGI", status: "ok", change: 2, high: 12, history: [{ timestamp: 1, price: 10 }] },
    { symbol: "UGI", status: "ok", price: Number.POSITIVE_INFINITY, change: 2 }
  ]) {
    const quote = normalizeQuote(raw);
    assert.ok(quote);
    assert.equal(quote.status, "unavailable");
    for (const key of ["price", "change", "changePercent", "previousClose", "rangeChange", "rangeChangePercent", "open", "high", "low", "volume"] as const) {
      assert.equal(quote[key], null, key);
    }
    assert.deepEqual(quote.history, []);
    assert.equal(hasPrice(quote), false);
  }
});

test("unavailable payload cannot retain numbers or make old history look current", () => {
  const quote = normalizeQuote({
    symbol: "UGI",
    status: "unavailable",
    price: 22,
    change: 1,
    volume: 50,
    history: [{ timestamp: 1, price: 21 }]
  });
  assert.ok(quote);
  assert.equal(quote.price, null);
  assert.equal(quote.change, null);
  assert.equal(quote.volume, null);
  assert.deepEqual(quote.history, []);
});

test("stale quote remains displayable but cannot trigger automated actions", () => {
  const stale = liveQuote({ status: "stale", lastSuccessAt: "2026-01-01T10:00:00.000Z" });
  assert.equal(hasPrice(stale), true);
  assert.equal(isLivePrice(stale, Date.parse("2026-01-01T10:01:00.000Z")), false);
});

test("live price automation requires a valid, recent, non-future market time", () => {
  const now = Date.parse("2026-01-01T10:05:00.000Z");
  assert.equal(isLivePrice(liveQuote(), now), true);
  assert.equal(
    isLivePrice(liveQuote({ marketTime: new Date(now - STOP_LOSS_MAX_QUOTE_AGE_MS - 1).toISOString() }), now),
    false
  );
  assert.equal(isLivePrice(liveQuote({ marketTime: null }), now), false);
  assert.equal(isLivePrice(liveQuote({ marketTime: "not-a-date" }), now), false);
  assert.equal(isLivePrice(liveQuote({ marketTime: new Date(now + 1).toISOString() }), now), false);
});

test("legacy quote format is rejected instead of coercing its price into a live value", () => {
  const quote = normalizeQuote({
    symbol: "UGI",
    price: 20,
    change: 1,
    lastUpdated: "10:00",
    history: [{ date: "01/01", price: 19 }]
  });
  assert.ok(quote);
  assert.equal(quote.status, "unavailable");
  assert.equal(quote.price, null);
  assert.equal(quote.change, null);
  assert.deepEqual(quote.history, []);
  assert.deepEqual(normalizeQuotes([{ symbol: "UGI" }, null]).length, 1);
});

test("comparison rows align quote history by timestamp without filling gaps", () => {
  const a = liveQuote({ history: [{ timestamp: 1, price: 100 }, { timestamp: 2, price: 110 }] });
  const b = liveQuote({ symbol: "LNG", history: [{ timestamp: 2, price: 50 }, { timestamp: 3, price: 60 }] });
  const noHistory = liveQuote({ symbol: "DXCM", history: [] });
  const zeroBase = liveQuote({ symbol: "PTEN", history: [{ timestamp: 1, price: 0 }, { timestamp: 2, price: 5 }] });
  const { rows, symbols } = buildComparisonRows([a, b, noHistory, zeroBase]);
  assert.deepEqual(symbols, ["UGI", "LNG"]);
  assert.deepEqual(rows.map((row) => row.timestamp), [1, 2, 3]);
  assert.equal(rows[0].LNG, null);
  assert.equal(rows[2].UGI, null);
  assert.equal(rows[2].LNG, 20);
  assert.equal(rows.every((row) => row.DXCM === undefined && row.PTEN === undefined), true);
});

test("chart time uses the exchange timezone and tolerates invalid timezone names", () => {
  const timestamp = Date.UTC(2023, 10, 14, 15, 0) / 1_000;
  assert.match(formatChartTime(timestamp, "1d", "America/New_York"), /10:00/);
  assert.equal(typeof formatChartTime(timestamp, "1mo", "Not/AZone"), "string");
});
