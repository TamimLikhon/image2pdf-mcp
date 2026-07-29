import type { McpServer } from "@modelcontextprotocol/server";
import { registerTimeTool } from "./time.js";
import { registerImagesToPdfTool } from "./imagesToPdf.js";

export function registerTools(server: McpServer) {
  registerTimeTool(server);
  registerImagesToPdfTool(server);
}
