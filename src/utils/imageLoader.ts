import { readFile, stat } from "node:fs/promises";
import { basename, dirname, extname, resolve } from "node:path";
import sharp, { type Sharp } from "sharp";
import heicDecode from "heic-decode";
import { decodeBmpToRgba } from "./bmpCodec.js";
import { decodeIcoToImage, isIcoBuffer } from "./icoCodec.js";

export interface ImageSourceInputs {
  imagePaths?: string[];
  urls?: string[];
  base64Images?: string[];
}

export interface ImageSourceItem {
  source: string;
  sourceType: "path" | "url" | "base64";
  name: string;
  sourceDir?: string;
  originalPath?: string;
}

export type SharpInputData =
  | Buffer
  | { raw: Buffer; width: number; height: number; channels: 4 };

export interface LoadedImage {
  buffer: Buffer;
  sharpInput: SharpInputData;
  format: string;
  originalBytes: number;
  name: string;
  sourceDir?: string;
  originalPath?: string;
  svgDensity?: number;
}

function sanitizeBaseName(name: string, fallback: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

export function collectImageSources(inputs: ImageSourceInputs): ImageSourceItem[] {
  const items: ImageSourceItem[] = [];

  if (inputs.imagePaths) {
    for (let i = 0; i < inputs.imagePaths.length; i++) {
      const p = inputs.imagePaths[i];
      const resolved = resolve(p);
      const name = sanitizeBaseName(
        basename(resolved, extname(resolved)),
        `image_${i + 1}`
      );
      items.push({
        source: p,
        sourceType: "path",
        name,
        sourceDir: dirname(resolved),
        originalPath: resolved,
      });
    }
  }

  if (inputs.urls) {
    for (let i = 0; i < inputs.urls.length; i++) {
      const u = inputs.urls[i];
      let urlName = `url_image_${i + 1}`;
      try {
        const pathname = new URL(u).pathname;
        const base = basename(pathname, extname(pathname));
        urlName = sanitizeBaseName(base, urlName);
      } catch {
        // keep fallback
      }
      items.push({
        source: u,
        sourceType: "url",
        name: urlName,
      });
    }
  }

  if (inputs.base64Images) {
    for (let i = 0; i < inputs.base64Images.length; i++) {
      items.push({
        source: inputs.base64Images[i],
        sourceType: "base64",
        name: `image_${i + 1}`,
      });
    }
  }

  return items;
}

function isHeicBuffer(buffer: Buffer, ext: string): boolean {
  if (buffer.length > 12 && buffer.toString("ascii", 4, 8) === "ftyp") {
    const brand = buffer.toString("ascii", 8, 12).toLowerCase();
    if (["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(brand)) {
      return true;
    }
    if (brand === "avif" || brand === "avis") {
      return false;
    }
  }
  return ext === ".heic" || ext === ".heif";
}

function isBmpBuffer(buffer: Buffer): boolean {
  return buffer.length > 54 && buffer[0] === 0x42 && buffer[1] === 0x4d;
}

function isSvgBuffer(buffer: Buffer, ext: string): boolean {
  if (ext === ".svg" || ext === ".svgz") return true;
  const head = buffer.subarray(0, Math.min(512, buffer.length)).toString("utf8").trimStart();
  return (
    head.startsWith("<svg") ||
    (head.startsWith("<?xml") && head.toLowerCase().includes("<svg"))
  );
}

export async function loadImage(
  item: ImageSourceItem,
  opts?: { svgDensity?: number }
): Promise<LoadedImage | { error: string }> {
  let buffer: Buffer;
  let hintExt = "";

  if (item.sourceType === "path") {
    const p = resolve(item.source);
    try {
      const s = await stat(p);
      if (!s.isFile()) return { error: `Not a file: ${p}` };
    } catch {
      return { error: `File not found: ${p}` };
    }
    buffer = await readFile(p);
    hintExt = extname(p).toLowerCase();
  } else if (item.sourceType === "url") {
    let response: Response;
    try {
      response = await fetch(item.source);
    } catch (err) {
      return {
        error: `Failed to fetch ${item.source}: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    if (!response.ok) {
      return { error: `Failed to fetch ${item.source}: HTTP ${response.status}` };
    }
    buffer = Buffer.from(await response.arrayBuffer());
    try {
      hintExt = extname(new URL(item.source).pathname).toLowerCase();
    } catch {
      hintExt = "";
    }
  } else {
    const match = item.source.match(/^data:([^;]+);base64,/i);
    if (match) {
      const mime = match[1].toLowerCase();
      if (mime.includes("svg")) hintExt = ".svg";
      else if (mime.includes("heic") || mime.includes("heif")) hintExt = ".heic";
      else if (mime.includes("bmp")) hintExt = ".bmp";
      else if (mime.includes("icon")) hintExt = ".ico";
    }
    const clean = item.source.replace(/^data:[^;]+;base64,/i, "").trim();
    buffer = Buffer.from(clean, "base64");
  }

  if (buffer.length === 0) {
    return { error: `Empty image data for ${item.name}` };
  }

  try {
    if (isHeicBuffer(buffer, hintExt)) {
      const decoded = await heicDecode({ buffer });
      return {
        buffer,
        sharpInput: {
          raw: Buffer.from(decoded.data),
          width: decoded.width,
          height: decoded.height,
          channels: 4,
        },
        format: "heic",
        originalBytes: buffer.length,
        name: item.name,
        sourceDir: item.sourceDir,
        originalPath: item.originalPath,
      };
    }

    if (isBmpBuffer(buffer)) {
      const decoded = decodeBmpToRgba(buffer);
      return {
        buffer,
        sharpInput: {
          raw: decoded.data,
          width: decoded.width,
          height: decoded.height,
          channels: 4,
        },
        format: "bmp",
        originalBytes: buffer.length,
        name: item.name,
        sourceDir: item.sourceDir,
        originalPath: item.originalPath,
      };
    }

    if (hintExt === ".ico" || hintExt === ".cur" || isIcoBuffer(buffer)) {
      const decoded = decodeIcoToImage(buffer);
      if ("pngBuffer" in decoded) {
        return {
          buffer,
          sharpInput: decoded.pngBuffer,
          format: "ico",
          originalBytes: buffer.length,
          name: item.name,
          sourceDir: item.sourceDir,
          originalPath: item.originalPath,
        };
      }
      return {
        buffer,
        sharpInput: {
          raw: decoded.rgba,
          width: decoded.width,
          height: decoded.height,
          channels: 4,
        },
        format: "ico",
        originalBytes: buffer.length,
        name: item.name,
        sourceDir: item.sourceDir,
        originalPath: item.originalPath,
      };
    }

    if (isSvgBuffer(buffer, hintExt)) {
      const svgDensity = opts?.svgDensity ?? 300;
      return {
        buffer,
        sharpInput: buffer,
        format: "svg",
        originalBytes: buffer.length,
        name: item.name,
        sourceDir: item.sourceDir,
        originalPath: item.originalPath,
        svgDensity,
      };
    }

    const meta = await sharp(buffer).metadata();
    return {
      buffer,
      sharpInput: buffer,
      format: meta.format ?? (hintExt.replace(".", "") || "png"),
      originalBytes: buffer.length,
      name: item.name,
      sourceDir: item.sourceDir,
      originalPath: item.originalPath,
    };
  } catch (err) {
    return {
      error: `Failed to decode image (${item.name}): ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function createSharpInstance(loaded: LoadedImage): Sharp {
  if (!Buffer.isBuffer(loaded.sharpInput)) {
    const { raw, width, height, channels } = loaded.sharpInput;
    return sharp(raw, { raw: { width, height, channels } });
  }
  if (loaded.format === "svg") {
    return sharp(loaded.sharpInput, { density: loaded.svgDensity ?? 300 });
  }
  return sharp(loaded.sharpInput);
}

export async function toMaterializedPngBuffer(
  instance: Sharp
): Promise<Buffer> {
  return instance.png().toBuffer();
}
