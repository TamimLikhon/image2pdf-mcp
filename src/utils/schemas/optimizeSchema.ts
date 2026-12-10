import { z } from "zod";
import { imageSourcesFields } from "./commonSchema.js";

export const OptimizeImagesSchema = z.object({
  ...imageSourcesFields,
  outputPath: z
    .string()
    .optional()
    .describe("Optional output file path (single image) or directory."),
  outputDir: z
    .string()
    .optional()
    .describe("Optional output directory for batch optimization."),
  quality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(80)
    .describe("Compression quality (1-100). Lower values give smaller files."),
  lossless: z
    .boolean()
    .default(false)
    .describe("Use lossless compression when supported (webp, avif, tiff)."),
  progressive: z
    .boolean()
    .default(true)
    .describe("Enable progressive encoding for JPEG."),
  pngPalette: z
    .boolean()
    .default(true)
    .describe("Enable palette quantization for smaller PNG files."),
  stripMetadata: z
    .boolean()
    .default(true)
    .describe("Strip EXIF/XMP/IPTC metadata to save bytes and protect privacy."),
  targetFormat: z
    .enum(["preserve", "jpeg", "png", "webp", "avif"])
    .default("preserve")
    .describe(
      "'preserve' keeps the input format (mapping heic/bmp/svg/ico to jpeg/png). Or force 'jpeg', 'png', 'webp', or 'avif'."
    ),
  maxWidth: z
    .number()
    .int()
    .min(1)
    .max(20000)
    .optional()
    .describe("Optional max width in pixels (aspect-ratio preserved, no upscaling)."),
  maxHeight: z
    .number()
    .int()
    .min(1)
    .max(20000)
    .optional()
    .describe("Optional max height in pixels (aspect-ratio preserved, no upscaling)."),
});
