/**
 * DocuMind as a Model Context Protocol server (stdio). Any MCP client, such as Claude Code, Claude
 * Desktop or Cursor, can then search and question the same Chroma collection the web app uses.
 *
 *   claude mcp add documind -- npm --prefix /path/to/documind run --silent mcp
 *
 * stdout carries the protocol, so all logging goes to stderr.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const envFile = path.join(import.meta.dirname, "..", ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { config } = await import("../src/lib/config");
const { docStore } = await import("../src/lib/vector-store");
const { ask } = await import("../src/lib/rag");

if (!config().CHROMA_URL) {
  console.error("DocuMind MCP: CHROMA_URL is unset, so this server has its own empty in-memory store. Run Chroma to share documents with the web app.");
}

const server = new McpServer({ name: "documind", version: "0.1.0" });

server.registerTool(
  "list_documents",
  {
    title: "List documents",
    description: "Lists the files in the DocuMind knowledge base with their chunk counts.",
    annotations: { readOnlyHint: true },
  },
  async () => {
    const docs = await docStore().sources();
    return { content: [{ type: "text", text: JSON.stringify(docs, null, 2) }] };
  },
);

server.registerTool(
  "search_documents",
  {
    title: "Search documents",
    description: "Semantic search over the knowledge base. Returns the closest chunks with source and similarity. No LLM call.",
    inputSchema: {
      query: z.string().min(2).describe("What to look for"),
      k: z.number().int().min(1).max(20).default(5).describe("How many chunks to return"),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ query, k }) => {
    const hits = await docStore().search(query, k);
    const text = hits
      .map((h) => `[${h.id}] ${h.source} (similarity ${h.score.toFixed(2)})\n${h.content}`)
      .join("\n\n---\n\n");
    return { content: [{ type: "text", text: text || "No matches." }] };
  },
);

server.registerTool(
  "ask_documents",
  {
    title: "Ask documents",
    description:
      "Answers a question using only the knowledge base (corrective RAG: retrieve, grade, rewrite, generate). Returns the answer, citations, confidence and whether a person should review it.",
    inputSchema: { question: z.string().min(3).describe("The question to answer") },
    annotations: { readOnlyHint: true },
  },
  async ({ question }) => {
    const r = await ask(question);
    const cites = r.citations.map((c, i) => `[${i + 1}] ${c.source}: “${c.quote}”`).join("\n");
    const text = `${r.answer}\n\n${cites}\n\nconfidence: ${r.confidence}${r.needsReview ? " (needs review)" : ""} · ${r.usage.total} tokens · ${r.latencyMs} ms`;
    return { content: [{ type: "text", text }] };
  },
);

await server.connect(new StdioServerTransport());
console.error("DocuMind MCP server ready on stdio");
