import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  applyCorsHeaders,
  buildCorsHeaders,
  isTrustedRequestOrigin,
  resolveTrustedCorsOrigin,
} from "@/lib/cors";

function makeReq(url: string, headers: Record<string, string> = {}) {
  return new NextRequest(url, { headers });
}

describe("CORS origin allowlist", () => {
  const originalAllowed = process.env.ALLOWED_ORIGINS;
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

  afterEach(() => {
    if (originalAllowed === undefined) {
      delete process.env.ALLOWED_ORIGINS;
    } else {
      process.env.ALLOWED_ORIGINS = originalAllowed;
    }
    if (originalSiteUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
    }
  });

  it("allows same-origin requests matching Host", () => {
    const req = makeReq("https://mockroom.example/api/pdf/ocr", {
      host: "mockroom.example",
      "x-forwarded-proto": "https",
      origin: "https://mockroom.example",
    });

    expect(resolveTrustedCorsOrigin(req)).toBe("https://mockroom.example");
    expect(isTrustedRequestOrigin(req)).toBe(true);
    expect(buildCorsHeaders(req)).toEqual({
      Vary: "Origin",
      "Access-Control-Allow-Origin": "https://mockroom.example",
    });
  });

  it("allows requests without an Origin header without emitting CORS allow-origin", () => {
    const req = makeReq("https://mockroom.example/practice", {
      host: "mockroom.example",
    });

    expect(resolveTrustedCorsOrigin(req)).toBeNull();
    expect(isTrustedRequestOrigin(req)).toBe(true);
    expect(buildCorsHeaders(req)).toEqual({ Vary: "Origin" });
  });

  it("blocks untrusted origins and never allows wildcard *", () => {
    process.env.ALLOWED_ORIGINS = "*, https://trusted.example";
    const evilReq = makeReq("https://mockroom.example/api/pdf/ocr", {
      host: "mockroom.example",
      origin: "https://evil.example",
    });

    expect(resolveTrustedCorsOrigin(evilReq)).toBeNull();
    expect(isTrustedRequestOrigin(evilReq)).toBe(false);

    const headers = new Headers({ "Access-Control-Allow-Origin": "*" });
    applyCorsHeaders(headers, null);
    expect(headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(headers.get("Vary")).toBe("Origin");
  });

  it("allows explicitly configured trusted origins from ALLOWED_ORIGINS", () => {
    process.env.ALLOWED_ORIGINS = "https://trusted.example, https://preview.example/";
    const req = makeReq("https://mockroom.example/api/pdf/ocr", {
      host: "mockroom.example",
      origin: "https://preview.example",
    });

    expect(resolveTrustedCorsOrigin(req)).toBe("https://preview.example");
    expect(isTrustedRequestOrigin(req)).toBe(true);
  });
});
