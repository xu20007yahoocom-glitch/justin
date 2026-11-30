import type { CompanyDirectorySearchResponse } from "./types.js";

function isJsonResponse(response: Response): boolean {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  return contentType.includes("application/json") || contentType.includes("+json");
}

function errorMessage(body: unknown): string | null {
  if (typeof body !== "object" || body === null || !("error" in body)) return null;
  const error = body.error;
  if (typeof error !== "object" || error === null || !("message" in error)) return null;
  return typeof error.message === "string" && error.message.trim() ? error.message : null;
}

export async function readCompanyDirectoryResponse(
  response: Response
): Promise<CompanyDirectorySearchResponse> {
  if (!response.ok) {
    let message: string | null = null;
    if (isJsonResponse(response)) {
      try {
        message = errorMessage(await response.json());
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
    throw new Error(message
      ? `目录加载失败：${message}`
      : `目录加载失败（HTTP ${response.status}），请重试。`);
  }

  if (!isJsonResponse(response)) {
    throw new Error("目录加载失败：服务器响应格式无效，请重试。");
  }

  try {
    return await response.json() as CompanyDirectorySearchResponse;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error("目录加载失败：服务器返回了无效 JSON，请重试。");
    }
    throw error;
  }
}
