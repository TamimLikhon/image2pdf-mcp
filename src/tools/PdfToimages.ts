import { createHash } from "node:crypto";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { resolve, basename, extname } from "node:path";
import * as mupdf from "mupdf";
import sharp from "sharp";
import type { McpServer } from "@modelcontextprotocol/server";
import { PdftoimageSchema } from "../utils/pdftoimageSchema.js";
import {
  errorResult,
  textResult,
  type ProgressCallback,
} from "../utils/outputHelper.js";

export interface ConvertPdfToImagesParams {
  pdfPath: string;
  outputDir: string;
  mode?: "render_pages" | "extract_embedded";
  format?: "png" | "jpeg" | "webp";
  scale?: number;
  dpi?: number;
  pageNumbers?: number[];
  filenamePrefix?: string;
  quality?: number;
}

async function encodePixmapToFormat(
  pixmap: mupdf.Pixmap,
  format: "png" | "jpeg" | "webp",
  quality: number
): Promise<Buffer> {
  const cs = pixmap.getColorSpace();
  const isDeviceRgbOrGray =
    cs !== null &&
    (cs.getType() === "RGB" || cs.getType() === "Gray");

  const safePixmap = isDeviceRgbOrGray
    ? pixmap
    : pixmap.convertToColorSpace(
        mupdf.ColorSpace.DeviceRGB,
        Boolean(pixmap.getAlpha())
      );

  if (format === "png") {
    return Buffer.from(safePixmap.asPNG());
  }

  if (format === "jpeg" && !safePixmap.getAlpha()) {
    return Buffer.from(safePixmap.asJPEG(quality));
  }

  const pngBuf = Buffer.from(safePixmap.asPNG());
  if (format === "jpeg") {
    return sharp(pngBuf)
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
  }

  return sharp(pngBuf).webp({ quality, effort: 5 }).toBuffer();
}

export async function convertPdfToImagesCore(
  params: ConvertPdfToImagesParams,
  onProgress?: ProgressCallback
): Promise<{ success: boolean; message: string; imagePaths?: string[] }> {
  const {
    pdfPath,
    outputDir,
    mode = "render_pages",
    format = "jpeg",
    scale = 2,
    dpi,
    pageNumbers,
    filenamePrefix = "page",
    quality = 90,
  } = params;

  const resolvedPdfPath = resolve(pdfPath);
  const pdfBaseName = basename(resolvedPdfPath, extname(resolvedPdfPath));
  const folderSuffix =
    mode === "extract_embedded" ? "_extracted_images" : "_to_images";
  const targetFolderName = `${pdfBaseName}${folderSuffix}`;

  let resolvedOutputDir = resolve(outputDir);
  if (
    basename(resolvedOutputDir).toLowerCase().includes(pdfBaseName.toLowerCase())
  ) {
    const parentDir = resolve(resolvedOutputDir, "..");
    resolvedOutputDir = resolve(parentDir, targetFolderName);
  } else {
    resolvedOutputDir = resolve(resolvedOutputDir, targetFolderName);
  }

  try {
    const s = await stat(resolvedPdfPath);
    if (!s.isFile()) {
      return { success: false, message: `Not a file: ${resolvedPdfPath}` };
    }
  } catch {
    return { success: false, message: `File not found: ${resolvedPdfPath}` };
  }

  onProgress?.(0, 1, "Loading PDF document...");
  const pdfBuffer = await readFile(resolvedPdfPath);

  const doc = mupdf.Document.openDocument(pdfBuffer, "application/pdf");
  const totalPages = doc.countPages();

  const pagesToRender = pageNumbers
    ? pageNumbers.filter((n) => n >= 1 && n <= totalPages)
    : Array.from({ length: totalPages }, (_, i) => i + 1);

  if (pagesToRender.length === 0) {
    return { success: false, message: "No valid page numbers specified." };
  }

  await mkdir(resolvedOutputDir, { recursive: true });

  const ext = format === "jpeg" ? ".jpg" : `.${format}`;
  const imagePaths: string[] = [];
  const failedPages: number[] = [];

  if (mode === "extract_embedded") {
    const seenHashes = new Set<string>();

    for (let i = 0; i < pagesToRender.length; i++) {
      const pageNum = pagesToRender[i];
      onProgress?.(
        i,
        pagesToRender.length,
        `Scanning page ${pageNum} for embedded images...`
      );

      try {
        const page = doc.loadPage(pageNum - 1);
        const rawImages: mupdf.Image[] = [];
        const collector = new mupdf.Device({
          fillImage(image) {
            rawImages.push(image);
          },
        });
        page.run(collector, mupdf.Matrix.identity);
        collector.close();

        let imgCounter = 0;
        for (const img of rawImages) {
          const pix = img.toPixmap();
          const pngHashBuf = Buffer.from(pix.asPNG());
          const hash = createHash("sha256").update(pngHashBuf).digest("hex");
          if (seenHashes.has(hash)) continue;
          seenHashes.add(hash);

          imgCounter++;
          const outBuf = await encodePixmapToFormat(pix, format, quality);
          const outFile = resolve(
            resolvedOutputDir,
            `${filenamePrefix}_p${pageNum}_img${imgCounter}${ext}`
          );
          await writeFile(outFile, outBuf);
          imagePaths.push(outFile);
        }
      } catch {
        failedPages.push(pageNum);
      }
    }

    if (imagePaths.length === 0) {
      return {
        success: false,
        message:
          "No embedded raster images found in the selected PDF pages. Try mode: 'render_pages' to rasterize full pages.",
      };
    }

    let finalMessage = `Extracted ${imagePaths.length} unique embedded image(s) from PDF to: ${resolvedOutputDir}`;
    if (failedPages.length > 0) {
      finalMessage += `. Failed on ${failedPages.length} page(s): ${failedPages.join(", ")}`;
    }
    return { success: true, message: finalMessage, imagePaths };
  }

  // render_pages mode
  const scaleFactor = dpi !== undefined ? dpi / 72 : scale;
  const ctm = mupdf.Matrix.scale(scaleFactor, scaleFactor);

  for (let i = 0; i < pagesToRender.length; i++) {
    const pageNum = pagesToRender[i];
    onProgress?.(i, pagesToRender.length, `Rendering page ${pageNum}...`);

    try {
      const page = doc.loadPage(pageNum - 1);
      const pixmap = page.toPixmap(ctm, mupdf.ColorSpace.DeviceRGB, false);
      const imageBuffer = await encodePixmapToFormat(pixmap, format, quality);
      const outputPath = resolve(
        resolvedOutputDir,
        `${filenamePrefix}_${pageNum}${ext}`
      );
      await writeFile(outputPath, imageBuffer);
      imagePaths.push(outputPath);
    } catch {
      failedPages.push(pageNum);
    }
  }

  if (imagePaths.length === 0) {
    return {
      success: false,
      message: `Failed to render any pages. Errors occurred on ${failedPages.length} page(s).`,
    };
  }

  let finalMessage = `Rendered ${imagePaths.length} page(s) from PDF to: ${resolvedOutputDir}`;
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
        "Converts a PDF file into image files (PNG, JPEG, or WebP). " +
        "Supports two modes: 'render_pages' (renders full pages at given DPI/scale) and " +
        "'extract_embedded' (extracts raw embedded raster images inside the PDF). " +
        "Returns the absolute paths of the generated images.",
      inputSchema: PdftoimageSchema,
    },
    async (args) => {
      const result = await convertPdfToImagesCore(args);
      if (!result.success) return errorResult(result.message);

      return textResult(
        result.imagePaths
          ? `${result.message}\n\n${result.imagePaths.join("\n")}`
          : result.message
      );
    }
  );
}
