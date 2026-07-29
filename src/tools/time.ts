import type { McpServer } from "@modelcontextprotocol/server";

export function registerTimeTool(server: McpServer) {
  server.registerTool(
    "get_server_time",
    {
      description:
        "Returns the current server time in ISO format. Useful as a first call to confirm the connection is working.",
    },
    async () => ({
      content: [{ type: "text" as const, text: new Date().toISOString() }],
    })
  );
}
