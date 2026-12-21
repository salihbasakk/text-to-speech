import { normalizeText } from "./text-chunker";

export interface PdfMetadata {
  numPages: number;
  fileName: string;
  fileSize: number;
}

async function getPdfJs() {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  }
  return pdfjs;
}

export async function loadPdfMetadata(file: File): Promise<PdfMetadata> {
  const pdfjs = await getPdfJs();
  const data = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data });
  const pdf = await loadingTask.promise;
  const numPages = pdf.numPages;
  await loadingTask.destroy();

  return {
    numPages,
    fileName: file.name,
    fileSize: file.size,
  };
}

export async function extractPdfText(
  file: File,
  startPage: number,
  endPage: number,
  onProgress?: (currentPage: number, totalSelected: number) => void
): Promise<string> {
  const pdfjs = await getPdfJs();
  const data = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data });
  const pdf = await loadingTask.promise;

  try {
    const safeStart = Math.max(1, Math.min(startPage, pdf.numPages));
    const safeEnd = Math.max(safeStart, Math.min(endPage, pdf.numPages));
    const totalSelected = safeEnd - safeStart + 1;
    const pageTexts: string[] = [];

    for (let pageNum = safeStart; pageNum <= safeEnd; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      let pageLines = "";
      let lastY: number | null = null;

      for (const item of textContent.items) {
        if (!("str" in item)) continue;
        const str = item.str;
        if (!str) continue;

        const currentY =
          Array.isArray(item.transform) && item.transform.length >= 6
            ? item.transform[5]
            : null;

        if (lastY !== null && currentY !== null) {
          const yDiff = Math.abs(currentY - lastY);
          if (yDiff > 18) {
            pageLines += "\n\n";
          } else if (yDiff > 4) {
            pageLines += "\n";
          } else if (
            pageLines.length > 0 &&
            !pageLines.endsWith(" ") &&
            !pageLines.endsWith("\n") &&
            !str.startsWith(" ")
          ) {
            pageLines += " ";
          }
        }

        pageLines += str;
        if (currentY !== null) {
          lastY = currentY;
        }
      }

      const cleaned = normalizeText(pageLines);
      if (cleaned) {
        pageTexts.push(cleaned);
      }

      onProgress?.(pageNum - safeStart + 1, totalSelected);
    }

    return pageTexts.join("\n\n");
  } finally {
    await loadingTask.destroy();
  }
}
