import { test } from "node:test";
import assert from "node:assert/strict";
import { readCompanyDirectoryResponse } from "../src/companyDirectoryResponse.js";

test("directory client reports non-JSON server errors without exposing parser errors or HTML", async () => {
  const response = new Response("A server error occurred. <html>internal details</html>", {
    status: 500,
    headers: { "content-type": "text/html" }
  });

  await assert.rejects(readCompanyDirectoryResponse(response), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /目录加载失败/);
    assert.match(error.message, /HTTP 500/);
    assert.match(error.message, /请重试/);
    assert.doesNotMatch(error.message, /Unexpected token|A server error|internal details/);
    return true;
  });
});

test("directory client uses a structured JSON error message for failed responses", async () => {
  const response = new Response(JSON.stringify({
    error: { code: "DIRECTORY_UNAVAILABLE", message: "Company directory is unavailable." }
  }), {
    status: 503,
    headers: { "content-type": "application/json; charset=utf-8" }
  });

  await assert.rejects(readCompanyDirectoryResponse(response), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message, "目录加载失败：Company directory is unavailable.");
    return true;
  });
});

test("directory client rejects a non-JSON successful response with a readable error", async () => {
  const response = new Response("<html>not JSON</html>", {
    status: 200,
    headers: { "content-type": "text/html" }
  });

  await assert.rejects(readCompanyDirectoryResponse(response), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /目录加载失败：服务器响应格式无效/);
    return true;
  });
});
