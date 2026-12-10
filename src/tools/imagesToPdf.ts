import { writeFile } from "node:fs/promises";
import { dirname, extname, parse, resolve } from "node:path";
import { PDFDocument } from "pdf-lib";
import type { McpServer } from "@modelcontextprotocol/server";
import { ImagetopdfSchema } from "../utils/imagetopdfSchema.js";
import {
  collectImageSources,
  createSharpInstance,
  loadImage,
  type LoadedImage,
} from "../utils/imageLoader.js";
import {
  ensureParentDir,
  errorResult,
  textResult,
  type ProgressCallback,
} from "../utils/outputHelper.js";

export interface ConvertImagesToPdfParams {
  imagePaths?: string[];
  urls?: string[];
  base64Images?: string[];
  outputPath?: string;
  outputDir?: string;
  pageSize: "fit" | "a4" | "letter" | "custom";
  orientation?: "portrait" | "landscape" | "auto";
  customWidthPt?: number;
  customHeightPt?: number;
  marginPt: number;
  mergeMode?: "single" | "separate";
  imageQuality?: number;
  maxImageDimension?: number;
}

async function embedLoadedImage(
  pdfDoc: PDFDocument,
  loaded: LoadedImage,
  options: { imageQuality?: number; maxImageDimension?: number }
) {
  let instance = createSharpInstance(loaded).rotate();
  const meta = await instance.metadata();

  if (options.maxImageDimension) {
    instance = instance.resize(
      options.maxImageDimension,
      options.maxImageDimension,
      { fit: "inside", withoutEnlargement: true }
    );
  }

  const hasAlpha = Boolean(meta.hasAlpha);
  const canUseDirectJpeg =
    loaded.format === "jpeg" &&
    !options.maxImageDimension &&
    options.imageQuality === undefined &&
    Buffer.isBuffer(loaded.sharpInput);

  if (canUseDirectJpeg) {
    const jpgBuf = await instance.jpeg({ mozjpeg: true }).toBuffer();
    const image = await pdfDoc.embedJpg(jpgBuf);
    return { image, width: image.width, height: image.height };
  }

  if (options.imageQuality !== undefined && !hasAlpha) {
    const jpgBuf = await instance
      .jpeg({ quality: options.imageQuality, mozjpeg: true })
      .toBuffer();
    const image = await pdfDoc.embedJpg(jpgBuf);
    return { image, width: image.width, height: image.height };
  }

  if (loaded.format === "jpeg" && !hasAlpha && options.imageQuality === undefined) {
    const jpgBuf = await instance.jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    const image = await pdfDoc.embedJpg(jpgBuf);
    return { image, width: image.width, height: image.height };
  }

  const pngBuf = await instance
    .png({
      compressionLevel: 9,
      palette: options.imageQuality !== undefined,
      quality: options.imageQuality,
    })
    .toBuffer();
  const image = await pdfDoc.embedPng(pngBuf);
  return { image, width: image.width, height: image.height };
}

function getPageDimensions(
  pageSize: "fit" | "a4" | "letter" | "custom",
  orientation: "portrait" | "landscape" | "auto",
  imgWidth: number,
  imgHeight: number,
  customWidthPt?: number,
  customHeightPt?: number
): { pageW: number; pageH: number } {
  if (pageSize === "fit") {
    return { pageW: imgWidth, pageH: imgHeight };
  }

  let baseW = 595.28;
  let baseH = 841.89;
  if (pageSize === "letter") {
    baseW = 612;
    baseH = 792;
  } else if (pageSize === "custom") {
    baseW = customWidthPt ?? 595.28;
    baseH = customHeightPt ?? 841.89;
  }

  const minDim = Math.min(baseW, baseH);
  const maxDim = Math.max(baseW, baseH);

  if (pageSize === "custom" && customWidthPt && customHeightPt && orientation === "portrait") {
    return { pageW: baseW, pageH: baseH };
  }

  const isImageLandscape = imgWidth > imgHeight;
  const useLandscape =
    orientation === "landscape" ||
    (orientation === "auto" && isImageLandscape);

  return useLandscape
    ? { pageW: maxDim, pageH: minDim }
    : { pageW: minDim, pageH: maxDim };
}

function drawImageOnPage(
  pdfDoc: PDFDocument,
  embedded: { image: any; width: number; height: number },
  pageSize: "fit" | "a4" | "letter" | "custom",
  orientation: "portrait" | "landscape" | "auto",
  marginPt: number,
  customWidthPt?: number,
  customHeightPt?: number
) {
  const { image, width, height } = embedded;
  if (pageSize === "fit") {
    const page = pdfDoc.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
    return;
  }

  const { pageW, pageH } = getPageDimensions(
    pageSize,
    orientation,
    width,
    height,
    customWidthPt,
    customHeightPt
  );
  const page = pdfDoc.addPage([pageW, pageH]);
  const availW = Math.max(1, pageW - marginPt * 2);
  const availH = Math.max(1, pageH - marginPt * 2);
  const scale = Math.min(availW / width, availH / height, 1);
  const drawW = width * scale;
  const drawH = height * scale;

  page.drawImage(image, {
    x: (pageW - drawW) / 2,
    y: (pageH - drawH) / 2,
    width: drawW,
    height: drawH,
  });
}

export async function convertImagesToPdfCore(
  params: ConvertImagesToPdfParams,
  onProgress?: ProgressCallback
): Promise<{
  success: boolean;
  message: string;
  pdfPath?: string;
  pdfPaths?: string[];
}> {
  const {
    outputPath,
    outputDir,
    pageSize,
    orientation = "portrait",
    customWidthPt,
    customHeightPt,
    marginPt,
    mergeMode = "single",
    imageQuality,
    maxImageDimension,
  } = params;

  const sources = collectImageSources(params);
  if (sources.length === 0) {
    return {
      success: false,
      message:
        "At least one of imagePaths, urls, or base64Images must be provided.",
    };
  }

  const hasLocalPaths = Boolean(params.imagePaths && params.imagePaths.length > 0);
  if (!outputPath && !outputDir && !hasLocalPaths) {
    return {
      success: false,
      message:
        "outputPath (or outputDir) is required when using urls or base64Images without local imagePaths.",
    };
  }

  const total = sources.length;

  if (mergeMode === "separate") {
    const pdfPaths: string[] = [];
    let targetDir: string | undefined = outputDir ? resolve(outputDir) : undefined;
    if (!targetDir && outputPath) {
      const resolvedOut = resolve(outputPath);
      targetDir =
        extname(resolvedOut).toLowerCase() === ".pdf"
          ? dirname(resolvedOut)
          : resolvedOut;
    }

    for (let i = 0; i < sources.length; i++) {
      const item = sources[i];
      onProgress?.(i, total, `Converting ${item.name} to PDF...`);

      const loaded = await loadImage(item);
      if ("error" in loaded) return { success: false, message: loaded.error };

      const pdfDoc = await PDFDocument.create();
      const embedded = await embedLoadedImage(pdfDoc, loaded, {
        imageQuality,
        maxImageDimension,
      });

      drawImageOnPage(
        pdfDoc,
        embedded,
        pageSize,
        orientation,
        marginPt,
        customWidthPt,
        customHeightPt
      );

      const outDir = targetDir ?? item.sourceDir;
      if (!outDir) {
        return {
          success: false,
          message: "outputDir or outputPath is required for remote/base64 inputs.",
        };
      }
      const singlePdfPath = resolve(outDir, `${item.name}.pdf`);
      await ensureParentDir(singlePdfPath);
      await writeFile(singlePdfPath, await pdfDoc.save());
      pdfPaths.push(singlePdfPath);
    }

    onProgress?.(total, total, "All PDFs created.");
    return {
      success: true,
      message: `Created ${pdfPaths.length} separate PDF file(s):\n${pdfPaths.join("\n")}`,
      pdfPath: pdfPaths[0],
      pdfPaths,
    };
  }

  // Single merged PDF
  let finalPath: string;
  if (outputPath) {
    const resolvedOut = resolve(outputPath);
    finalPath =
      extname(resolvedOut) === ""
        ? resolve(resolvedOut, "output.pdf")
        : resolvedOut;
  } else if (outputDir) {
    finalPath = resolve(outputDir, "output.pdf");
  } else {
    finalPath = resolve(sources[0].sourceDir!, "output.pdf");
  }

  onProgress?.(0, total, "Initializing PDF document...");
  const pdfDoc = await PDFDocument.create();

  for (let i = 0; i < sources.length; i++) {
    const item = sources[i];
    onProgress?.(i, total, `Reading & embedding ${item.name}...`);

    const loaded = await loadImage(item);
    if ("error" in loaded) return { success: false, message: loaded.error };

    const embedded = await embedLoadedImage(pdfDoc, loaded, {
      imageQuality,
      maxImageDimension,
    });

    drawImageOnPage(
      pdfDoc,
      embedded,
      pageSize,
      orientation,
      marginPt,
      customWidthPt,
      customHeightPt
    );
  }

  onProgress?.(total, total, "Saving PDF file...");
  await ensureParentDir(finalPath);
  const parsedFinal = parse(finalPath);
  const safePath = parsedFinal.ext ? finalPath : `${finalPath}.pdf`;
  await writeFile(safePath, await pdfDoc.save());

  return {
    success: true,
    message: `Created PDF with ${sources.length} page(s) at: ${safePath}`,
    pdfPath: safePath,
    pdfPaths: [safePath],
  };
}

export function registerImagesToPdfTool(server: McpServer) {
  server.registerTool(
    "convert_images_to_pdf",
    {
      description:
        "Converts one or more images (PNG, JPG, WebP, AVIF, GIF, TIFF, SVG, HEIC, BMP, ICO) into PDF. " +
        "Supports local file paths, HTTP(S) URLs, or base64 data. " +
        "Supports page sizes ('fit', 'a4', 'letter', 'custom'), orientation ('portrait', 'landscape', 'auto'), " +
        "single merged PDF or separate PDF per image, and optional pre-embed compression. " +
        "Always provide at least one of: imagePaths, urls, or base64Images.",
      inputSchema: ImagetopdfSchema,
    },
    async (args) => {
      const result = await convertImagesToPdfCore(args);
      if (!result.success) return errorResult(result.message);
      return textResult(result.message);
    }
  );
}
