import { describe, expect, it } from "vitest";
import type { RagBrain } from "../src/lib/rag/brain";
import { askWithGraph, NO_ANSWER, validateCitations } from "../src/lib/rag/graph";
import { MemoryDocStore } from "../src/lib/vector-store";
import { WordEmbeddings } from "./helpers";

const usage = { input: 10, output: 5, total: 15 };

async function storeWithDocs() {
  const store = new MemoryDocStore(new WordEmbeddings());
  await store.upsert([
    { id: "handbook#0", source: "handbook.md", index: 0, content: "New employees get 21 paid vacation days per year." },
    { id: "handbook#1", source: "handbook.md", index: 1, content: "Parental leave: non-birth parents get 6 weeks of paid leave." },
    { id: "expenses#0", source: "expenses.md", index: 0, content: "Client dinners are reimbursed up to 60 USD per person." },
  ]);
  return store;
}

/** A brain whose answers are scripted, recording what the graph asked it. */
function scriptedBrain(script: {
  grade: (ids: string[], call: number) => string[];
  rewrite?: string;
  citations?: { chunkId: string; quote: string }[];
  confidence?: "high" | "medium" | "low";
}) {
  const calls = { grade: 0, rewrite: 0, generate: 0, generatedWith: [] as string[] };
  const brain: RagBrain = {
    async grade(_q, chunks) {
      const relevantIds = script.grade(chunks.map((c) => c.id), calls.grade++);
      return { relevantIds, usage };
    },
    async rewrite() {
      calls.rewrite++;
      return { query: script.rewrite ?? "rewritten", usage };
    },
    async generate(_q, chunks) {
      calls.generate++;
      calls.generatedWith = chunks.map((c) => c.id);
      return {
        answer: "answer",
        citations: script.citations ?? [{ chunkId: chunks[0].id, quote: "quote" }],
        confidence: script.confidence ?? "high",
        usage,
      };
    },
  };
  return { brain, calls };
}

describe("corrective RAG graph", () => {
  it("answers from graded chunks only, with citations and summed token usage", async () => {
    const { brain, calls } = scriptedBrain({ grade: () => ["handbook#0"] });
    const r = await askWithGraph("How many vacation days do new employees get?", {
      store: await storeWithDocs(), brain, k: 3, model: "test",
    });

    expect(calls.generatedWith).toEqual(["handbook#0"]);
    expect(r.citations).toEqual([{ chunkId: "handbook#0", source: "handbook.md", quote: "quote" }]);
    expect(r.confidence).toBe("high");
    expect(r.needsReview).toBe(false);
    expect(r.usage.total).toBe(30); // grade + generate
    expect(r.trace.map((t) => t.step)).toEqual(["retrieve", "grade", "generate"]);
  });

  it("rewrites the query once when nothing is relevant, then answers", async () => {
    const { brain, calls } = scriptedBrain({
      // The vague question shares no words with any chunk, so the first pass finds nothing to grade.
      grade: (ids) => ids.filter((id) => id === "handbook#1"),
      rewrite: "parental leave non-birth parents weeks",
    });
    const r = await askWithGraph("my partner had a baby, time off?", { store: await storeWithDocs(), brain, k: 3, model: "test" });

    expect(calls.rewrite).toBe(1);
    expect(r.trace.map((t) => t.step)).toEqual(["retrieve", "grade", "rewrite", "retrieve", "grade", "generate"]);
    expect(r.citations[0].chunkId).toBe("handbook#1");
  });

  it("withholds the answer and flags review when nothing is relevant after the rewrite", async () => {
    const { brain, calls } = scriptedBrain({ grade: () => [] });
    const r = await askWithGraph("What is the capital of Australia?", { store: await storeWithDocs(), brain, k: 3, model: "test" });

    expect(calls.rewrite).toBe(1);
    expect(calls.generate).toBe(0);
    expect(r.answer).toBe(NO_ANSWER);
    expect(r.confidence).toBe("low");
    expect(r.needsReview).toBe(true);
  });

  it("drops invented citations and downgrades confidence when none are left", async () => {
    const { brain } = scriptedBrain({
      grade: () => ["handbook#0"],
      citations: [{ chunkId: "made-up#9", quote: "x" }],
      confidence: "high",
    });
    const r = await askWithGraph("How many vacation days?", { store: await storeWithDocs(), brain, k: 3, model: "test" });

    expect(r.citations).toEqual([]);
    expect(r.confidence).toBe("low");
    expect(r.needsReview).toBe(true);
    expect(r.trace.at(-1)?.detail).toContain("1 invalid dropped");
  });

  it("skips the grader when the store is empty", async () => {
    const { brain, calls } = scriptedBrain({ grade: () => ["x"] });
    const r = await askWithGraph("anything?", { store: new MemoryDocStore(new WordEmbeddings()), brain, k: 3, model: "test" });

    expect(calls.grade).toBe(0);
    expect(r.answer).toBe(NO_ANSWER);
  });
});

describe("validateCitations", () => {
  const chunk = { id: "a#0", source: "a.md", index: 0, content: "Alpha content here", score: 0.9 };

  it("dedupes, attaches the source and falls back to the chunk text for empty quotes", () => {
    const { citations, dropped } = validateCitations(
      [{ chunkId: "a#0", quote: "  " }, { chunkId: "a#0", quote: "dup" }, { chunkId: "b#0", quote: "ghost" }],
      [chunk],
    );
    expect(citations).toEqual([{ chunkId: "a#0", source: "a.md", quote: "Alpha content here" }]);
    expect(dropped).toBe(2);
  });
});
