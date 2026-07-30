import { z } from "zod";

export const PdftoimageSchema = z.object({
  pdfPath: z.string().describe("Absolute path to the PDF file to convert."),
  outputDir: z.string().describe("Absolute path to the directory where images will be saved."),
  format: z
    .enum(["png", "jpeg"])
    .default("jpeg")
    .describe("Output image format."),
  scale: z
    .number()
    .min(0.1)
    .max(10)
    .default(2)
    .describe("Rendering scale factor (1 = 72 DPI base)."),
  pageNumbers: z
    .array(z.number().int().min(1))
    .optional()
    .describe("Specific 1-indexed page numbers to convert. Default: all pages."),
  filenamePrefix: z
    .string()
    .default("page")
    .describe("Prefix for output filenames (e.g. 'page' produces 'page_1.png')."),
  quality: z
    .number()
    .min(1)
    .max(100)
    .default(90)
    .describe("JPEG quality (1-100). Only used when format is 'jpeg'."),
});
