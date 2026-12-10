import { z } from "zod";
import { imageSourcesFields } from "./commonSchema.js";

export const RemoveBackgroundSchema = z.object({
  ...imageSourcesFields,
  outputPath: z
    .string()
    .optional()
    .describe("Optional output file path (single image) or directory."),
  outputDir: z
    .string()
    .optional()
    .describe("Optional output directory for batch background removal."),
  outputFormat: z
    .enum(["png", "webp", "jpeg"])
    .default("png")
    .describe(
      "Output format ('png' or 'webp' preserves transparency; 'jpeg' flattens onto backgroundColor)."
    ),
  backgroundColor: z
    .string()
    .optional()
    .describe(
      "Optional solid background color (e.g. '#ffffff', '#00ff00') to replace the removed background instead of transparency."
    ),
  quality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(90)
    .describe("Encoding quality (1-100) for 'webp' or 'jpeg'."),
  modelId: z
    .string()
    .default("briaai/RMBG-1.4")
    .describe(
      "Hugging Face ONNX background removal model ID (cached locally after first run)."
    ),
});
