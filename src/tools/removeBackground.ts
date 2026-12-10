import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import type { McpServer } from "@modelcontextprotocol/server";
import { RemoveBackgroundSchema } from "../utils/schemas/removeBgSchema.js";
import {
  collectImageSources,
  createSharpInstance,
  loadImage,
} from "../utils/imageLoader.js";
import {
  encodeToTargetFormat,
  ensureParentDir,
  errorResult,
  parseColorToRgba,
  resolveOutputFilePath,
  textResult,
  type ProgressCallback,
} from "../utils/outputHelper.js";

export interface RemoveBackgroundParams {
  imagePaths?: string[];
  urls?: string[];
  base64Images?: string[];
  outputPath?: string;
  outputDir?: string;
  outputFormat?: "png" | "webp" | "jpeg";
  backgroundColor?: string;
  quality?: number;
  modelId?: string;
}

interface RmbgBundle {
  model: any;
  processor: any;
  RawImage: any;
}

const modelCache = new Map<string, Promise<RmbgBundle>>();

async function getRmbgBundle(modelId: string): Promise<RmbgBundle> {
  let pending = modelCache.get(modelId);
  if (!pending) {
    pending = (async () => {
      const transformers = await import("@huggingface/transformers");
      transformers.env.allowRemoteModels = true;
      transformers.env.useFSCache = true;

      const [model, processor] = await Promise.all([
        transformers.AutoModel.from_pretrained(modelId, {
          dtype: "fp32",
          progress_callback: () => {},
        }),
        transformers.AutoProcessor.from_pretrained(modelId, {
          progress_callback: () => {},
        }),
      ]);

      return { model, processor, RawImage: transformers.RawImage };
    })().catch((err) => {
      modelCache.delete(modelId);
      throw err;
    });
    modelCache.set(modelId, pending);
  }
  return pending;
}

export async function removeBackgroundCore(
  params: RemoveBackgroundParams,
  onProgress?: ProgressCallback
): Promise<{ success: boolean; message: string; outputPaths?: string[] }> {
  const {
    outputPath,
    outputDir,
    outputFormat = "png",
    backgroundColor,
    quality = 90,
    modelId = "briaai/RMBG-1.4",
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
  onProgress?.(0, total, `Loading background removal model (${modelId})...`);

  let bundle: RmbgBundle;
  try {
    bundle = await getRmbgBundle(modelId);
  } catch (err) {
    return {
      success: false,
      message: `Failed to load background removal model '${modelId}': ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const outputPaths: string[] = [];
  const reportLines: string[] = [];

  for (let i = 0; i < sources.length; i++) {
    const item = sources[i];
    onProgress?.(i, total, `Removing background from ${item.name}...`);

    const loaded = await loadImage(item);
    if ("error" in loaded) return { success: false, message: loaded.error };

    // Materialize oriented PNG + RGB/RGBA raw pixels
    const orientedPng = await createSharpInstance(loaded).rotate().png().toBuffer();
    const { data: rgbaData, info } = await sharp(orientedPng)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const origW = info.width;
    const origH = info.height;

    const rgbPng = await sharp(orientedPng)
      .removeAlpha()
      .png()
      .toBuffer();

    const rawImg = await bundle.RawImage.fromBlob(
      new Blob([new Uint8Array(rgbPng)], { type: "image/png" })
    );
    const { pixel_values } = await bundle.processor(rawImg);
    const modelOutput = await bundle.model({ input: pixel_values });
    const outTensor =
      modelOutput.output ?? Object.values(modelOutput)[0];

    const maskTensor = outTensor[0].mul(255).to("uint8");
    const maskRaw = await bundle.RawImage.fromTensor(maskTensor).resize(
      origW,
      origH
    );

    const maskData: Uint8Array = maskRaw.data;
    const maskChannels: number = maskRaw.channels ?? 1;
    const resultRgba = Buffer.from(rgbaData);

    for (let p = 0; p < origW * origH; p++) {
      const maskAlpha = maskData[p * maskChannels];
      const origAlpha = resultRgba[p * 4 + 3];
      resultRgba[p * 4 + 3] = Math.min(origAlpha, maskAlpha);
    }

    let cutout = sharp(resultRgba, {
      raw: { width: origW, height: origH, channels: 4 },
    });

    if (backgroundColor) {
      const bg = parseColorToRgba(backgroundColor);
      cutout = cutout.flatten({ background: { r: bg.r, g: bg.g, b: bg.b } });
    }

    const encoded = await encodeToTargetFormat(cutout, outputFormat, {
      quality,
      background: backgroundColor ?? "#ffffff",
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
      suffix: "_nobg",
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
    reportLines.push(`${item.name} -> ${resolved.filePath} (${origW}x${origH})`);
  }

  onProgress?.(total, total, "Background removal complete.");
  return {
    success: true,
    message: `Removed background from ${total} image(s):\n${reportLines.join("\n")}`,
    outputPaths,
  };
}

export function registerRemoveBackgroundTool(server: McpServer) {
  server.registerTool(
    "remove_background",
    {
      description:
        "Removes image backgrounds locally and offline using ONNX segmentation (briaai/RMBG-1.4), " +
        "outputting a transparent PNG/WebP or replacing the background with a solid color. " +
        "Note: the model weights are downloaded and cached locally on first run.",
      inputSchema: RemoveBackgroundSchema,
    },
    async (args) => {
      const result = await removeBackgroundCore(args);
      if (!result.success) return errorResult(result.message);
      return textResult(result.message);
    }
  );
}
