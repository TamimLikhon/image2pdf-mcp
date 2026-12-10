import { z } from "zod";
import { imageSourcesFields } from "./schemas/commonSchema.js";

export const ImagetopdfSchema = z.object({
  ...imageSourcesFields,
  outputPath: z
    .string()
    .optional()
    .describe(
      "Absolute path to save the PDF (or output directory/base name when mergeMode is 'separate'). Required when using urls or base64Images without local imagePaths."
    ),
  outputDir: z
    .string()
    .optional()
    .describe("Optional output directory when mergeMode is 'separate'."),
  pageSize: z
    .enum(["fit", "a4", "letter", "custom"])
    .default("fit")
    .describe(
      "'fit' sizes each page to its image. 'a4', 'letter', or 'custom' fits and centers each image on that page size."
    ),
  orientation: z
    .enum(["portrait", "landscape", "auto"])
    .default("portrait")
    .describe(
      "Page orientation for 'a4', 'letter', and 'custom'. 'auto' matches each image's aspect ratio."
    ),
  customWidthPt: z
    .number()
    .min(36)
    .max(14400)
    .optional()
    .describe("Custom page width in PDF points (72 pt = 1 inch) when pageSize is 'custom'."),
  customHeightPt: z
    .number()
    .min(36)
    .max(14400)
    .optional()
    .describe("Custom page height in PDF points (72 pt = 1 inch) when pageSize is 'custom'."),
  marginPt: z
    .number()
    .min(0)
    .max(200)
    .default(24)
    .describe("Margin in points around the image when pageSize is 'a4', 'letter', or 'custom'."),
  mergeMode: z
    .enum(["single", "separate"])
    .default("single")
    .describe(
      "'single' combines all images into one multi-page PDF. 'separate' creates one PDF per image."
    ),
  imageQuality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe(
      "Optional JPEG quality (1-100) to recompress opaque images before embedding for smaller PDF file size."
    ),
  maxImageDimension: z
    .number()
    .int()
    .min(64)
    .max(10000)
    .optional()
    .describe(
      "Optional maximum width/height in pixels to downscale oversized images before embedding."
    ),
});
