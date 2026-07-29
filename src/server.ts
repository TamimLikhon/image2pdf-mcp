import "dotenv/config";
import { createMcpFastifyApp } from "@modelcontextprotocol/fastify";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { FastifyRequest } from "fastify";
import { createMcpServer } from "./mcp.js";

const PORT = Number(process.env.MCP_PORT) || 8787;

const app = createMcpFastifyApp({ host: process.env.MCP_HOST});

if (process.env.MCP_TOKEN) {
  app.addHook("onRequest", async (req, reply) => {
    if (req.headers.authorization !== `Bearer ${process.env.MCP_TOKEN}`) {
      reply.code(401).send({ error: "unauthorized" });
    }
  });
}

const handler = createMcpHandler(() => createMcpServer());

function toWebRequest(req: FastifyRequest): Request {
  const host = req.headers.host ?? `${process.env.MCP_HOST}:${PORT}`;
  const url = new URL(req.url, `http://${host}`);
  return new Request(url, {
    method: req.method,
    headers: req.headers as HeadersInit,
  });
}

app.route({
  method: ["GET", "POST", "DELETE"],
  url: "/mcp",
  handler: async (req, reply) => {
    const webRequest = toWebRequest(req);
    const webResponse = await handler.fetch(webRequest, {
      parsedBody: req.body,
    });

    const raw = reply.raw;
    raw.statusCode = webResponse.status;
    webResponse.headers.forEach((value, key) => {
      raw.setHeader(key, value);
    });

    if (!webResponse.body) {
      raw.end();
      return reply;
    }

    const reader = webResponse.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        raw.write(value);
      }
    } finally {
      raw.end();
    }

    return reply;
  },
});

await app.listen({ port: PORT, host: process.env.MCP_HOST });
app.log.info(`MCP server ready on http://${process.env.MCP_HOST}:${PORT}/mcp`);
