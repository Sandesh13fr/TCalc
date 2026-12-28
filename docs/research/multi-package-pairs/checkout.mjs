import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

const require = createRequire(new URL("../../../packages/mcp-server/package.json", import.meta.url));
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { z } = require("zod");
const root = realpathSync(process.argv[2]);
const server = new McpServer({ name: "checkout", version: "1" });
const log = (event) => appendFileSync(process.argv[3], JSON.stringify(event) + "\n");
const result = (text) => ({ content: [{ type: "text", text }] });

server.tool("search", "Search checkout text with a literal string", { query: z.string().min(1) }, async ({ query }) => {
  const response = spawnSync("rg", ["-inF", "--max-count", "4", "--", query, "."], {
    cwd: root, encoding: "utf8", maxBuffer: 32e6,
  });
  if (response.error) throw response.error;
  log({ search: query, status: response.status });
  return result((response.stdout || response.stderr || "No matches").slice(0, 14000));
});

server.tool("read", "Read a file relative to the checkout", { file: z.string() }, async ({ file }) => {
  const full = realpathSync(path.resolve(root, file));
  const relative = path.relative(root, full);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw Error("Outside checkout");
  const text = readFileSync(full, "utf8").slice(0, 22000);
  log({ read: relative, chars: text.length });
  return result(text);
});
await server.connect(new StdioServerTransport());
