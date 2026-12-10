import { writeFile } from "node:fs/promises";
import sharp, { type OverlayOptions } from "sharp";
import type { McpServer } from "@modelcontextprotocol/server";
import { EditImagesSchema } from "../utils/schemas/editSchema.js";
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

export type Gravity =
  | "center"
  | "north"
  | "northeast"
  | "east"
  | "southeast"
  | "south"
  | "southwest"
  | "west"
  | "northwest";

export interface RedactRegion {
  left: number;
  top: number;
  width: number;
  height: number;
  mode?: "blur" | "pixelate" | "fill";
  strength?: number;
  fillColor?: string;
}

export interface EditImagesParams {
  imagePaths?: string[];
  urls?: string[];
  base64Images?: string[];
  outputPath?: string;
  outputDir?: string;
  outputFormat?: "preserve" | TargetRasterFormat;
  quality?: number;
  watermarkText?: string;
  watermarkImagePath?: string;
  watermarkPosition?: Gravity;
  watermarkOpacity?: number;
  watermarkScale?: number;
  watermarkColor?: string;
  watermarkMargin?: number;
  watermarkTile?: boolean;
  redactRegions?: RedactRegion[];
  grayscale?: boolean;
  sepia?: boolean;
  negate?: boolean;
  brightness?: number;
  saturation?: number;
  hue?: number;
  contrast?: number;
  tint?: string;
  sharpen?: boolean;
  blurSigma?: number;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildTextWatermarkSvg(
  text: string,
  baseWidth: number,
  options: {
    scale: number;
    color: string;
    opacity: number;
    margin: number;
  }
): Buffer {
  const fontSize = Math.max(14, Math.round(baseWidth * options.scale * 0.24));
  const approxTextW = Math.ceil(text.length * fontSize * 0.62);
  const padX = options.margin + 12;
  const padY = options.margin + 8;
  const svgW = Math.max(60, approxTextW + padX * 2);
  const svgH = Math.max(40, Math.ceil(fontSize * 1.4) + padY * 2);
  const escaped = escapeXml(text);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}">
    <text x="50%" y="50%" dominant-baseline="central" text-anchor="middle"
      font-family="Arial, Helvetica, sans-serif" font-weight="bold" font-size="${fontSize}"
      fill="${escapeXml(options.color)}" fill-opacity="${options.opacity}"
      stroke="#000000" stroke-opacity="${Math.min(0.4, options.opacity * 0.5)}" stroke-width="${Math.max(1, Math.round(fontSize * 0.04))}"
      paint-order="stroke">${escaped}</text>
  </svg>`;
  return Buffer.from(svg, "utf8");
}

async function applyOpacityAndMargin(
  imgBuf: Buffer,
  opacity: number,
  margin: number
): Promise<Buffer> {
  const { data, info } = await sharp(imgBuf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const out = Buffer.from(data);
  for (let i = 3; i < out.length; i += 4) {
    out[i] = Math.round(out[i] * opacity);
  }

  let pipe = sharp(out, {
    raw: { width: info.width, height: info.height, channels: 4 },
  });

  if (margin > 0) {
    pipe = pipe.extend({
      top: margin,
      bottom: margin,
      left: margin,
      right: margin,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    });
  }
  return pipe.png().toBuffer();
}

export async function editImagesCore(
  params: EditImagesParams,
  onProgress?: ProgressCallback
): Promise<{ success: boolean; message: string; outputPaths?: string[] }> {
  const {
    outputPath,
    outputDir,
    outputFormat = "preserve",
    quality = 90,
    watermarkText,
    watermarkImagePath,
    watermarkPosition = "southeast",
    watermarkOpacity = 0.45,
    watermarkScale = 0.22,
    watermarkColor = "#ffffff",
    watermarkMargin = 24,
    watermarkTile = false,
    redactRegions,
    grayscale = false,
    sepia = false,
    negate = false,
    brightness,
    saturation,
    hue,
    contrast,
    tint,
    sharpen = false,
    blurSigma,
  } = params;

  const sources = collectImageSources(params);
  if (sources.length === 0) {
    return {
      success: false,
      message:
        "At least one of imagePaths, urls, or base64Images must be provided.",
    };
  }

  let loadedWatermarkLogo: Awaited<ReturnType<typeof loadImage>> | null = null;
  if (watermarkImagePath) {
    loadedWatermarkLogo = await loadImage({
      source: watermarkImagePath,
      sourceType: "path",
      name: "watermark",
    });
    if ("error" in loadedWatermarkLogo) {
      return { success: false, message: loadedWatermarkLogo.error };
    }
  }

  const total = sources.length;
  const outputPaths: string[] = [];
  const reportLines: string[] = [];

  for (let i = 0; i < sources.length; i++) {
    const item = sources[i];
    onProgress?.(i, total, `Editing ${item.name}...`);

    const loaded = await loadImage(item);
    if ("error" in loaded) return { success: false, message: loaded.error };

    let buf = await createSharpInstance(loaded).rotate().png().toBuffer();
    const meta = await sharp(buf).metadata();
    const curW = meta.width ?? 1;
    const curH = meta.height ?? 1;

    // Stage 1: Privacy Redaction
    if (redactRegions && redactRegions.length > 0) {
      const overlays: OverlayOptions[] = [];
      for (const region of redactRegions) {
        if (region.left >= curW || region.top >= curH) continue;
        const rW = Math.min(region.width, curW - region.left);
        const rH = Math.min(region.height, curH - region.top);
        if (rW <= 0 || rH <= 0) continue;

        const mode = region.mode ?? "blur";
        const strength = region.strength ?? 20;

        if (mode === "fill") {
          const fillBuf = await sharp({
            create: {
              width: rW,
              height: rH,
              channels: 4,
              background: parseColorToRgba(region.fillColor ?? "#000000"),
            },
          })
            .png()
            .toBuffer();
          overlays.push({ input: fillBuf, left: region.left, top: region.top });
        } else if (mode === "pixelate") {
          const blockSize = Math.max(2, Math.round(strength));
          const smallW = Math.max(1, Math.round(rW / blockSize));
          const smallH = Math.max(1, Math.round(rH / blockSize));
          const tinyBuf = await sharp(buf)
            .extract({ left: region.left, top: region.top, width: rW, height: rH })
            .resize(smallW, smallH, { kernel: "nearest" })
            .png()
            .toBuffer();
          const pixBuf = await sharp(tinyBuf)
            .resize(rW, rH, { kernel: "nearest", fit: "fill" })
            .png()
            .toBuffer();
          overlays.push({ input: pixBuf, left: region.left, top: region.top });
        } else {
          const blurBuf = await sharp(buf)
            .extract({ left: region.left, top: region.top, width: rW, height: rH })
            .blur(Math.max(0.5, strength))
            .png()
            .toBuffer();
          overlays.push({ input: blurBuf, left: region.left, top: region.top });
        }
      }

      if (overlays.length > 0) {
        buf = await sharp(buf).composite(overlays).png().toBuffer();
      }
    }

    // Stage 2: Color & Tone Filters
    const hasFilters =
      grayscale ||
      sepia ||
      negate ||
      brightness !== undefined ||
      saturation !== undefined ||
      hue !== undefined ||
      contrast !== undefined ||
      tint !== undefined ||
      sharpen ||
      blurSigma !== undefined;

    if (hasFilters) {
      let pipe = sharp(buf);
      if (grayscale) pipe = pipe.grayscale();
      if (sepia) {
        pipe = pipe.recomb([
          [0.3588, 0.7044, 0.1368],
          [0.299, 0.587, 0.114],
          [0.2392, 0.4696, 0.0912],
        ]);
      }
      if (negate) pipe = pipe.negate({ alpha: false });
      if (
        brightness !== undefined ||
        saturation !== undefined ||
        hue !== undefined
      ) {
        pipe = pipe.modulate({ brightness, saturation, hue });
      }
      if (contrast !== undefined) {
        pipe = pipe.linear(contrast, -(128 * contrast) + 128);
      }
      if (tint) pipe = pipe.tint(parseColorToRgba(tint));
      if (sharpen) pipe = pipe.sharpen();
      if (blurSigma !== undefined) pipe = pipe.blur(blurSigma);
      buf = await pipe.png().toBuffer();
    }

    // Stage 3: Watermark
    if (watermarkText || loadedWatermarkLogo) {
      const wmOverlays: OverlayOptions[] = [];

      if (watermarkText) {
        const svgBuf = buildTextWatermarkSvg(watermarkText, curW, {
          scale: watermarkScale,
          color: watermarkColor,
          opacity: watermarkOpacity,
          margin: watermarkMargin,
        });
        wmOverlays.push({
          input: svgBuf,
          gravity: watermarkTile ? undefined : watermarkPosition,
          tile: watermarkTile,
        });
      }

      if (loadedWatermarkLogo && !("error" in loadedWatermarkLogo)) {
        const targetWmW = Math.max(16, Math.round(curW * watermarkScale));
        const resizedLogo = await createSharpInstance(loadedWatermarkLogo)
          .rotate()
          .resize(targetWmW, null, { fit: "inside", withoutEnlargement: false })
          .png()
          .toBuffer();
        const styledLogo = await applyOpacityAndMargin(
          resizedLogo,
          watermarkOpacity,
          watermarkMargin
        );
        wmOverlays.push({
          input: styledLogo,
          gravity: watermarkTile ? undefined : watermarkPosition,
          tile: watermarkTile,
        });
      }

      if (wmOverlays.length > 0) {
        buf = await sharp(buf).composite(wmOverlays).png().toBuffer();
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
      suffix: "_edited",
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
    reportLines.push(`${item.name} -> ${resolved.filePath}`);
  }

  onProgress?.(total, total, "Edit complete.");
  return {
    success: true,
    message: `Edited ${total} image(s):\n${reportLines.join("\n")}`,
    outputPaths,
  };
}

export function registerEditImagesTool(server: McpServer) {
  server.registerTool(
    "edit_images",
    {
      description:
        "Applies visual edits to images in bulk: text or image/logo watermarking (9-point gravity or tiled), " +
        "privacy region redaction (blur, pixelate, or solid fill), and color/tone filters " +
        "(grayscale, sepia, negate, brightness, saturation, hue, contrast, tint, sharpen, blur).",
      inputSchema: EditImagesSchema,
    },
    async (args) => {
      const result = await editImagesCore(args);
      if (!result.success) return errorResult(result.message);
      return textResult(result.message);
    }
  );
}
