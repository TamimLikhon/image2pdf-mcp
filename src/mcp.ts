import { McpServer } from "@modelcontextprotocol/server";
import { registerTools } from "./tools/index.js";

export function createMcpServer() {
  const server = new McpServer({ name: "img2pdf", version: "1.1.0" });
  registerTools(server);
  return server;
}
