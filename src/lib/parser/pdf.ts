import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { ExtractedDocument } from "./docx";
import { normalizeDocumentText } from "./normalize";
import {
  extractReflowedLayoutPagesFromPages,
  findSparsePageNumbers,
  isLikelyScannedPdf,
  mergeCrossPageParagraphs,
  type PdfPageInput,
  type PdfTextRun,
} from "./pdf-layout";

export interface ParsePdfOptions {
  onStageChange?: (stage: "parsing" | "ocr") => void;
  onProgress?: (detail: string) => void;
  signal?: AbortSignal;
}

const RAW_PDF_OCR_MAX_BYTES = 10 * 1024 * 1024;
const RAW_PDF_OCR_MAX_PAGES = 20;
const OCR_IMAGE_BATCH_SIZE = 6;
const MAX_OCR_PAGES = 48;

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException("Upload cancelled.", "AbortError");
  }
}

async function renderPageToJpegBlob(page: PDFPageProxy): Promise<Blob> {
  const baseViewport = page.getViewport({ scale: 1 });
  const maxDim = Math.max(baseViewport.width, baseViewport.height, 1);
  const scale = Math.min(2, Math.max(1.3, 1750 / maxDim));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  await page.render({ canvas, viewport }).promise;
  page.cleanup();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((result) => resolve(result), "image/jpeg", 0.82),
  );
  canvas.width = 0;
  canvas.height = 0;

  if (!blob) {
    throw new Error("Unable to render scanned PDF page to an image for text recognition.");
  }
  return blob;
}

async function callOcrWithFormData(formData: FormData, signal?: AbortSignal): Promise<string> {
  throwIfAborted(signal);
  const response = await fetch("/api/pdf/ocr", {
    method: "POST",
    body: formData,
    signal,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    text?: string;
    error?: string;
  };

  if (!response.ok) {
    const err = new Error(
      payload.error || "Unable to recognize text from this scanned PDF.",
    ) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  return (payload.text ?? "").trim();
}

export async function ocrSpecificPages(
  doc: PDFDocumentProxy,
  pageNumbers: number[],
  dependencies: {
    renderPage?: (page: PDFPageProxy) => Promise<Blob>;
    callOcr?: (formData: FormData, signal?: AbortSignal) => Promise<string>;
    signal?: AbortSignal;
    onProgress?: (detail: string) => void;
  } = {},
): Promise<{ texts: Map<number, string>; coveredPages: Set<number> }> {
  const renderPage = dependencies.renderPage ?? renderPageToJpegBlob;
  const callOcr = dependencies.callOcr ?? callOcrWithFormData;
  const limited = Array.from(
    new Set(pageNumbers.filter((num) => num >= 1 && num <= Math.min(doc.numPages, MAX_OCR_PAGES))),
  ).sort((a, b) => a - b);

  const texts = new Map<number, string>();
  const coveredPages = new Set<number>();

  // OCR each sparse page separately so its text cannot be attributed to the wrong page.
  for (let index = 0; index < limited.length; index += 1) {
    const pageNum = limited[index]!;
    throwIfAborted(dependencies.signal);
    dependencies.onProgress?.(`Recognizing page ${pageNum} (${index + 1}/${limited.length})...`);

    const formData = new FormData();
    formData.append("pageStart", String(pageNum));
    formData.append("totalPages", String(doc.numPages));

    try {
      const page = await doc.getPage(pageNum);
      const blob = await renderPage(page);
      throwIfAborted(dependencies.signal);
      formData.append(
        "images",
        new File([blob], `page-${pageNum}.jpg`, { type: "image/jpeg" }),
      );

      const text = await callOcr(formData, dependencies.signal);
      if (text) {
        texts.set(pageNum, text);
        coveredPages.add(pageNum);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      if (dependencies.signal?.aborted) {
        throw new DOMException("Upload cancelled.", "AbortError");
      }
      const status =
        typeof error === "object" && error !== null && "status" in error
          ? (error as { status?: unknown }).status
          : undefined;
      // Keep already recovered pages; retry later pages unless rate-limited.
      if (status === 429) break;
    }
  }

  return { texts, coveredPages };
}

async function ocrViaRenderedBatches(
  doc: PDFDocumentProxy,
  options?: { signal?: AbortSignal; onProgress?: (detail: string) => void },
): Promise<string> {
  const pageLimit = Math.min(doc.numPages, MAX_OCR_PAGES);
  const pageTexts: string[] = [];

  for (let start = 1; start <= pageLimit; start += OCR_IMAGE_BATCH_SIZE) {
    throwIfAborted(options?.signal);
    const end = Math.min(pageLimit, start + OCR_IMAGE_BATCH_SIZE - 1);
    options?.onProgress?.(`Recognizing pages ${start}–${end} of ${pageLimit}...`);
    const formData = new FormData();
    formData.append("pageStart", String(start));
    formData.append("totalPages", String(doc.numPages));

    for (let pageNum = start; pageNum <= end; pageNum += 1) {
      throwIfAborted(options?.signal);
      const page = await doc.getPage(pageNum);
      const blob = await renderPageToJpegBlob(page);
      formData.append(
        "images",
        new File([blob], `page-${pageNum}.jpg`, { type: "image/jpeg" }),
      );
    }

    const batchText = await callOcrWithFormData(formData, options?.signal);
    if (batchText) {
      pageTexts.push(batchText);
    }
  }

  return pageTexts.join("\n\n");
}

function mapPdfLoadError(cause: unknown): Error {
  const name =
    typeof cause === "object" && cause !== null && "name" in cause
      ? String((cause as { name?: unknown }).name)
      : "";
  const message = cause instanceof Error ? cause.message : "";

  if (name === "PasswordException" || /password/i.test(message)) {
    return new Error("This PDF is password-protected. Please unlock it before uploading.");
  }

  return new Error("Unable to read this .pdf file. It may be corrupted or unsupported.");
}

export async function parsePdf(
  buffer: ArrayBuffer,
  file: File,
  options?: ParsePdfOptions,
): Promise<ExtractedDocument> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  let loadingTask: PDFDocumentLoadingTask | null = null;
  let doc: PDFDocumentProxy | null = null;

  try {
    try {
      loadingTask = pdfjs.getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: true,
      });
      doc = await loadingTask.promise;
    } catch (cause) {
      throw mapPdfLoadError(cause);
    }

    const pages: PdfPageInput[] = [];

    for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
      throwIfAborted(options?.signal);
      const page = await doc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });
      const textContent = await page.getTextContent();

      const runs: PdfTextRun[] = [];
      for (const item of textContent.items) {
        if (!("str" in item) || typeof item.str !== "string" || !item.str.trim()) continue;
        const transform = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 10, 0, 0];
        const tx = pdfjs.Util.transform(viewport.transform, transform);
        const x = typeof tx[4] === "number" ? tx[4] : 0;
        const vy = typeof tx[5] === "number" ? tx[5] : 0;
        const y = viewport.height - vy;
        const width = typeof item.width === "number" ? item.width : 0;
        const rawHeight =
          typeof item.height === "number" && item.height > 0
            ? item.height
            : Math.hypot(tx[2] ?? 0, tx[3] ?? 10) || 10;

        runs.push({
          str: item.str,
          x,
          y,
          width,
          height: rawHeight,
        });
      }

      page.cleanup();
      pages.push({
        pageNumber: pageNum,
        width: viewport.width,
        height: viewport.height,
        runs,
      });
    }

    const layoutPages = extractReflowedLayoutPagesFromPages(pages);
    const layoutText = mergeCrossPageParagraphs(layoutPages.map((page) => page.text));
    const normalized = normalizeDocumentText(layoutText);

    if (!isLikelyScannedPdf(normalized, doc.numPages) && normalized.length >= 20) {
      const sparsePages = findSparsePageNumbers(layoutPages).filter(
        (num) => num <= MAX_OCR_PAGES,
      );
      if (sparsePages.length > 0 && sparsePages.length < doc.numPages) {
        try {
          options?.onStageChange?.("ocr");
          const { texts: ocrMap, coveredPages } = await ocrSpecificPages(doc, sparsePages, {
            signal: options?.signal,
            onProgress: options?.onProgress,
          });
          let recoveredChars = 0;
          const mergedText = mergeCrossPageParagraphs(
            layoutPages.map((page) => {
              if (coveredPages.has(page.pageNumber)) {
                const ocrText = ocrMap.get(page.pageNumber) ?? "";
                recoveredChars += ocrText.replace(/\s+/g, "").length;
                return ocrText;
              }
              return page.text;
            }),
          );

          const mergedNormalized = normalizeDocumentText(mergedText);
          if (mergedNormalized.length >= normalized.length) {
            return {
              text: mergedNormalized,
              fileType: "pdf",
              warning:
                recoveredChars >= 60
                  ? "Some image-based pages in this PDF were recognized automatically using OCR. Please review the detected content before starting."
                  : undefined,
            };
          }
        } catch (cause) {
          if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
          if (options?.signal?.aborted) {
            throw new DOMException("Upload cancelled.", "AbortError");
          }
          // If partial-page OCR fails (e.g., transient error), return extracted text pages.
        }
      }

      return {
        text: normalized,
        fileType: "pdf",
      };
    }

    // Scanned or image-only PDF: fall back to server OCR
    options?.onStageChange?.("ocr");
    options?.onProgress?.(`Recognizing ${Math.min(doc.numPages, MAX_OCR_PAGES)} scanned pages...`);

    let ocrRawText = "";
    if (file.size <= RAW_PDF_OCR_MAX_BYTES && doc.numPages <= RAW_PDF_OCR_MAX_PAGES) {
      try {
        const formData = new FormData();
        formData.append("file", file);
        ocrRawText = await callOcrWithFormData(formData, options?.signal);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") throw cause;
        if (options?.signal?.aborted) {
          throw new DOMException("Upload cancelled.", "AbortError");
        }
        const status =
          typeof cause === "object" && cause !== null && "status" in cause
            ? (cause as { status?: number }).status
            : undefined;
        if (status === 413) {
          ocrRawText = await ocrViaRenderedBatches(doc, {
            signal: options?.signal,
            onProgress: options?.onProgress,
          });
        } else {
          throw cause;
        }
      }
    } else {
      ocrRawText = await ocrViaRenderedBatches(doc, {
        signal: options?.signal,
        onProgress: options?.onProgress,
      });
    }

    const normalizedOcr = normalizeDocumentText(ocrRawText);
    if (normalizedOcr.length < 20) {
      throw new Error("Not enough readable text could be recognized from this scanned PDF.");
    }

    const truncationNote =
      doc.numPages > MAX_OCR_PAGES
        ? ` (OCR applied to the first ${MAX_OCR_PAGES}/${doc.numPages} pages)`
        : "";

    return {
      text: normalizedOcr,
      fileType: "pdf",
      warning: `Scanned PDF pages were recognized automatically via OCR${truncationNote}. Please double-check question numbering and blanks before starting.`,
    };
  } finally {
    try {
      await doc?.cleanup();
    } catch {
      // Ignore cleanup errors.
    }
    try {
      await loadingTask?.destroy();
    } catch {
      // Ignore worker teardown errors.
    }
  }
}
