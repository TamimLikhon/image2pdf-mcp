import { McpServer } from "@modelcontextprotocol/server";
import { registerTools } from "./tools/index.js";

export function createMcpServer() {
  const server = new McpServer({ name: "image-to-pdf-converter", version: "0.1.0" });
  registerTools(server);
  return server;
}
