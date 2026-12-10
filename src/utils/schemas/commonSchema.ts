import { z } from "zod";

export const imageSourcesFields = {
  imagePaths: z
    .array(z.string())
    .optional()
    .describe(
      "Absolute paths to local image files (png, jpg, webp, avif, gif, tiff, svg, heic, bmp, ico)."
    ),
  urls: z
    .array(z.string().url())
    .optional()
    .describe("HTTP(S) URLs to download images from."),
  base64Images: z
    .array(z.string())
    .optional()
    .describe("Base64-encoded image strings (with or without data: URI prefix)."),
};

export const targetOutputFormatEnum = z.enum([
  "jpeg",
  "jpg",
  "png",
  "webp",
  "avif",
  "tiff",
  "gif",
  "bmp",
  "ico",
]);

export const gravityEnum = z.enum([
  "center",
  "north",
  "northeast",
  "east",
  "southeast",
  "south",
  "southwest",
  "west",
  "northwest",
]);
