import { writeFile } from "node:fs/promises";
import type { McpServer } from "@modelcontextprotocol/server";
import { ConvertFormatSchema } from "../utils/schemas/convertFormatSchema.js";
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

export type ConvertTargetFormat =
  | TargetRasterFormat
  | "base64"
  | "data_uri";

export interface ConvertFormatParams {
  imagePaths?: string[];
  urls?: string[];
  base64Images?: string[];
  targetFormat: ConvertTargetFormat;
  outputPath?: string;
  outputDir?: string;
  quality?: number;
  lossless?: boolean;
  background?: string;
  svgDensity?: number;
  icoSizes?: number[];
  base64Format?: "png" | "jpeg" | "webp";
}

export async function convertImageFormatCore(
  params: ConvertFormatParams,
  onProgress?: ProgressCallback
): Promise<{
  success: boolean;
  message: string;
  outputPaths?: string[];
  base64Outputs?: string[];
}> {
  const {
    targetFormat,
    outputPath,
    outputDir,
    quality = 90,
    lossless = false,
    background = "#ffffff",
    svgDensity = 300,
    icoSizes = [16, 32, 48, 64, 128, 256],
    base64Format = "png",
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
  const base64Outputs: string[] = [];
  const summaryLines: string[] = [];

  for (let i = 0; i < sources.length; i++) {
    const item = sources[i];
    onProgress?.(i, total, `Converting ${item.name} to ${targetFormat}...`);

    const loaded = await loadImage(item, { svgDensity });
    if ("error" in loaded) return { success: false, message: loaded.error };

    const instance = createSharpInstance(loaded).rotate();

    if (targetFormat === "base64" || targetFormat === "data_uri") {
      const encoded = await encodeToTargetFormat(instance, base64Format, {
        quality,
        lossless,
        background,
        keepIcc: true,
      });
      const b64 = encoded.buffer.toString("base64");
      const outStr =
        targetFormat === "data_uri"
          ? `data:${encoded.mime};base64,${b64}`
          : b64;
      base64Outputs.push(outStr);

      if (outputPath || outputDir) {
        const resolved = resolveOutputFilePath({
          index: i,
          total,
          name: item.name,
          sourceDir: item.sourceDir,
          originalPath: item.originalPath,
          outputPath,
          outputDir,
          suffix: targetFormat === "data_uri" ? "_datauri" : "_base64",
          ext: ".txt",
        });
        if (resolved.filePath) {
          await ensureParentDir(resolved.filePath);
          await writeFile(resolved.filePath, outStr, "utf8");
          outputPaths.push(resolved.filePath);
          summaryLines.push(`${item.name} -> ${resolved.filePath} (${outStr.length} chars)`);
          continue;
        }
      }

      summaryLines.push(`${item.name} -> ${targetFormat} (${outStr.length} chars)`);
      continue;
    }

    const encoded = await encodeToTargetFormat(instance, targetFormat, {
      quality,
      lossless,
      background,
      icoSizes,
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
      suffix: "",
      ext: encoded.ext,
    });
    if (resolved.error || !resolved.filePath) {
      return { success: false, message: resolved.error ?? "Failed to resolve output path." };
    }

    await ensureParentDir(resolved.filePath);
    await writeFile(resolved.filePath, encoded.buffer);
    outputPaths.push(resolved.filePath);
    summaryLines.push(
      `${item.name} (${loaded.format}) -> ${resolved.filePath} (${formatBytes(encoded.buffer.length)})`
    );
  }

  onProgress?.(total, total, "Format conversion complete.");

  if (base64Outputs.length > 0 && outputPaths.length === 0) {
    return {
      success: true,
      message: `Converted ${base64Outputs.length} image(s) to ${targetFormat}:\n\n${base64Outputs.join("\n\n")}`,
      base64Outputs,
    };
  }

  return {
    success: true,
    message: `Converted ${total} image(s) to ${targetFormat}:\n${summaryLines.join("\n")}`,
    outputPaths,
    base64Outputs: base64Outputs.length > 0 ? base64Outputs : undefined,
  };
}

export function registerConvertFormatTool(server: McpServer) {
  server.registerTool(
    "convert_image_format",
    {
      description:
        "Bulk-converts images between modern formats: jpeg/jpg, png, webp, avif, tiff, gif, bmp, multi-size ico, " +
        "base64, and data_uri. Supports rasterizing SVG and decoding Apple HEIC/HEIF inputs. " +
        "Accepts local paths, URLs, or base64 inputs.",
      inputSchema: ConvertFormatSchema,
    },
    async (args) => {
      const result = await convertImageFormatCore(args);
      if (!result.success) return errorResult(result.message);
      return textResult(result.message);
    }
  );
}
