import { z } from "zod";

export const ImagetopdfSchema = z.object({
  imagePaths: z
    .array(z.string())
    .optional()
    .describe(
      "Absolute paths to local image files (png, jpg, webp, gif, tiff), in page order."
    ),
  urls: z
    .array(z.string().url())
    .optional()
    .describe("HTTP(S) URLs to download images from, in page order."),
  base64Images: z
    .array(z.string())
    .optional()
    .describe(
      "Base64-encoded image strings (with or without data: URI prefix), in page order."
    ),
  outputPath: z
    .string()
    .optional()
    .describe(
      "Absolute path to save the PDF. Required when using urls or base64Images without local imagePaths."
    ),
  pageSize: z
    .enum(["fit", "a4"])
    .default("fit")
    .describe(
      "'fit' sizes each page to match its image exactly. 'a4' centers each image on a standard A4 page."
    ),
  marginPt: z
    .number()
    .min(0)
    .max(144)
    .default(24)
    .describe("Margin in points around the image when pageSize is 'a4'."),
});
