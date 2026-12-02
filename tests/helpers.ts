import { Embeddings } from "@langchain/core/embeddings";

/**
 * Deterministic bag-of-words embeddings: one dimension per vocabulary word. Texts that share
 * words land close together, which is all the retrieval tests need. No network, no API key.
 */
export class WordEmbeddings extends Embeddings {
  private vocab = new Map<string, number>();

  constructor() {
    super({});
  }

  private vector(text: string): number[] {
    const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    for (const w of words) if (!this.vocab.has(w)) this.vocab.set(w, this.vocab.size);
    const v = new Array(512).fill(0);
    for (const w of words) v[this.vocab.get(w)! % 512] += 1;
    return v;
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.vector(t));
  }

  async embedQuery(text: string): Promise<number[]> {
    return this.vector(text);
  }
}
