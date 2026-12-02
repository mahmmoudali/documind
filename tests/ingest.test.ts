import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { chunkText, isSupported } from "../src/lib/ingest";
import { MemoryDocStore } from "../src/lib/vector-store";
import { WordEmbeddings } from "./helpers";

describe("ingestion", () => {
  it("accepts only supported file types", () => {
    expect(isSupported("Handbook.PDF")).toBe(true);
    expect(isSupported("notes.md")).toBe(true);
    expect(isSupported("image.png")).toBe(false);
  });

  it("splits long text into overlapping chunks with stable ids", async () => {
    const text = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} about policy details.`).join(" ");
    const chunks = await chunkText("My Policy.md", text);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.content.length <= 1000)).toBe(true);
    expect(chunks.map((c) => c.id)).toEqual(chunks.map((_, i) => `my-policy.md#${i}`));
    // Overlap: the start of chunk 2 already appeared at the end of chunk 1.
    expect(chunks[0].content).toContain(chunks[1].content.slice(0, 30));
  });

  it("retrieves the right sample-corpus chunk for a question", async () => {
    const store = new MemoryDocStore(new WordEmbeddings());
    for (const file of ["employee-handbook.md", "expense-policy.md", "security-policy.md"]) {
      const text = await readFile(path.join(__dirname, "..", "evals", "corpus", file), "utf8");
      await store.upsert(await chunkText(file, text));
    }
    const [top] = await store.search("hotel per night Dubai", 1);
    expect(top.source).toBe("expense-policy.md");
    expect(top.content).toContain("220 USD");
    expect(await store.sources()).toHaveLength(3);
  });
});
