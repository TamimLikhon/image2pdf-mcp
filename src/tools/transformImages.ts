import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import type { McpServer } from "@modelcontextprotocol/server";
import { TransformImagesSchema } from "../utils/schemas/transformSchema.js";
import {
  collectImageSources,
  createSharpInstance,
  loadImage,
} from "../utils/imageLoader.js";
import {
  encodeToTargetFormat,
  ensureParentDir,
  errorResult,
  inferFormatFromPath,
  parseColorToRgba,
  resolveOutputFilePath,
  textResult,
  type ProgressCallback,
  type TargetRasterFormat,
} from "../utils/outputHelper.js";

export interface TransformImagesParams {
  imagePaths?: string[];
  urls?: string[];
  base64Images?: string[];
  outputPath?: string;
  outputDir?: string;
  outputFormat?: "preserve" | TargetRasterFormat;
  quality?: number;
  autoOrient?: boolean;
  cropRect?: { left: number; top: number; width: number; height: number };
  cropAspectRatio?: string;
  cropStrategy?: "center" | "attention" | "entropy";
  width?: number;
  height?: number;
  scalePercent?: number;
  maxDimension?: number;
  resizeFit?: "cover" | "contain" | "fill" | "inside" | "outside";
  withoutEnlargement?: boolean;
  rotate?: number;
  flipVertical?: boolean;
  flipHorizontal?: boolean;
  pad?: { top?: number; bottom?: number; left?: number; right?: number };
  padToAspectRatio?: string;
  padMode?: "solid" | "blur";
  background?: string;
}

function parseAspectRatio(ratioStr: string): { rw: number; rh: number } | null {
  const parts = ratioStr.split(/[:/x]/i).map((p) => Number(p.trim()));
  if (parts.length !== 2 || !parts[0] || !parts[1] || parts[0] <= 0 || parts[1] <= 0) {
    return null;
  }
  return { rw: parts[0], rh: parts[1] };
}

export async function transformImagesCore(
  params: TransformImagesParams,
  onProgress?: ProgressCallback
): Promise<{ success: boolean; message: string; outputPaths?: string[] }> {
  const {
    outputPath,
    outputDir,
    outputFormat = "preserve",
    quality = 90,
    autoOrient = true,
    cropRect,
    cropAspectRatio,
    cropStrategy = "center",
    width,
    height,
    scalePercent,
    maxDimension,
    resizeFit = "inside",
    withoutEnlargement = false,
    rotate,
    flipVertical = false,
    flipHorizontal = false,
    pad,
    padToAspectRatio,
    padMode = "solid",
    background = "#ffffff",
  } = params;

  const sources = collectImageSources(params);
  if (sources.length === 0) {
    return {
      success: false,
      message:
        "At least one of imagePaths, urls, or base64Images must be provided.",
    };
  }

  const parsedCropRatio = cropAspectRatio ? parseAspectRatio(cropAspectRatio) : null;
  if (cropAspectRatio && !parsedCropRatio) {
    return {
      success: false,
      message: `Invalid cropAspectRatio '${cropAspectRatio}'. Expected format like '16:9' or '1:1'.`,
    };
  }

  const parsedPadRatio = padToAspectRatio ? parseAspectRatio(padToAspectRatio) : null;
  if (padToAspectRatio && !parsedPadRatio) {
    return {
      success: false,
      message: `Invalid padToAspectRatio '${padToAspectRatio}'. Expected format like '1:1' or '9:16'.`,
    };
  }

  const bgRgba = parseColorToRgba(background);
  const total = sources.length;
  const outputPaths: string[] = [];
  const reportLines: string[] = [];

  for (let i = 0; i < sources.length; i++) {
    const item = sources[i];
    onProgress?.(i, total, `Transforming ${item.name}...`);

    const loaded = await loadImage(item);
    if ("error" in loaded) return { success: false, message: loaded.error };

    // Stage 1: Materialize base (auto-oriented) PNG buffer
    let basePipeline = createSharpInstance(loaded);
    if (autoOrient) basePipeline = basePipeline.rotate();
    let buf = await basePipeline.png().toBuffer();

    // Stage 2: Crop
    if (cropRect) {
      const meta = await sharp(buf).metadata();
      const curW = meta.width ?? 1;
      const curH = meta.height ?? 1;
      if (cropRect.left >= curW || cropRect.top >= curH) {
        return {
          success: false,
          message: `cropRect (${cropRect.left}, ${cropRect.top}) is outside ${item.name} bounds (${curW}x${curH}).`,
        };
      }
      const extractW = Math.min(cropRect.width, curW - cropRect.left);
      const extractH = Math.min(cropRect.height, curH - cropRect.top);
      buf = await sharp(buf)
        .extract({
          left: cropRect.left,
          top: cropRect.top,
          width: extractW,
          height: extractH,
        })
        .png()
        .toBuffer();
    } else if (parsedCropRatio) {
      const meta = await sharp(buf).metadata();
      const curW = meta.width ?? 1;
      const curH = meta.height ?? 1;
      const targetRatio = parsedCropRatio.rw / parsedCropRatio.rh;
      const curRatio = curW / curH;

      let targetW = curW;
      let targetH = curH;
      if (curRatio > targetRatio) {
        targetW = Math.max(1, Math.round(curH * targetRatio));
      } else {
        targetH = Math.max(1, Math.round(curW / targetRatio));
      }
      buf = await sharp(buf)
        .resize(targetW, targetH, { fit: "cover", position: cropStrategy })
        .png()
        .toBuffer();
    }

    // Stage 3: Resize
    if (scalePercent !== undefined) {
      const meta = await sharp(buf).metadata();
      const newW = Math.max(1, Math.round((meta.width ?? 1) * (scalePercent / 100)));
      const newH = Math.max(1, Math.round((meta.height ?? 1) * (scalePercent / 100)));
      buf = await sharp(buf).resize(newW, newH).png().toBuffer();
    } else if (maxDimension !== undefined) {
      buf = await sharp(buf)
        .resize(maxDimension, maxDimension, {
          fit: "inside",
          withoutEnlargement: true,
        })
        .png()
        .toBuffer();
    } else if (width !== undefined || height !== undefined) {
      buf = await sharp(buf)
        .resize(width ?? null, height ?? null, {
          fit: resizeFit,
          background: bgRgba,
          withoutEnlargement,
        })
        .png()
        .toBuffer();
    }

    // Stage 4: Rotate & Flip/Flop
    if ((rotate !== undefined && rotate !== 0) || flipVertical || flipHorizontal) {
      let rotPipe = sharp(buf);
      if (rotate !== undefined && rotate !== 0) {
        rotPipe = rotPipe.rotate(rotate, { background: bgRgba });
      }
      if (flipVertical) rotPipe = rotPipe.flip();
      if (flipHorizontal) rotPipe = rotPipe.flop();
      buf = await rotPipe.png().toBuffer();
    }

    // Stage 5: Pad / Border / Pad-to-aspect-ratio
    if (pad) {
      buf = await sharp(buf)
        .extend({
          top: pad.top ?? 0,
          bottom: pad.bottom ?? 0,
          left: pad.left ?? 0,
          right: pad.right ?? 0,
          background: bgRgba,
        })
        .png()
        .toBuffer();
    }

    if (parsedPadRatio) {
      const meta = await sharp(buf).metadata();
      const curW = meta.width ?? 1;
      const curH = meta.height ?? 1;
      const targetRatio = parsedPadRatio.rw / parsedPadRatio.rh;
      const curRatio = curW / curH;

      let canvasW = curW;
      let canvasH = curH;
      if (curRatio > targetRatio) {
        canvasH = Math.max(curH, Math.ceil(curW / targetRatio));
      } else if (curRatio < targetRatio) {
        canvasW = Math.max(curW, Math.ceil(curH * targetRatio));
      }

      if (padMode === "blur") {
        const blurredBg = await sharp(buf)
          .resize(canvasW, canvasH, { fit: "cover" })
          .blur(30)
          .png()
          .toBuffer();
        buf = await sharp(blurredBg)
          .composite([{ input: buf, gravity: "center" }])
          .png()
          .toBuffer();
      } else {
        buf = await sharp(buf)
          .resize(canvasW, canvasH, { fit: "contain", background: bgRgba })
          .png()
          .toBuffer();
      }
    }

    const finalMeta = await sharp(buf).metadata();

    let targetFmt: TargetRasterFormat;
    if (outputFormat !== "preserve") {
      targetFmt = outputFormat;
    } else if (outputPath && total === 1) {
      targetFmt = inferFormatFromPath(
        outputPath,
        loaded.format === "jpeg" ? "jpeg" : "png"
      );
    } else if (
      loaded.format === "jpeg" ||
      loaded.format === "png" ||
      loaded.format === "webp" ||
      loaded.format === "avif" ||
      loaded.format === "tiff" ||
      loaded.format === "gif" ||
      loaded.format === "bmp" ||
      loaded.format === "ico"
    ) {
      targetFmt = loaded.format;
    } else {
      targetFmt = finalMeta.hasAlpha ? "png" : "jpeg";
    }

    const encoded = await encodeToTargetFormat(sharp(buf), targetFmt, {
      quality,
      background,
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
      suffix: "_transformed",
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
    reportLines.push(
      `${item.name} -> ${resolved.filePath} (${finalMeta.width}x${finalMeta.height})`
    );
  }

  onProgress?.(total, total, "Transform complete.");
  return {
    success: true,
    message: `Transformed ${total} image(s):\n${reportLines.join("\n")}`,
    outputPaths,
  };
}

export function registerTransformImagesTool(server: McpServer) {
  server.registerTool(
    "transform_images",
    {
      description:
        "Bulk geometric image transformations: EXIF auto-orient, crop (exact pixel box, aspect ratio, or smart attention crop), " +
        "resize (pixels, percentage, or maxDimension), rotate, flip/flop, and padding/border (solid color or blurred backdrop).",
      inputSchema: TransformImagesSchema,
    },
    async (args) => {
      const result = await transformImagesCore(args);
      if (!result.success) return errorResult(result.message);
      return textResult(result.message);
    }
  );
}
