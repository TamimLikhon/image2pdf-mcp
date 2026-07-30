import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { resolve, basename, extname } from "node:path";
import * as mupdf from "mupdf";
import type { McpServer } from "@modelcontextprotocol/server";
import { PdftoimageSchema } from "../utils/pdftoimageSchema.js";

function errorResult(text: string) {
  return { isError: true as const, content: [{ type: "text" as const, text }] };
}

export interface ConvertPdfToImagesParams {
  pdfPath: string;
  outputDir: string;
  format?: "png" | "jpeg";
  scale?: number;
  pageNumbers?: number[];
  filenamePrefix?: string;
  quality?: number;
}

export type ProgressCallback = (current: number, total: number, message: string) => void;

export async function convertPdfToImagesCore(
  params: ConvertPdfToImagesParams,
  onProgress?: ProgressCallback
): Promise<{ success: boolean; message: string; imagePaths?: string[] }> {
  const {
    pdfPath,
    outputDir,
    format = "jpeg",
    scale = 2,
    pageNumbers,
    filenamePrefix = "page",
    quality = 90,
  } = params;

  const resolvedPdfPath = resolve(pdfPath);
  const pdfBaseName = basename(resolvedPdfPath, extname(resolvedPdfPath));
  const targetFolderName = `${pdfBaseName}_to_images`;
  let resolvedOutputDir = resolve(outputDir);

  if (basename(resolvedOutputDir).toLowerCase().includes(pdfBaseName.toLowerCase())) {
    const parentDir = resolve(resolvedOutputDir, "..");
    resolvedOutputDir = resolve(parentDir, targetFolderName);
  } else {
    resolvedOutputDir = resolve(resolvedOutputDir, targetFolderName);
  }

  try {
    const s = await stat(resolvedPdfPath);
    if (!s.isFile()) return { success: false, message: `Not a file: ${resolvedPdfPath}` };
  } catch {
    return { success: false, message: `File not found: ${resolvedPdfPath}` };
  }

  onProgress?.(0, 1, "Loading PDF document...");
  const pdfBuffer = await readFile(resolvedPdfPath);

  const doc = mupdf.Document.openDocument(pdfBuffer, "application/pdf");
  const totalPages = doc.countPages();

  const pagesToRender = pageNumbers
    ? pageNumbers.filter(n => n >= 1 && n <= totalPages)
    : Array.from({ length: totalPages }, (_, i) => i + 1);

  if (pagesToRender.length === 0) {
    return { success: false, message: "No valid page numbers specified." };
  }

  await mkdir(resolvedOutputDir, { recursive: true });

  const imagePaths: string[] = [];
  const failedPages: number[] = [];
  const ext = format === "jpeg" ? ".jpg" : ".png";
  const scaleFactor = scale;
  const ctm = mupdf.Matrix.scale(scaleFactor, scaleFactor);

  for (let i = 0; i < pagesToRender.length; i++) {
    const pageNum = pagesToRender[i];
    onProgress?.(i, pagesToRender.length, `Rendering page ${pageNum}...`);

    try {
      const page = doc.loadPage(pageNum - 1);
      const pixmap = page.toPixmap(ctm, mupdf.ColorSpace.DeviceRGB, false);

      let imageBuffer: Buffer;
      if (format === "jpeg") {
        imageBuffer = Buffer.from(pixmap.asJPEG(quality));
      } else {
        imageBuffer = Buffer.from(pixmap.asPNG());
      }

      const outputPath = resolve(resolvedOutputDir, `${filenamePrefix}_${pageNum}${ext}`);
      await writeFile(outputPath, imageBuffer);
      imagePaths.push(outputPath);
    } catch (error) {
      console.error(`Error rendering page ${pageNum}:`, error);
      failedPages.push(pageNum);
    }
  }

  if (imagePaths.length === 0) {
    return {
      success: false,
      message: `Failed to render any pages. Errors occurred on ${failedPages.length} page(s).`,
    };
  }

  let finalMessage = `Extracted ${imagePaths.length} page(s) from PDF to: ${resolvedOutputDir}`;
  if (failedPages.length > 0) {
    finalMessage += `. Failed to render ${failedPages.length} page(s): ${failedPages.join(", ")}`;
  }

  return {
    success: true,
    message: finalMessage,
    imagePaths,
  };
}

export function registerPdfToImagesTool(server: McpServer) {
  server.registerTool(
    "convert_pdf_to_images",
    {
      description:
        "Converts a PDF file into individual image files (PNG or JPEG), one per page. " +
        "Accepts a local PDF file path and an output directory. " +
        "Returns the absolute paths of the generated images.",
      inputSchema: PdftoimageSchema,
    },
    async (args) => {
      const result = await convertPdfToImagesCore(args);

      if (!result.success) {
        return errorResult(result.message);
      }

      return {
        content: [
          {
            type: "text" as const,
            text: result.imagePaths
              ? `${result.message}\n\n${result.imagePaths.join("\n")}`
              : result.message,
          },
        ],
      };
    }
  );
}
