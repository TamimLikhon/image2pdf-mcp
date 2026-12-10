import type { McpServer } from "@modelcontextprotocol/server";
import { registerTimeTool } from "./time.js";
import { registerImagesToPdfTool } from "./imagesToPdf.js";
import { registerPdfToImagesTool } from "./PdfToimages.js";
import { registerConvertFormatTool } from "./convertFormat.js";
import { registerOptimizeImagesTool } from "./optimizeImages.js";
import { registerImageMetadataTool } from "./imageMetadata.js";
import { registerTransformImagesTool } from "./transformImages.js";
import { registerEditImagesTool } from "./editImages.js";
import { registerMergeImagesTool } from "./mergeImages.js";
import { registerRemoveBackgroundTool } from "./removeBackground.js";

export function registerTools(server: McpServer) {
  registerTimeTool(server);
  registerImagesToPdfTool(server);
  registerPdfToImagesTool(server);
  registerConvertFormatTool(server);
  registerOptimizeImagesTool(server);
  registerImageMetadataTool(server);
  registerTransformImagesTool(server);
  registerEditImagesTool(server);
  registerMergeImagesTool(server);
  registerRemoveBackgroundTool(server);
}
