import type { McpServer } from "@modelcontextprotocol/server";
import { registerTimeTool } from "./time.js";
import { registerImagesToPdfTool } from "./imagesToPdf.js";
import { registerPdfToImagesTool } from "./PdfToimages.js";

export function registerTools(server: McpServer) {
  registerTimeTool(server);
  registerImagesToPdfTool(server);
  registerPdfToImagesTool(server);
}
