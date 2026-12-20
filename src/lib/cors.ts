import type { NextRequest } from "next/server";

function parseOrigin(raw?: string | null): string | null {
  const trimmed = raw?.trim().replace(/^["']|["']$/g, "");
  if (!trimmed || trimmed === "*") return null;

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (!parsed.hostname || !/^https?:$/.test(parsed.protocol)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function firstHeaderValue(value: string | null): string | null {
  const first = value?.split(",")[0]?.trim();
  return first || null;
}

function getRequestOrigin(req: NextRequest): string | null {
  const host = firstHeaderValue(req.headers.get("x-forwarded-host")) ?? firstHeaderValue(req.headers.get("host"));
  if (!host) return null;

  const rawProto = firstHeaderValue(req.headers.get("x-forwarded-proto"));
  const fallbackProto = req.nextUrl.protocol === "https:" ? "https" : "http";
  const proto = rawProto === "https" || rawProto === "http" ? rawProto : fallbackProto;

  return parseOrigin(`${proto}://${host}`);
}

export function getTrustedOrigins(req: NextRequest): Set<string> {
  const origins = new Set<string>();

  const requestOrigin = getRequestOrigin(req);
  if (requestOrigin) {
    origins.add(requestOrigin);
  }

  for (const envValue of [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_URL,
    process.env.APP_URL,
  ]) {
    const parsed = parseOrigin(envValue);
    if (parsed) origins.add(parsed);
  }

  const configured = process.env.ALLOWED_ORIGINS;
  if (configured) {
    for (const entry of configured.split(",")) {
      const parsed = parseOrigin(entry);
      if (parsed) origins.add(parsed);
    }
  }

  return origins;
}

export function resolveTrustedCorsOrigin(req: NextRequest): string | null {
  const originHeader = req.headers.get("origin");
  if (!originHeader) return null;

  const parsedOrigin = parseOrigin(originHeader);
  if (!parsedOrigin) return null;

  return getTrustedOrigins(req).has(parsedOrigin) ? parsedOrigin : null;
}

export function isTrustedRequestOrigin(req: NextRequest): boolean {
  const originHeader = req.headers.get("origin");
  if (!originHeader) return true;
  return resolveTrustedCorsOrigin(req) !== null;
}

export function applyCorsHeaders(headers: Headers, trustedOrigin: string | null): void {
  headers.append("Vary", "Origin");
  if (trustedOrigin) {
    headers.set("Access-Control-Allow-Origin", trustedOrigin);
  } else {
    headers.delete("Access-Control-Allow-Origin");
  }
}

export function buildCorsHeaders(req: NextRequest): Record<string, string> {
  const trustedOrigin = resolveTrustedCorsOrigin(req);
  const headers: Record<string, string> = { Vary: "Origin" };
  if (trustedOrigin) {
    headers["Access-Control-Allow-Origin"] = trustedOrigin;
  }
  return headers;
}
