import { z } from "zod";
import { imageSourcesFields, targetOutputFormatEnum } from "./commonSchema.js";

export const TransformImagesSchema = z.object({
  ...imageSourcesFields,
  outputPath: z
    .string()
    .optional()
    .describe("Optional output file path (single image) or output directory."),
  outputDir: z
    .string()
    .optional()
    .describe("Optional output directory for batch transforms."),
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
  autoOrient: z
    .boolean()
    .default(true)
    .describe("Auto-rotate according to EXIF orientation before other transforms."),
  cropRect: z
    .object({
      left: z.number().int().min(0),
      top: z.number().int().min(0),
      width: z.number().int().min(1),
      height: z.number().int().min(1),
    })
    .optional()
    .describe("Exact pixel crop rectangle { left, top, width, height }."),
  cropAspectRatio: z
    .string()
    .optional()
    .describe("Preset or custom aspect ratio to crop to, e.g. '1:1', '16:9', '4:3', '9:16'."),
  cropStrategy: z
    .enum(["center", "attention", "entropy"])
    .default("center")
    .describe("Focal strategy when cropping by cropAspectRatio ('attention' focuses on subjects)."),
  width: z
    .number()
    .int()
    .min(1)
    .max(20000)
    .optional()
    .describe("Target width in pixels."),
  height: z
    .number()
    .int()
    .min(1)
    .max(20000)
    .optional()
    .describe("Target height in pixels."),
  scalePercent: z
    .number()
    .min(1)
    .max(1000)
    .optional()
    .describe("Resize by percentage (e.g. 50 halves dimensions, 200 doubles them)."),
  maxDimension: z
    .number()
    .int()
    .min(1)
    .max(20000)
    .optional()
    .describe("Constrain largest dimension (width or height) without upscaling."),
  resizeFit: z
    .enum(["cover", "contain", "fill", "inside", "outside"])
    .default("inside")
    .describe("Resize fit behavior when both width and height are provided."),
  withoutEnlargement: z
    .boolean()
    .default(false)
    .describe("Prevent upscaling smaller images when resizing."),
  rotate: z
    .number()
    .min(-360)
    .max(360)
    .optional()
    .describe("Rotate image clockwise by angle in degrees (e.g. 90, 180, 270, 45)."),
  flipVertical: z
    .boolean()
    .default(false)
    .describe("Flip image vertically (top to bottom)."),
  flipHorizontal: z
    .boolean()
    .default(false)
    .describe("Flip/mirror image horizontally (left to right)."),
  pad: z
    .object({
      top: z.number().int().min(0).default(0),
      bottom: z.number().int().min(0).default(0),
      left: z.number().int().min(0).default(0),
      right: z.number().int().min(0).default(0),
    })
    .optional()
    .describe("Add pixel padding/border around the image."),
  padToAspectRatio: z
    .string()
    .optional()
    .describe("Pad image into a target aspect ratio (e.g. '1:1', '9:16', '16:9') without cropping."),
  padMode: z
    .enum(["solid", "blur"])
    .default("solid")
    .describe("Padding style for padToAspectRatio: 'solid' color or 'blur' background."),
  background: z
    .string()
    .default("#ffffff")
    .describe("Background/border color (hex, name, or 'transparent')."),
});
