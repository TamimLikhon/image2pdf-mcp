import { z } from "zod";
import { imageSourcesFields, targetOutputFormatEnum } from "./commonSchema.js";

export const MergeImagesSchema = z.object({
  ...imageSourcesFields,
  outputPath: z
    .string()
    .optional()
    .describe(
      "Absolute path to save the merged image. Required when using urls/base64Images without local imagePaths."
    ),
  outputFormat: targetOutputFormatEnum
    .optional()
    .describe("Output image format (inferred from outputPath if omitted, default 'png')."),
  layout: z
    .enum(["horizontal", "vertical", "grid"])
    .default("horizontal")
    .describe(
      "'horizontal' stitches side-by-side, 'vertical' stacks top-to-bottom, 'grid' arranges in columns."
    ),
  columns: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .describe("Number of columns when layout is 'grid' (default: auto square-ish grid)."),
  gap: z
    .number()
    .int()
    .min(0)
    .max(500)
    .default(0)
    .describe("Spacing in pixels between images."),
  padding: z
    .number()
    .int()
    .min(0)
    .max(500)
    .default(0)
    .describe("Outer padding in pixels around the canvas."),
  background: z
    .string()
    .default("transparent")
    .describe("Canvas background color (hex, name, or 'transparent')."),
  cellResize: z
    .enum(["fit_first", "max", "none"])
    .default("fit_first")
    .describe(
      "'fit_first' normalizes sizes to match the first image, 'max' fits to max dimensions, 'none' keeps original sizes."
    ),
  quality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(90)
    .describe("Encoding quality (1-100)."),
});
