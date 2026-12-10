import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp, { type OverlayOptions } from "sharp";
import type { McpServer } from "@modelcontextprotocol/server";
import { MergeImagesSchema } from "../utils/schemas/mergeSchema.js";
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
  textResult,
  type ProgressCallback,
  type TargetRasterFormat,
} from "../utils/outputHelper.js";

export interface MergeImagesParams {
  imagePaths?: string[];
  urls?: string[];
  base64Images?: string[];
  outputPath?: string;
  outputFormat?: TargetRasterFormat;
  layout?: "horizontal" | "vertical" | "grid";
  columns?: number;
  gap?: number;
  padding?: number;
  background?: string;
  cellResize?: "fit_first" | "max" | "none";
  quality?: number;
}

interface PreparedTile {
  buffer: Buffer;
  width: number;
  height: number;
}

export async function mergeImagesCore(
  params: MergeImagesParams,
  onProgress?: ProgressCallback
): Promise<{
  success: boolean;
  message: string;
  outputPath?: string;
  width?: number;
  height?: number;
}> {
  const {
    outputPath,
    outputFormat,
    layout = "horizontal",
    columns,
    gap = 0,
    padding = 0,
    background = "transparent",
    cellResize = "fit_first",
    quality = 90,
  } = params;

  const sources = collectImageSources(params);
  if (sources.length < 2) {
    return {
      success: false,
      message: "At least 2 images must be provided to merge.",
    };
  }

  const resolvedFormat: TargetRasterFormat =
    outputFormat ?? inferFormatFromPath(outputPath, "png");
  const defaultExt = resolvedFormat === "jpeg" ? ".jpg" : `.${resolvedFormat}`;

  let finalPath: string;
  if (outputPath) {
    finalPath = resolve(outputPath);
  } else if (sources[0].sourceDir) {
    finalPath = resolve(sources[0].sourceDir, `merged_${layout}${defaultExt}`);
  } else {
    return {
      success: false,
      message:
        "outputPath is required when merging URLs or base64Images without local imagePaths.",
    };
  }

  const total = sources.length;
  const rawItems: PreparedTile[] = [];

  for (let i = 0; i < sources.length; i++) {
    const item = sources[i];
    onProgress?.(i, total, `Loading ${item.name}...`);
    const loaded = await loadImage(item);
    if ("error" in loaded) return { success: false, message: loaded.error };

    const pngBuf = await createSharpInstance(loaded).rotate().png().toBuffer();
    const meta = await sharp(pngBuf).metadata();
    rawItems.push({
      buffer: pngBuf,
      width: meta.width ?? 1,
      height: meta.height ?? 1,
    });
  }

  const firstW = rawItems[0].width;
  const firstH = rawItems[0].height;
  const maxW = Math.max(...rawItems.map((x) => x.width));
  const maxH = Math.max(...rawItems.map((x) => x.height));

  const tiles: PreparedTile[] = [];
  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i];
    let targetW: number | null = null;
    let targetH: number | null = null;
    let fit: "cover" | "contain" | "inside" = "cover";

    if (cellResize === "fit_first") {
      if (layout === "horizontal") {
        targetH = firstH;
      } else if (layout === "vertical") {
        targetW = firstW;
      } else {
        targetW = firstW;
        targetH = firstH;
      }
    } else if (cellResize === "max") {
      if (layout === "horizontal") {
        targetH = maxH;
      } else if (layout === "vertical") {
        targetW = maxW;
      } else {
        targetW = maxW;
        targetH = maxH;
        fit = "contain";
      }
    }

    if (targetW !== null || targetH !== null) {
      const resized = await sharp(item.buffer)
        .resize(targetW, targetH, {
          fit,
          background: parseColorToRgba(background),
        })
        .png()
        .toBuffer();
      const meta = await sharp(resized).metadata();
      tiles.push({
        buffer: resized,
        width: meta.width ?? 1,
        height: meta.height ?? 1,
      });
    } else {
      tiles.push(item);
    }
  }

  let canvasW = 0;
  let canvasH = 0;
  const overlays: OverlayOptions[] = [];

  if (layout === "horizontal") {
    const innerH = Math.max(...tiles.map((t) => t.height));
    const innerW =
      tiles.reduce((acc, t) => acc + t.width, 0) + gap * (tiles.length - 1);
    canvasW = innerW + padding * 2;
    canvasH = innerH + padding * 2;

    let x = padding;
    for (const t of tiles) {
      const y = padding + Math.floor((innerH - t.height) / 2);
      overlays.push({ input: t.buffer, left: x, top: y });
      x += t.width + gap;
    }
  } else if (layout === "vertical") {
    const innerW = Math.max(...tiles.map((t) => t.width));
    const innerH =
      tiles.reduce((acc, t) => acc + t.height, 0) + gap * (tiles.length - 1);
    canvasW = innerW + padding * 2;
    canvasH = innerH + padding * 2;

    let y = padding;
    for (const t of tiles) {
      const x = padding + Math.floor((innerW - t.width) / 2);
      overlays.push({ input: t.buffer, left: x, top: y });
      y += t.height + gap;
    }
  } else {
    const cols = columns ?? Math.ceil(Math.sqrt(tiles.length));
    const rows = Math.ceil(tiles.length / cols);
    const colWidths = new Array<number>(cols).fill(0);
    const rowHeights = new Array<number>(rows).fill(0);

    for (let idx = 0; idx < tiles.length; idx++) {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      colWidths[c] = Math.max(colWidths[c], tiles[idx].width);
      rowHeights[r] = Math.max(rowHeights[r], tiles[idx].height);
    }

    const innerW =
      colWidths.reduce((a, b) => a + b, 0) + gap * Math.max(0, cols - 1);
    const innerH =
      rowHeights.reduce((a, b) => a + b, 0) + gap * Math.max(0, rows - 1);
    canvasW = innerW + padding * 2;
    canvasH = innerH + padding * 2;

    const colOffsets: number[] = [];
    let curX = padding;
    for (let c = 0; c < cols; c++) {
      colOffsets.push(curX);
      curX += colWidths[c] + gap;
    }

    const rowOffsets: number[] = [];
    let curY = padding;
    for (let r = 0; r < rows; r++) {
      rowOffsets.push(curY);
      curY += rowHeights[r] + gap;
    }

    for (let idx = 0; idx < tiles.length; idx++) {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const t = tiles[idx];
      const left = colOffsets[c] + Math.floor((colWidths[c] - t.width) / 2);
      const top = rowOffsets[r] + Math.floor((rowHeights[r] - t.height) / 2);
      overlays.push({ input: t.buffer, left, top });
    }
  }

  onProgress?.(total, total, "Compositing merged image...");
  const canvas = sharp({
    create: {
      width: Math.max(1, canvasW),
      height: Math.max(1, canvasH),
      channels: 4,
      background: parseColorToRgba(background),
    },
  }).composite(overlays);

  const encoded = await encodeToTargetFormat(canvas, resolvedFormat, {
    quality,
    background: background === "transparent" ? "#ffffff" : background,
    keepIcc: true,
  });

  await ensureParentDir(finalPath);
  await writeFile(finalPath, encoded.buffer);

  return {
    success: true,
    message: `Merged ${tiles.length} image(s) (${layout}, ${canvasW}x${canvasH}) at: ${finalPath}`,
    outputPath: finalPath,
    width: canvasW,
    height: canvasH,
  };
}

export function registerMergeImagesTool(server: McpServer) {
  server.registerTool(
    "merge_images",
    {
      description:
        "Combines 2 or more images into a single image using 'horizontal', 'vertical', or 'grid' collage layout, " +
        "with configurable columns, gap, outer padding, background color, and cell normalization.",
      inputSchema: MergeImagesSchema,
    },
    async (args) => {
      const result = await mergeImagesCore(args);
      if (!result.success) return errorResult(result.message);
      return textResult(result.message);
    }
  );
}
