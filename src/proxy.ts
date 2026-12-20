import { NextRequest, NextResponse } from "next/server";
import {
  applyCorsHeaders,
  isTrustedRequestOrigin,
  resolveTrustedCorsOrigin,
} from "@/lib/cors";

const API_CSP = "default-src 'none'; frame-ancestors 'none'";

const FRAME_ANCESTORS = [
  "'self'",
  "https://aistudio.google.com",
  "https://ai.studio",
  "https://*.googleusercontent.com",
  "https://*.usercontent.goog",
].join(" ");

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function buildPageCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors ${FRAME_ANCESTORS}`,
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const trustedOrigin = resolveTrustedCorsOrigin(request);

  if (pathname.startsWith("/api/")) {
    if (request.method === "OPTIONS") {
      if (!trustedOrigin) {
        const denied = NextResponse.json(
          { error: "Cross-origin requests are not allowed." },
          { status: 403 },
        );
        denied.headers.set("Content-Security-Policy", API_CSP);
        denied.headers.set("Vary", "Origin");
        return denied;
      }

      const preflight = new NextResponse(null, { status: 204 });
      preflight.headers.set("Content-Security-Policy", API_CSP);
      applyCorsHeaders(preflight.headers, trustedOrigin);
      preflight.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      preflight.headers.set("Access-Control-Allow-Headers", "Content-Type");
      preflight.headers.set("Access-Control-Max-Age", "600");
      return preflight;
    }

    if (!isTrustedRequestOrigin(request)) {
      const denied = NextResponse.json(
        { error: "Cross-origin requests are not allowed." },
        { status: 403 },
      );
      denied.headers.set("Content-Security-Policy", API_CSP);
      denied.headers.set("Vary", "Origin");
      return denied;
    }

    const response = NextResponse.next();
    response.headers.set("Content-Security-Policy", API_CSP);
    applyCorsHeaders(response.headers, trustedOrigin);
    return response;
  }

  const nonce = generateNonce();
  const csp = buildPageCsp(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set("Content-Security-Policy", csp);
  applyCorsHeaders(response.headers, trustedOrigin);
  return response;
}

export const config = {
  matcher: [
    {
      source:
        "/((?!_next/static|_next/image|favicon\\.ico|pdf\\.worker\\.min\\.mjs|og-cover\\.jpg|icon\\.png|apple-icon\\.png|assets/|samples/).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
