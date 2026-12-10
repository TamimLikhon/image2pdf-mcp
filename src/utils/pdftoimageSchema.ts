import { z } from "zod";

export const PdftoimageSchema = z.object({
  pdfPath: z.string().describe("Absolute path to the PDF file to convert."),
  outputDir: z
    .string()
    .describe("Absolute path to the directory where images will be saved."),
  mode: z
    .enum(["render_pages", "extract_embedded"])
    .default("render_pages")
    .describe(
      "'render_pages' renders each PDF page as an image. 'extract_embedded' extracts raw embedded raster images from inside the PDF."
    ),
  format: z
    .enum(["png", "jpeg", "webp"])
    .default("jpeg")
    .describe("Output image format."),
  scale: z
    .number()
    .min(0.1)
    .max(10)
    .default(2)
    .describe("Rendering scale factor (1 = 72 DPI base). Ignored if dpi is specified."),
  dpi: z
    .number()
    .min(36)
    .max(1200)
    .optional()
    .describe("Target DPI (e.g., 150, 300). Overrides scale when provided."),
  pageNumbers: z
    .array(z.number().int().min(1))
    .optional()
    .describe("Specific 1-indexed page numbers to process. Default: all pages."),
  filenamePrefix: z
    .string()
    .default("page")
    .describe("Prefix for output filenames (e.g. 'page' produces 'page_1.jpg')."),
  quality: z
    .number()
    .int()
    .min(1)
    .max(100)
    .default(90)
    .describe("Image quality (1-100) for 'jpeg' and 'webp' outputs."),
});
