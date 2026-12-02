/** A piece of a source document, as stored in the vector database. */
export type Chunk = {
  /** Stable id: `<file-slug>#<index>`. Re-ingesting a file overwrites its chunks. */
  id: string;
  source: string;
  index: number;
  content: string;
};

/** A chunk returned by similarity search, with a 0–1 similarity score (1 = identical). */
export type RetrievedChunk = Chunk & { score: number };

export type Confidence = "high" | "medium" | "low";

export type Citation = {
  chunkId: string;
  source: string;
  quote: string;
};

export type TokenUsage = { input: number; output: number; total: number };

/** One step of the RAG workflow, shown in the UI so people can see how an answer was reached. */
export type TraceStep = {
  step: "retrieve" | "grade" | "rewrite" | "generate" | "no_answer";
  detail: string;
  ms: number;
};

export type AskResult = {
  answer: string;
  citations: Citation[];
  confidence: Confidence;
  /** True when a person should check the answer: low confidence, or no valid citation. */
  needsReview: boolean;
  trace: TraceStep[];
  latencyMs: number;
  usage: TokenUsage;
  model: string;
};
