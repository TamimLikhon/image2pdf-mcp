import { z } from "zod";
import {
  gravityEnum,
  imageSourcesFields,
  targetOutputFormatEnum,
} from "./commonSchema.js";

export const EditImagesSchema = z.object({
  ...imageSourcesFields,
  outputPath: z
    .string()
    .optional()
    .describe("Optional output file path (single image) or output directory."),
  outputDir: z
    .string()
    .optional()
    .describe("Optional output directory for batch edits."),
  outputFormat: z
    .union([z.literal("preserve"), targetOutputFormatEnum])
    .default("preserve")
    .describe("Output format ('preserve' keeps original or infers from outputPath)."),
  quality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(90)
    .describe("Encoding quality (1-100)."),
  // Watermark options
  watermarkText: z
    .string()
    .optional()
    .describe("Optional text to stamp as a watermark."),
  watermarkImagePath: z
    .string()
    .optional()
    .describe("Optional local path to a logo/image watermark."),
  watermarkPosition: gravityEnum
    .default("southeast")
    .describe("Watermark placement anchor (default: 'southeast' bottom-right)."),
  watermarkOpacity: z
    .number()
    .min(0.05)
    .max(1)
    .default(0.45)
    .describe("Watermark opacity (0.05 to 1.0)."),
  watermarkScale: z
    .number()
    .min(0.05)
    .max(1)
    .default(0.22)
    .describe("Watermark width relative to the base image width (0.05 to 1.0)."),
  watermarkColor: z
    .string()
    .default("#ffffff")
    .describe("Text color for text watermarks (hex or named color)."),
  watermarkMargin: z
    .number()
    .int()
    .min(0)
    .max(400)
    .default(24)
    .describe("Padding margin in pixels from edges (or spacing when tiled)."),
  watermarkTile: z
    .boolean()
    .default(false)
    .describe("Repeat the watermark in a grid across the entire image."),
  // Privacy redaction regions
  redactRegions: z
    .array(
      z.object({
        left: z.number().int().min(0),
        top: z.number().int().min(0),
        width: z.number().int().min(1),
        height: z.number().int().min(1),
        mode: z.enum(["blur", "pixelate", "fill"]).default("blur"),
        strength: z.number().min(1).max(100).default(20),
        fillColor: z.string().default("#000000"),
      })
    )
    .optional()
    .describe("List of rectangular regions to blur, pixelate, or solid-fill for privacy."),
  // Color & tone adjustments
  grayscale: z.boolean().default(false).describe("Convert image to grayscale/B&W."),
  sepia: z.boolean().default(false).describe("Apply a warm sepia tone."),
  negate: z.boolean().default(false).describe("Invert image colors."),
  brightness: z
    .number()
    .min(0.1)
    .max(5)
    .optional()
    .describe("Brightness multiplier (1.0 = unchanged)."),
  saturation: z
    .number()
    .min(0)
    .max(5)
    .optional()
    .describe("Saturation multiplier (1.0 = unchanged, 0 = desaturated)."),
  hue: z
    .number()
    .min(-360)
    .max(360)
    .optional()
    .describe("Hue rotation in degrees."),
  contrast: z
    .number()
    .min(0.1)
    .max(5)
    .optional()
    .describe("Contrast multiplier (1.0 = unchanged)."),
  tint: z
    .string()
    .optional()
    .describe("Tint image toward a hex/named color."),
  sharpen: z.boolean().default(false).describe("Apply sharpening filter."),
  blurSigma: z
    .number()
    .min(0.3)
    .max(100)
    .optional()
    .describe("Apply full-image Gaussian blur (sigma 0.3-100)."),
});
