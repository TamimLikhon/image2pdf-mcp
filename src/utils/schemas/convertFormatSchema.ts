import { z } from "zod";
import { imageSourcesFields } from "./commonSchema.js";

export const ConvertFormatSchema = z.object({
  ...imageSourcesFields,
  targetFormat: z
    .enum([
      "jpeg",
      "jpg",
      "png",
      "webp",
      "avif",
      "tiff",
      "gif",
      "bmp",
      "ico",
      "base64",
      "data_uri",
    ])
    .describe(
      "Target output format. Supports raster formats, multi-size 'ico', 'bmp', raw 'base64', or 'data_uri'."
    ),
  outputPath: z
    .string()
    .optional()
    .describe(
      "Optional output file path (for single image) or output directory."
    ),
  outputDir: z
    .string()
    .optional()
    .describe(
      "Optional output directory for batch conversions. Defaults to each source image's directory for local paths."
    ),
  quality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(90)
    .describe("Encoding quality (1-100) for lossy formats."),
  lossless: z
    .boolean()
    .default(false)
    .describe("Use lossless compression when supported (webp, avif, tiff)."),
  background: z
    .string()
    .default("#ffffff")
    .describe(
      "Background fill color (hex/name) when flattening transparency for 'jpeg' or 'bmp'."
    ),
  svgDensity: z
    .number()
    .min(72)
    .max(1200)
    .default(300)
    .describe("Rasterization DPI when converting SVG inputs."),
  icoSizes: z
    .array(z.number().int().min(16).max(256))
    .default([16, 32, 48, 64, 128, 256])
    .describe("Icon sizes (px) embedded when targetFormat is 'ico'."),
  base64Format: z
    .enum(["png", "jpeg", "webp"])
    .default("png")
    .describe("Underlying image encoding when targetFormat is 'base64' or 'data_uri'."),
});
