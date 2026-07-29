import { z } from "zod";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import type { McpServer } from "@modelcontextprotocol/server";

function errorResult(text: string) {
  return { isError: true as const, content: [{ type: "text" as const, text }] };
}

function guessMimeFromUrl(url: string): string {
  const ext = extname(new URL(url).pathname).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".tiff" || ext === ".tif") return "image/tiff";
  return "application/octet-stream";
}

function mimeFromDataUri(dataUri: string): string {
  const match = dataUri.match(/^data:([^;]+);base64,/);
  return match ? match[1] : "";
}

async function resolveImageBuffer(
  source: string,
  sourceType: "path" | "url" | "base64"
): Promise<{ buffer: Buffer; mime: string } | { error: string }> {
  if (sourceType === "path") {
    const p = resolve(source);
    try {
      const s = await stat(p);
      if (!s.isFile()) return { error: `Not a file: ${p}` };
    } catch {
      return { error: `File not found: ${p}` };
    }
    const ext = extname(p).toLowerCase();
    const mime =
      ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : ext === ".png"
          ? "image/png"
          : "image/" + ext.replace(".", "");
    return { buffer: await readFile(p), mime };
  }

  if (sourceType === "url") {
    const response = await fetch(source);
    if (!response.ok) {
      return {
        error: `Failed to fetch ${source}: HTTP ${response.status}`,
      };
    }
    const contentType =
      response.headers.get("content-type") ?? guessMimeFromUrl(source);
    const arrayBuffer = await response.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      mime: contentType.split(";")[0].trim(),
    };
  }

  // base64
  const clean = source.replace(/^data:[^;]+;base64,/, "");
  const mime = mimeFromDataUri(source) || "image/png";
  return { buffer: Buffer.from(clean, "base64"), mime };
}

async function embedImage(
  pdfDoc: PDFDocument,
  buffer: Buffer,
  mime: string
) {
  const isJpg = mime === "image/jpeg";
  const isPng = mime === "image/png";

  const bytes = isJpg || isPng ? buffer : await sharp(buffer).png().toBuffer();
  const image = isJpg
    ? await pdfDoc.embedJpg(bytes)
    : await pdfDoc.embedPng(bytes);

  const { width, height } = image;
  return { image, width, height };
}

export interface ConvertImagesToPdfParams {
  imagePaths?: string[];
  urls?: string[];
  base64Images?: string[];
  outputPath?: string;
  pageSize: "fit" | "a4";
  marginPt: number;
}

export type ProgressCallback = (current: number, total: number, message: string) => void;

export async function convertImagesToPdfCore(
  params: ConvertImagesToPdfParams,
  onProgress?: ProgressCallback
): Promise<{ success: boolean; message: string; pdfPath?: string }> {
  const { imagePaths, urls, base64Images, outputPath, pageSize, marginPt } = params;

  const hasPaths = imagePaths && imagePaths.length > 0;
  const hasUrls = urls && urls.length > 0;
  const hasBase64 = base64Images && base64Images.length > 0;

  if (!hasPaths && !hasUrls && !hasBase64) {
    return { success: false, message: "At least one of imagePaths, urls, or base64Images must be provided." };
  }

  let finalPath: string;
  if (outputPath) {
    finalPath = resolve(outputPath);
  } else if (hasPaths) {
    finalPath = resolve(dirname(resolve(imagePaths![0])), "output.pdf");
  } else {
    return { success: false, message: "outputPath is required when using urls or base64Images without local imagePaths." };
  }

  type ImageSource = {
    source: string;
    sourceType: "path" | "url" | "base64";
  };
  const sources: ImageSource[] = [];

  if (hasPaths) {
    for (const p of imagePaths!) sources.push({ source: p, sourceType: "path" });
  }
  if (hasUrls) {
    for (const u of urls!) sources.push({ source: u, sourceType: "url" });
  }
  if (hasBase64) {
    for (const b of base64Images!) sources.push({ source: b, sourceType: "base64" });
  }

  const total = sources.length;
  onProgress?.(0, total, "Initializing PDF document...");
  const pdfDoc = await PDFDocument.create();

  for (let i = 0; i < sources.length; i++) {
    const { source, sourceType } = sources[i];
    const sourceName = sourceType === "path" ? source : `Image ${i + 1}`;
    
    onProgress?.(i, total, `Reading ${sourceName}...`);
    const resolved = await resolveImageBuffer(source, sourceType);
    if ("error" in resolved) return { success: false, message: resolved.error };

    onProgress?.(i, total, `Embedding ${sourceName}...`);
    const { image, width, height } = await embedImage(
      pdfDoc,
      resolved.buffer,
      resolved.mime
    );

    if (pageSize === "fit") {
      const page = pdfDoc.addPage([width, height]);
      page.drawImage(image, { x: 0, y: 0, width, height });
    } else {
      const pageW = 595.28;
      const pageH = 841.89;
      const page = pdfDoc.addPage([pageW, pageH]);
      const scale = Math.min(
        (pageW - marginPt * 2) / width,
        (pageH - marginPt * 2) / height,
        1
      );
      const drawW = width * scale;
      const drawH = height * scale;
      page.drawImage(image, {
        x: (pageW - drawW) / 2,
        y: (pageH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
  }

  onProgress?.(total, total, "Saving PDF file...");
  await mkdir(dirname(finalPath), { recursive: true });
  await writeFile(finalPath, await pdfDoc.save());

  return {
    success: true,
    message: `Created PDF with ${sources.length} page(s) at: ${finalPath}`,
    pdfPath: finalPath,
  };
}

const inputSchema = z.object({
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

export function registerImagesToPdfTool(server: McpServer) {
  server.registerTool(
    "convert_images_to_pdf",
    {
      description:
        "Converts one or more images into a single PDF, one image per page, in the given order. " +
        "Accepts local file paths, HTTP(S) URLs, or base64-encoded image data. " +
        "Always provide at least one of: imagePaths, urls, or base64Images. " +
        "When using urls or base64Images without imagePaths, outputPath is required. " +
        "Returns the absolute path to the created PDF.",
      inputSchema,
    },
    async (args) => {
      const result = await convertImagesToPdfCore(args);
      
      if (!result.success) {
        return errorResult(result.message);
      }
      
      return {
        content: [
          {
            type: "text" as const,
            text: result.message,
          },
        ],
      };
    }
  );
}
