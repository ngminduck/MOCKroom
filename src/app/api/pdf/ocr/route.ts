import { NextRequest, NextResponse } from "next/server";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "@/lib/constants";
import {
  buildCorsHeaders,
  isTrustedRequestOrigin,
  resolveTrustedCorsOrigin,
} from "@/lib/cors";
import { getGeminiClient, OCR_MODEL } from "@/lib/gemini";
import { rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const MAX_BATCH_IMAGES = 16;
const MAX_BATCH_IMAGE_BYTES = 20 * 1024 * 1024;
const OCR_RATE_LIMIT = 30;
const OCR_RATE_WINDOW_MS = 10 * 60 * 1000;
const NO_STORE = { "Cache-Control": "no-store" };

const SYSTEM_INSTRUCTION = [
  "You are a precise OCR transcription engine for IELTS Reading exam documents.",
  "Transcribe all visible passage text, headings, paragraph labels, instructions, numbered questions, answer choices, blanks, and answer keys accurately.",
  "Reading order rules:",
  "1. If a page has two columns (or a passage on the left and questions on the right), read full-width titles/headings first, then the ENTIRE left column from top to bottom, then the ENTIRE right column from top to bottom.",
  "2. Omit repeated running page headers, footers, watermarks, URLs, and standalone page numbers (such as 'Page 2', '2 / 12', '- 4 -').",
  "3. Keep structural markers verbatim on their own lines: 'READING PASSAGE 1/2/3', passage titles, paragraph labels ('A', 'B', ...), 'Questions X-Y', numbered questions ('1.', '2.', ...), letter/Roman options ('A.', 'B.', 'i.', 'ii.'), blanks as '______', and 'ANSWER KEY'.",
  "4. Output plain UTF-8 text only. Do not wrap in markdown code fences and do not add commentary or answers that are not printed on the pages.",
].join("\n");

function getErrorStatus(error: unknown): number {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number" && status >= 400 && status <= 599) {
      return status;
    }
  }
  return 500;
}

function getErrorMessage(error: unknown, status: number): string {
  const raw = error instanceof Error ? error.message : "";
  if (raw.includes("GEMINI_API_KEY")) {
    return raw;
  }
  if (status === 429) {
    return "The OCR service is temporarily busy. Please try again in a few minutes.";
  }
  if (status === 403 || status === 401) {
    return "Unable to authenticate the OCR service on the server. Please check configuration.";
  }
  if (status === 413 || /payload|too large|size/i.test(raw)) {
    return "The scanned PDF exceeds the OCR upload limit. Try compressing or splitting the file.";
  }
  if (status >= 500) {
    return "The OCR service could not process this file right now. Please try again.";
  }
  return raw || "Unable to recognize text from the scanned PDF. Please try again.";
}

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function OPTIONS(req: NextRequest) {
  const trustedOrigin = resolveTrustedCorsOrigin(req);
  if (!trustedOrigin) {
    return NextResponse.json(
      { error: "Cross-origin OCR requests are not allowed." },
      { status: 403, headers: { ...NO_STORE, Vary: "Origin" } },
    );
  }

  return new NextResponse(null, {
    status: 204,
    headers: {
      ...NO_STORE,
      "Access-Control-Allow-Origin": trustedOrigin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    },
  });
}

export async function POST(req: NextRequest) {
  const corsHeaders = buildCorsHeaders(req);
  const responseHeaders = { ...NO_STORE, ...corsHeaders };

  if (!isTrustedRequestOrigin(req)) {
    return NextResponse.json(
      { error: "Cross-origin OCR requests are not allowed." },
      { status: 403, headers: responseHeaders },
    );
  }

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES + 1024 * 1024) {
    return NextResponse.json(
      { error: `File exceeds ${MAX_UPLOAD_MB} MB.` },
      { status: 413, headers: responseHeaders },
    );
  }

  const limit = rateLimit(
    `pdf-ocr:${getClientIp(req)}`,
    OCR_RATE_LIMIT,
    OCR_RATE_WINDOW_MS,
  );
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: "Too many OCR requests. Please wait a few minutes before trying again.",
      },
      {
        status: 429,
        headers: { ...responseHeaders, "Retry-After": String(limit.retryAfterSeconds) },
      },
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid upload payload or file size exceeds the allowed limit." },
      { status: 400, headers: responseHeaders },
    );
  }

  const pdfFile = formData.get("file");
  const imageEntries = formData
    .getAll("images")
    .filter((entry): entry is File => entry instanceof File);

  const pageStartRaw = formData.get("pageStart");
  const totalPagesRaw = formData.get("totalPages");
  const pageStart = typeof pageStartRaw === "string" ? Number(pageStartRaw) : NaN;
  const totalPages = typeof totalPagesRaw === "string" ? Number(totalPagesRaw) : NaN;

  try {
    const parts: Array<
      | { inlineData: { mimeType: string; data: string } }
      | { text: string }
    > = [];

    if (pdfFile instanceof File) {
      const isPdfMime =
        pdfFile.type === "application/pdf" || pdfFile.name.toLowerCase().endsWith(".pdf");
      if (!isPdfMime) {
        return NextResponse.json(
          { error: "Only PDF files are accepted." },
          { status: 400, headers: responseHeaders },
        );
      }
      if (pdfFile.size === 0) {
        return NextResponse.json(
          { error: "The PDF file is empty." },
          { status: 400, headers: responseHeaders },
        );
      }
      if (pdfFile.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { error: `File exceeds ${MAX_UPLOAD_MB} MB.` },
          { status: 413, headers: responseHeaders },
        );
      }

      const bytes = Buffer.from(await pdfFile.arrayBuffer());
      parts.push({
        inlineData: {
          mimeType: "application/pdf",
          data: bytes.toString("base64"),
        },
      });
      parts.push({
        text: "Transcribe all pages of this scanned IELTS Reading PDF into clean plain text following the reading-order rules.",
      });
    } else if (imageEntries.length > 0) {
      if (imageEntries.length > MAX_BATCH_IMAGES) {
        return NextResponse.json(
          { error: `Each OCR batch accepts up to ${MAX_BATCH_IMAGES} pages.` },
          { status: 400, headers: responseHeaders },
        );
      }

      let totalBytes = 0;
      for (const img of imageEntries) {
        const mime = img.type === "image/jpg" ? "image/jpeg" : img.type;
        if (!ALLOWED_IMAGE_TYPES.has(img.type)) {
          return NextResponse.json(
            { error: "Unsupported PDF page image format." },
            { status: 400, headers: responseHeaders },
          );
        }
        totalBytes += img.size;
        if (totalBytes > MAX_BATCH_IMAGE_BYTES) {
          return NextResponse.json(
            { error: "Total image size in this OCR batch is too large." },
            { status: 413, headers: responseHeaders },
          );
        }
        const bytes = Buffer.from(await img.arrayBuffer());
        parts.push({
          inlineData: {
            mimeType: mime,
            data: bytes.toString("base64"),
          },
        });
      }

      const rangeHint =
        Number.isFinite(pageStart) && Number.isFinite(totalPages)
          ? `These ${imageEntries.length} page images start at page ${pageStart} of ${totalPages}. `
          : "";
      parts.push({
        text: `${rangeHint}Transcribe these scanned IELTS Reading pages in exact page order into clean plain text following the reading-order rules.`,
      });
    } else {
      return NextResponse.json(
        { error: "No PDF file or page images found for text recognition." },
        { status: 400, headers: responseHeaders },
      );
    }

    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: OCR_MODEL,
      contents: { parts },
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
      },
    });

    const text = (response.text ?? "").trim();
    if (!text) {
      return NextResponse.json(
        { error: "The OCR service could not extract text from these pages." },
        { status: 502, headers: responseHeaders },
      );
    }

    return NextResponse.json({ text }, { headers: responseHeaders });
  } catch (error) {
    const status = getErrorStatus(error);
    const message = getErrorMessage(error, status);

    if (status >= 500) {
      console.error("[pdf-ocr]", error);
    }

    return NextResponse.json(
      { error: message },
      {
        status: status === 500 && message.includes("GEMINI_API_KEY") ? 503 : status,
        headers: responseHeaders,
      },
    );
  }
}
