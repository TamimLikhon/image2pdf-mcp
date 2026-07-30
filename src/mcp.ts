import { McpServer } from "@modelcontextprotocol/server";
import { registerTools } from "./tools/index.js";

export function createMcpServer() {
  const server = new McpServer({ name: "img2pdf", version: "0.2.0" });
  registerTools(server);
  return server;
}
