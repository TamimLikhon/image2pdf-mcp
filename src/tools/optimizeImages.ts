import { writeFile } from "node:fs/promises";
import type { McpServer } from "@modelcontextprotocol/server";
import { OptimizeImagesSchema } from "../utils/schemas/optimizeSchema.js";
import {
  collectImageSources,
  createSharpInstance,
  loadImage,
} from "../utils/imageLoader.js";
import {
  encodeToTargetFormat,
  ensureParentDir,
  errorResult,
  formatBytes,
  resolveOutputFilePath,
  textResult,
  type ProgressCallback,
  type TargetRasterFormat,
} from "../utils/outputHelper.js";

export interface OptimizeImagesParams {
  imagePaths?: string[];
  urls?: string[];
  base64Images?: string[];
  outputPath?: string;
  outputDir?: string;
  quality?: number;
  lossless?: boolean;
  progressive?: boolean;
  pngPalette?: boolean;
  stripMetadata?: boolean;
  targetFormat?: "preserve" | "jpeg" | "png" | "webp" | "avif";
  maxWidth?: number;
  maxHeight?: number;
}

function resolvePreservedFormat(
  sourceFormat: string,
  hasAlpha: boolean
): TargetRasterFormat {
  const f = sourceFormat.toLowerCase();
  if (f === "jpeg" || f === "jpg") return "jpeg";
  if (f === "png" || f === "webp" || f === "avif" || f === "tiff" || f === "gif") {
    return f;
  }
  return hasAlpha ? "png" : "jpeg";
}

export async function optimizeImagesCore(
  params: OptimizeImagesParams,
  onProgress?: ProgressCallback
): Promise<{
  success: boolean;
  message: string;
  outputPaths?: string[];
  totalOriginalBytes?: number;
  totalOptimizedBytes?: number;
}> {
  const {
    outputPath,
    outputDir,
    quality = 80,
    lossless = false,
    progressive = true,
    pngPalette = true,
    stripMetadata = true,
    targetFormat = "preserve",
    maxWidth,
    maxHeight,
  } = params;

  const sources = collectImageSources(params);
  if (sources.length === 0) {
    return {
      success: false,
      message:
        "At least one of imagePaths, urls, or base64Images must be provided.",
    };
  }

  const total = sources.length;
  const outputPaths: string[] = [];
  const reportLines: string[] = [];
  let totalOriginalBytes = 0;
  let totalOptimizedBytes = 0;

  for (let i = 0; i < sources.length; i++) {
    const item = sources[i];
    onProgress?.(i, total, `Optimizing ${item.name}...`);

    const loaded = await loadImage(item);
    if ("error" in loaded) return { success: false, message: loaded.error };

    let instance = createSharpInstance(loaded).rotate();
    const meta = await instance.metadata();

    if (maxWidth || maxHeight) {
      instance = instance.resize(maxWidth ?? null, maxHeight ?? null, {
        fit: "inside",
        withoutEnlargement: true,
      });
    }

    const effectiveFormat: TargetRasterFormat =
      targetFormat === "preserve"
        ? resolvePreservedFormat(loaded.format, Boolean(meta.hasAlpha))
        : targetFormat;

    const encoded = await encodeToTargetFormat(instance, effectiveFormat, {
      quality,
      lossless,
      progressive,
      pngPalette,
      keepMetadata: !stripMetadata,
      keepIcc: true,
    });

    const resolved = resolveOutputFilePath({
      index: i,
      total,
      name: item.name,
      sourceDir: item.sourceDir,
      originalPath: item.originalPath,
      outputPath,
      outputDir,
      suffix: "_optimized",
      ext: encoded.ext,
    });
    if (resolved.error || !resolved.filePath) {
      return {
        success: false,
        message: resolved.error ?? "Failed to resolve output path.",
      };
    }

    await ensureParentDir(resolved.filePath);
    await writeFile(resolved.filePath, encoded.buffer);
    outputPaths.push(resolved.filePath);

    const orig = loaded.originalBytes;
    const opt = encoded.buffer.length;
    totalOriginalBytes += orig;
    totalOptimizedBytes += opt;

    const savedPct = orig > 0 ? (((orig - opt) / orig) * 100).toFixed(1) : "0.0";
    reportLines.push(
      `${item.name} -> ${resolved.filePath}: ${formatBytes(orig)} -> ${formatBytes(opt)} (${savedPct}% saved)`
    );
  }

  onProgress?.(total, total, "Optimization complete.");

  const totalSaved = totalOriginalBytes - totalOptimizedBytes;
  const totalPct =
    totalOriginalBytes > 0
      ? ((totalSaved / totalOriginalBytes) * 100).toFixed(1)
      : "0.0";

  return {
    success: true,
    message:
      `Optimized ${total} image(s) (${formatBytes(totalOriginalBytes)} -> ${formatBytes(totalOptimizedBytes)}, ${totalPct}% saved):\n` +
      reportLines.join("\n"),
    outputPaths,
    totalOriginalBytes,
    totalOptimizedBytes,
  };
}

export function registerOptimizeImagesTool(server: McpServer) {
  server.registerTool(
    "optimize_images",
    {
      description:
        "Compresses and optimizes images in bulk (mozjpeg/progressive JPEG, palette-quantized PNG, WebP, AVIF) " +
        "with optional metadata stripping and max-dimension bounding. Reports exact byte and percentage savings.",
      inputSchema: OptimizeImagesSchema,
    },
    async (args) => {
      const result = await optimizeImagesCore(args);
      if (!result.success) return errorResult(result.message);
      return textResult(result.message);
    }
  );
}
