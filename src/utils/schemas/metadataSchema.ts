import { z } from "zod";
import { imageSourcesFields } from "./commonSchema.js";

export const ImageMetadataSchema = z.object({
  ...imageSourcesFields,
  action: z
    .enum(["inspect", "strip"])
    .default("inspect")
    .describe(
      "'inspect' reads dimensions, format, DPI, color space, alpha, and EXIF/ICC/XMP presence. " +
        "'strip' removes EXIF/GPS/XMP/IPTC privacy metadata and saves clean images."
    ),
  outputPath: z
    .string()
    .optional()
    .describe("Optional output path (single image) or directory when action is 'strip'."),
  outputDir: z
    .string()
    .optional()
    .describe("Optional output directory when action is 'strip'."),
  keepIccProfile: z
    .boolean()
    .default(true)
    .describe("Preserve color ICC profile when stripping EXIF/GPS metadata."),
  quality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(95)
    .describe("Output encoding quality when action is 'strip'."),
});
