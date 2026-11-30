import { test } from "node:test";
import assert from "node:assert/strict";
import { formatQuoteLine } from "../lib/quoteMessage.js";
import { unavailableQuote } from "../lib/stocksData.js";

test("notification text never renders unavailable values as prices", () => {
  const line = formatQuoteLine(unavailableQuote("UGI", "1d", "now", "upstream unavailable"));
  assert.match(line, /資料不可用/);
  assert.match(line, /—/);
  assert.doesNotMatch(line, /\$0|NaN/);
});

test("zero changes and stale quotes are represented without false direction", () => {
  const base = {
    ...unavailableQuote("UGI", "1d", "now", "none"),
    status: "ok" as const,
    price: 10,
    changePercent: 0
  };
  assert.match(formatQuoteLine({ ...base, changePercent: null }), /漲跌 —/);
  assert.match(formatQuoteLine(base), /0\.00%/);
  assert.doesNotMatch(formatQuoteLine(base), /🔺|🔻/);
  const lastSuccessAt = "2026-01-01T00:00:00.000Z";
  assert.match(
    formatQuoteLine({ ...base, status: "stale", lastSuccessAt }),
    /舊資料/
  );
  assert.match(
    formatQuoteLine({ ...base, status: "stale", lastSuccessAt }),
    new RegExp(lastSuccessAt)
  );
});
