import { mkdir } from "node:fs/promises";
import { dirname, extname, parse, resolve } from "node:path";
import sharp, { type Sharp } from "sharp";
import { encodeRgbaToBmp } from "./bmpCodec.js";
import { encodePngsToIco } from "./icoCodec.js";

export type TargetRasterFormat =
  | "jpeg"
  | "jpg"
  | "png"
  | "webp"
  | "avif"
  | "tiff"
  | "gif"
  | "bmp"
  | "ico";

export type ProgressCallback = (
  current: number,
  total: number,
  message: string
) => void;

export function errorResult(text: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text }],
  };
}

export function textResult(text: string) {
  return {
    content: [{ type: "text" as const, text }],
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseColorToRgba(color: string): {
  r: number;
  g: number;
  b: number;
  alpha: number;
} {
  const c = color.trim().toLowerCase();
  if (c === "transparent") return { r: 0, g: 0, b: 0, alpha: 0 };
  if (c === "white") return { r: 255, g: 255, b: 255, alpha: 1 };
  if (c === "black") return { r: 0, g: 0, b: 0, alpha: 1 };
  if (c === "red") return { r: 255, g: 0, b: 0, alpha: 1 };
  if (c === "green") return { r: 0, g: 128, b: 0, alpha: 1 };
  if (c === "blue") return { r: 0, g: 0, b: 255, alpha: 1 };

  const hex = c.startsWith("#") ? c.slice(1) : "";
  if (hex.length === 3 || hex.length === 4) {
    const r = parseInt(hex[0] + hex[0], 16);
    const g = parseInt(hex[1] + hex[1], 16);
    const b = parseInt(hex[2] + hex[2], 16);
    const alpha = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
    if (![r, g, b, alpha].some(Number.isNaN)) return { r, g, b, alpha };
  }
  if (hex.length === 6 || hex.length === 8) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const alpha =
      hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    if (![r, g, b, alpha].some(Number.isNaN)) return { r, g, b, alpha };
  }

  const rgbaMatch = c.match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/
  );
  if (rgbaMatch) {
    return {
      r: Math.min(255, Math.max(0, Number(rgbaMatch[1]))),
      g: Math.min(255, Math.max(0, Number(rgbaMatch[2]))),
      b: Math.min(255, Math.max(0, Number(rgbaMatch[3]))),
      alpha:
        rgbaMatch[4] !== undefined
          ? Math.min(1, Math.max(0, Number(rgbaMatch[4])))
          : 1,
    };
  }

  return { r: 255, g: 255, b: 255, alpha: 1 };
}

export function normalizeFormat(
  format: string
): "jpeg" | "png" | "webp" | "avif" | "tiff" | "gif" | "bmp" | "ico" {
  const f = format.toLowerCase();
  if (f === "jpg" || f === "jpeg") return "jpeg";
  if (f === "tif" || f === "tiff") return "tiff";
  if (f === "png" || f === "webp" || f === "avif" || f === "gif" || f === "bmp" || f === "ico") {
    return f;
  }
  return "png";
}

export function formatToExtension(format: string): string {
  const f = normalizeFormat(format);
  if (f === "jpeg") return ".jpg";
  if (f === "tiff") return ".tif";
  return `.${f}`;
}

export function formatToMime(format: string): string {
  const f = normalizeFormat(format);
  if (f === "ico") return "image/x-icon";
  return `image/${f}`;
}

export function inferFormatFromPath(
  filePath: string | undefined,
  fallback: TargetRasterFormat = "png"
): TargetRasterFormat {
  if (!filePath) return fallback;
  const ext = extname(filePath).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "jpeg";
  if (ext === ".png") return "png";
  if (ext === ".webp") return "webp";
  if (ext === ".avif") return "avif";
  if (ext === ".tif" || ext === ".tiff") return "tiff";
  if (ext === ".gif") return "gif";
  if (ext === ".bmp") return "bmp";
  if (ext === ".ico") return "ico";
  return fallback;
}

export function resolveOutputFilePath(params: {
  index: number;
  total: number;
  name: string;
  sourceDir?: string;
  originalPath?: string;
  outputPath?: string;
  outputDir?: string;
  suffix?: string;
  ext: string;
}): { filePath?: string; error?: string } {
  const {
    index,
    total,
    name,
    sourceDir,
    originalPath,
    outputPath,
    outputDir,
    suffix = "",
    ext,
  } = params;

  const normalizedExt = ext.startsWith(".") ? ext : `.${ext}`;

  if (outputPath && total === 1 && !outputDir) {
    const resolved = resolve(outputPath);
    if (extname(resolved) === "") {
      return { filePath: resolve(resolved, `${name}${suffix}${normalizedExt}`) };
    }
    return { filePath: resolved };
  }

  if (outputDir) {
    const dir = resolve(outputDir);
    let candidate = resolve(dir, `${name}${suffix}${normalizedExt}`);
    if (originalPath && candidate.toLowerCase() === originalPath.toLowerCase()) {
      candidate = resolve(dir, `${name}${suffix || "_out"}${normalizedExt}`);
    }
    return { filePath: candidate };
  }

  if (outputPath) {
    const resolved = resolve(outputPath);
    if (extname(resolved) === "") {
      return { filePath: resolve(resolved, `${name}${suffix}${normalizedExt}`) };
    }
    const parsed = parse(resolved);
    return {
      filePath: resolve(
        parsed.dir,
        `${parsed.name}_${index + 1}${parsed.ext || normalizedExt}`
      ),
    };
  }

  if (sourceDir) {
    let candidate = resolve(sourceDir, `${name}${suffix}${normalizedExt}`);
    if (originalPath && candidate.toLowerCase() === originalPath.toLowerCase()) {
      candidate = resolve(sourceDir, `${name}${suffix || "_out"}${normalizedExt}`);
    }
    return { filePath: candidate };
  }

  return {
    error:
      "outputPath or outputDir is required when processing URLs or base64 images without local imagePaths.",
  };
}

export async function ensureParentDir(filePath: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
}

export interface EncodeOptions {
  quality?: number;
  lossless?: boolean;
  progressive?: boolean;
  pngPalette?: boolean;
  background?: string;
  icoSizes?: number[];
  keepMetadata?: boolean;
  keepIcc?: boolean;
  density?: number;
}

export async function encodeToTargetFormat(
  instance: Sharp,
  targetFormat: TargetRasterFormat,
  options: EncodeOptions = {}
): Promise<{ buffer: Buffer; ext: string; mime: string }> {
  const fmt = normalizeFormat(targetFormat);
  const {
    quality = 90,
    lossless = false,
    progressive = true,
    pngPalette = false,
    background = "#ffffff",
    icoSizes = [16, 32, 48, 64, 128, 256],
    keepMetadata = false,
    keepIcc = true,
    density,
  } = options;

  let pipeline = instance;
  if (keepMetadata) {
    pipeline = pipeline.keepMetadata();
  } else if (keepIcc) {
    pipeline = pipeline.keepIccProfile();
  }
  if (density !== undefined) {
    pipeline = pipeline.withMetadata({ density });
  }

  if (fmt === "ico") {
    const basePng = await pipeline.png().toBuffer();
    const validSizes = Array.from(
      new Set(icoSizes.filter((s) => Number.isInteger(s) && s >= 1 && s <= 256))
    ).sort((a, b) => a - b);
    const sizes = validSizes.length > 0 ? validSizes : [16, 32, 48, 64, 128, 256];

    const entries = await Promise.all(
      sizes.map(async (size) => {
        const pngBuffer = await sharp(basePng)
          .resize(size, size, {
            fit: "contain",
            background: { r: 0, g: 0, b: 0, alpha: 0 },
          })
          .png()
          .toBuffer();
        return { pngBuffer, width: size, height: size };
      })
    );

    return {
      buffer: encodePngsToIco(entries),
      ext: ".ico",
      mime: "image/x-icon",
    };
  }

  if (fmt === "bmp") {
    const bg = parseColorToRgba(background);
    const { data, info } = await pipeline
      .flatten({ background: { r: bg.r, g: bg.g, b: bg.b } })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    return {
      buffer: encodeRgbaToBmp(data, info.width, info.height, false),
      ext: ".bmp",
      mime: "image/bmp",
    };
  }

  if (fmt === "jpeg") {
    const bg = parseColorToRgba(background);
    const buffer = await pipeline
      .flatten({ background: { r: bg.r, g: bg.g, b: bg.b } })
      .jpeg({ quality, progressive, mozjpeg: true })
      .toBuffer();
    return { buffer, ext: ".jpg", mime: "image/jpeg" };
  }

  if (fmt === "png") {
    const buffer = await pipeline
      .png({
        compressionLevel: 9,
        palette: pngPalette,
        quality: pngPalette ? quality : undefined,
      })
      .toBuffer();
    return { buffer, ext: ".png", mime: "image/png" };
  }

  if (fmt === "webp") {
    const buffer = await pipeline
      .webp({ quality, lossless, effort: 5 })
      .toBuffer();
    return { buffer, ext: ".webp", mime: "image/webp" };
  }

  if (fmt === "avif") {
    const buffer = await pipeline
      .avif({ quality, lossless, effort: 5 })
      .toBuffer();
    return { buffer, ext: ".avif", mime: "image/avif" };
  }

  if (fmt === "tiff") {
    const buffer = await pipeline
      .tiff({ quality, compression: lossless ? "lzw" : "jpeg" })
      .toBuffer();
    return { buffer, ext: ".tif", mime: "image/tiff" };
  }

  // gif
  const buffer = await pipeline.gif().toBuffer();
  return { buffer, ext: ".gif", mime: "image/gif" };
}
