import "dotenv/config";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createMcpServer } from "./mcp.js";

serveStdio(() => createMcpServer());
