import { writeFile } from "node:fs/promises";
import type { McpServer } from "@modelcontextprotocol/server";
import { ImageMetadataSchema } from "../utils/schemas/metadataSchema.js";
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

export interface ImageMetadataParams {
  imagePaths?: string[];
  urls?: string[];
  base64Images?: string[];
  action?: "inspect" | "strip";
  outputPath?: string;
  outputDir?: string;
  keepIccProfile?: boolean;
  quality?: number;
}

export interface InspectedImageMetadata {
  name: string;
  source: string;
  format: string;
  sizeBytes: number;
  sizeFormatted: string;
  width?: number;
  height?: number;
  space?: string;
  channels?: number;
  depth?: string;
  densityDpi?: number;
  hasAlpha: boolean;
  orientation?: number;
  pages?: number;
  hasIccProfile: boolean;
  hasExif: boolean;
  exifBytes: number;
  hasXmp: boolean;
  hasIptc: boolean;
}

export async function imageMetadataCore(
  params: ImageMetadataParams,
  onProgress?: ProgressCallback
): Promise<{
  success: boolean;
  message: string;
  metadataList?: InspectedImageMetadata[];
  outputPaths?: string[];
}> {
  const {
    action = "inspect",
    outputPath,
    outputDir,
    keepIccProfile = true,
    quality = 95,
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

  if (action === "inspect") {
    const metadataList: InspectedImageMetadata[] = [];

    for (let i = 0; i < sources.length; i++) {
      const item = sources[i];
      onProgress?.(i, total, `Inspecting metadata for ${item.name}...`);

      const loaded = await loadImage(item);
      if ("error" in loaded) return { success: false, message: loaded.error };

      const meta = await createSharpInstance(loaded).metadata();
      metadataList.push({
        name: item.name,
        source: item.sourceType === "base64" ? "[base64]" : item.source,
        format: loaded.format,
        sizeBytes: loaded.originalBytes,
        sizeFormatted: formatBytes(loaded.originalBytes),
        width: meta.width,
        height: meta.height,
        space: meta.space,
        channels: meta.channels,
        depth: meta.depth,
        densityDpi: meta.density,
        hasAlpha: Boolean(meta.hasAlpha),
        orientation: meta.orientation,
        pages: meta.pages,
        hasIccProfile: Boolean(meta.icc && meta.icc.length > 0),
        hasExif: Boolean(meta.exif && meta.exif.length > 0),
        exifBytes: meta.exif ? meta.exif.length : 0,
        hasXmp: Boolean(meta.xmp && meta.xmp.length > 0),
        hasIptc: Boolean(meta.iptc && meta.iptc.length > 0),
      });
    }

    onProgress?.(total, total, "Metadata inspection complete.");
    return {
      success: true,
      message: JSON.stringify(metadataList, null, 2),
      metadataList,
    };
  }

  // strip action
  const outputPaths: string[] = [];
  const reportLines: string[] = [];

  for (let i = 0; i < sources.length; i++) {
    const item = sources[i];
    onProgress?.(i, total, `Stripping metadata from ${item.name}...`);

    const loaded = await loadImage(item);
    if ("error" in loaded) return { success: false, message: loaded.error };

    const instance = createSharpInstance(loaded).rotate();
    const meta = await instance.metadata();
    const fmt: TargetRasterFormat =
      loaded.format === "jpeg" ||
      loaded.format === "png" ||
      loaded.format === "webp" ||
      loaded.format === "avif" ||
      loaded.format === "tiff"
        ? loaded.format
        : meta.hasAlpha
          ? "png"
          : "jpeg";

    const encoded = await encodeToTargetFormat(instance, fmt, {
      quality,
      keepMetadata: false,
      keepIcc: keepIccProfile,
    });

    const resolved = resolveOutputFilePath({
      index: i,
      total,
      name: item.name,
      sourceDir: item.sourceDir,
      originalPath: item.originalPath,
      outputPath,
      outputDir,
      suffix: "_clean",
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
      `${item.name} -> ${resolved.filePath} (stripped EXIF/XMP/IPTC${keepIccProfile ? ", kept ICC" : ""})`
    );
  }

  onProgress?.(total, total, "Metadata stripping complete.");
  return {
    success: true,
    message: `Processed ${total} image(s):\n${reportLines.join("\n")}`,
    outputPaths,
  };
}

export function registerImageMetadataTool(server: McpServer) {
  server.registerTool(
    "image_metadata",
    {
      description:
        "Inspects detailed image metadata (dimensions, format, file size, color space, DPI, alpha, EXIF/ICC/XMP presence) " +
        "or strips privacy-sensitive EXIF/GPS/XMP/IPTC metadata from images.",
      inputSchema: ImageMetadataSchema,
    },
    async (args) => {
      const result = await imageMetadataCore(args);
      if (!result.success) return errorResult(result.message);
      return textResult(result.message);
    }
  );
}
