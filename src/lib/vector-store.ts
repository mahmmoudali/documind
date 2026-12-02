import type { Embeddings } from "@langchain/core/embeddings";
import { ChromaClient, type Collection } from "chromadb";
import { config } from "./config";
import { embeddings as defaultEmbeddings } from "./models";
import type { Chunk, RetrievedChunk } from "./types";

/** The storage the RAG workflow needs. Two implementations: Chroma, and in-memory for tests and quick demos. */
export interface DocStore {
  upsert(chunks: Chunk[]): Promise<void>;
  search(query: string, k: number): Promise<RetrievedChunk[]>;
  /** Each ingested file with its chunk count. */
  sources(): Promise<{ source: string; chunks: number }[]>;
  clear(): Promise<void>;
}

/**
 * Chroma stores the vectors; we embed with LangChain ourselves (`embeddingFunction: null`),
 * so switching between OpenAI and Gemini embeddings needs no Chroma plugin.
 * Collections use cosine distance, turned into a 0–1 similarity for the UI and the grader.
 */
export class ChromaDocStore implements DocStore {
  private collection?: Promise<Collection>;

  constructor(
    private readonly url: string,
    private readonly name: string,
    private readonly embedder: Embeddings,
  ) {}

  private col(): Promise<Collection> {
    this.collection ??= (() => {
      const { hostname, port, protocol } = new URL(this.url);
      const client = new ChromaClient({
        host: hostname,
        port: port ? Number(port) : protocol === "https:" ? 443 : 8000,
        ssl: protocol === "https:",
      });
      return client.getOrCreateCollection({
        name: this.name,
        embeddingFunction: null,
        configuration: { hnsw: { space: "cosine" } },
      });
    })();
    return this.collection;
  }

  async upsert(chunks: Chunk[]): Promise<void> {
    if (chunks.length === 0) return;
    const col = await this.col();
    const vectors = await this.embedder.embedDocuments(chunks.map((c) => c.content));
    await col.upsert({
      ids: chunks.map((c) => c.id),
      embeddings: vectors,
      documents: chunks.map((c) => c.content),
      metadatas: chunks.map((c) => ({ source: c.source, index: c.index })),
    });
  }

  async search(query: string, k: number): Promise<RetrievedChunk[]> {
    const col = await this.col();
    const vector = await this.embedder.embedQuery(query);
    const res = await col.query({ queryEmbeddings: [vector], nResults: k });
    return res.ids[0].map((id, i) => ({
      id,
      source: String(res.metadatas[0][i]?.source ?? "unknown"),
      index: Number(res.metadatas[0][i]?.index ?? 0),
      content: res.documents[0][i] ?? "",
      score: 1 - (res.distances[0][i] ?? 1),
    }));
  }

  async sources(): Promise<{ source: string; chunks: number }[]> {
    const col = await this.col();
    const all = await col.get({ include: ["metadatas"] });
    return countBySource(all.metadatas.map((m) => String(m?.source ?? "unknown")));
  }

  async clear(): Promise<void> {
    const col = await this.col();
    const all = await col.get({ include: [] });
    if (all.ids.length > 0) await col.delete({ ids: all.ids });
  }
}

/** Brute-force cosine search over an array. Plenty for a few hundred chunks; nothing survives a restart. */
export class MemoryDocStore implements DocStore {
  private rows = new Map<string, { chunk: Chunk; vector: number[] }>();

  constructor(private readonly embedder: Embeddings) {}

  async upsert(chunks: Chunk[]): Promise<void> {
    const vectors = await this.embedder.embedDocuments(chunks.map((c) => c.content));
    chunks.forEach((chunk, i) => this.rows.set(chunk.id, { chunk, vector: vectors[i] }));
  }

  async search(query: string, k: number): Promise<RetrievedChunk[]> {
    const q = await this.embedder.embedQuery(query);
    return [...this.rows.values()]
      .map(({ chunk, vector }) => ({ ...chunk, score: cosine(q, vector) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }

  async sources(): Promise<{ source: string; chunks: number }[]> {
    return countBySource([...this.rows.values()].map((r) => r.chunk.source));
  }

  async clear(): Promise<void> {
    this.rows.clear();
  }
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : dot / (Math.sqrt(na) * Math.sqrt(nb));
}

function countBySource(sources: string[]): { source: string; chunks: number }[] {
  const counts = new Map<string, number>();
  for (const s of sources) counts.set(s, (counts.get(s) ?? 0) + 1);
  return [...counts].map(([source, chunks]) => ({ source, chunks })).sort((a, b) => a.source.localeCompare(b.source));
}

// One store per server process. `globalThis` keeps the in-memory store alive across Next.js dev reloads.
const holder = globalThis as unknown as { __documindStore?: DocStore };

export function docStore(): DocStore {
  if (!holder.__documindStore) {
    const { CHROMA_URL, CHROMA_COLLECTION } = config();
    holder.__documindStore = CHROMA_URL
      ? new ChromaDocStore(CHROMA_URL, CHROMA_COLLECTION, defaultEmbeddings())
      : new MemoryDocStore(defaultEmbeddings());
  }
  return holder.__documindStore;
}
