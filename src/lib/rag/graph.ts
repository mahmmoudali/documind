import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type { DocStore } from "../vector-store";
import type { AskResult, Citation, Confidence, RetrievedChunk, TokenUsage, TraceStep } from "../types";
import type { RagBrain } from "./brain";

/**
 * Corrective RAG as a LangGraph state machine:
 *
 *   retrieve → grade ─┬─ relevant chunks ───────────────→ generate → END
 *                     ├─ none, first try → rewrite → retrieve (once)
 *                     └─ none after rewrite ──────────→ no_answer → END
 *
 * Grading before answering keeps off-topic chunks out of the prompt (fewer hallucinations, fewer
 * tokens). The single rewrite gives vague questions a second chance without risking a loop.
 */

const add = (a: TokenUsage, b: TokenUsage): TokenUsage => ({
  input: a.input + b.input,
  output: a.output + b.output,
  total: a.total + b.total,
});

const RagState = Annotation.Root({
  question: Annotation<string>(),
  query: Annotation<string>(),
  retrieved: Annotation<RetrievedChunk[]>({ reducer: (_, next) => next, default: () => [] }),
  relevant: Annotation<RetrievedChunk[]>({ reducer: (_, next) => next, default: () => [] }),
  rewrites: Annotation<number>({ reducer: (_, next) => next, default: () => 0 }),
  answer: Annotation<string>({ reducer: (_, next) => next, default: () => "" }),
  citations: Annotation<Citation[]>({ reducer: (_, next) => next, default: () => [] }),
  confidence: Annotation<Confidence>({ reducer: (_, next) => next, default: () => "low" }),
  usage: Annotation<TokenUsage>({ reducer: add, default: () => ({ input: 0, output: 0, total: 0 }) }),
  trace: Annotation<TraceStep[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
});

type State = typeof RagState.State;

export const MAX_REWRITES = 1;
/** Below this similarity a chunk is not even sent to the grader. Saves tokens on clearly unrelated text. */
export const MIN_SIMILARITY = 0.2;

export const NO_ANSWER =
  "I couldn't find this in the uploaded documents. Try rephrasing, or upload a document that covers it.";

export function buildRagGraph(deps: { store: DocStore; brain: RagBrain; k: number }) {
  const { store, brain, k } = deps;

  const timed = async <T>(fn: () => Promise<T>) => {
    const t0 = performance.now();
    const value = await fn();
    return { value, ms: Math.round(performance.now() - t0) };
  };

  return new StateGraph(RagState)
    .addNode("retrieve", async (s: State) => {
      const { value, ms } = await timed(() => store.search(s.query, k));
      const kept = value.filter((c) => c.score >= MIN_SIMILARITY);
      return {
        retrieved: kept,
        trace: [{ step: "retrieve", detail: `${kept.length}/${value.length} chunks above similarity ${MIN_SIMILARITY} for “${s.query}”`, ms }],
      };
    })
    .addNode("grade", async (s: State) => {
      if (s.retrieved.length === 0) {
        return { relevant: [], trace: [{ step: "grade", detail: "nothing to grade", ms: 0 }] };
      }
      const { value, ms } = await timed(() => brain.grade(s.question, s.retrieved));
      const ids = new Set(value.relevantIds);
      const relevant = s.retrieved.filter((c) => ids.has(c.id));
      return {
        relevant,
        usage: value.usage,
        trace: [{ step: "grade", detail: `${relevant.length} of ${s.retrieved.length} chunks judged relevant`, ms }],
      };
    })
    .addNode("rewrite", async (s: State) => {
      const { value, ms } = await timed(() => brain.rewrite(s.question));
      return {
        query: value.query,
        rewrites: s.rewrites + 1,
        usage: value.usage,
        trace: [{ step: "rewrite", detail: `retrying with “${value.query}”`, ms }],
      };
    })
    .addNode("generate", async (s: State) => {
      const { value, ms } = await timed(() => brain.generate(s.question, s.relevant));
      const { citations, dropped } = validateCitations(value.citations, s.relevant);
      // Citations the model made up don't count, and an answer left with none can't be "high".
      const confidence: Confidence = citations.length === 0 ? "low" : value.confidence;
      return {
        answer: value.answer,
        citations,
        confidence,
        usage: value.usage,
        trace: [{ step: "generate", detail: `${citations.length} citation(s)${dropped ? `, ${dropped} invalid dropped` : ""}`, ms }],
      };
    })
    .addNode("no_answer", async () => ({
      answer: NO_ANSWER,
      citations: [],
      confidence: "low" as const,
      trace: [{ step: "no_answer", detail: "no relevant chunks, answer withheld", ms: 0 }],
    }))
    .addEdge(START, "retrieve")
    .addEdge("retrieve", "grade")
    .addConditionalEdges("grade", (s: State) => {
      if (s.relevant.length > 0) return "generate";
      return s.rewrites < MAX_REWRITES ? "rewrite" : "no_answer";
    }, ["generate", "rewrite", "no_answer"])
    .addEdge("rewrite", "retrieve")
    .addEdge("generate", END)
    .addEdge("no_answer", END)
    .compile();
}

/** Keeps only citations that point at a chunk the model was given, attaching that chunk's source. */
export function validateCitations(
  raw: { chunkId: string; quote: string }[],
  chunks: RetrievedChunk[],
): { citations: Citation[]; dropped: number } {
  const byId = new Map(chunks.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const citations: Citation[] = [];
  for (const c of raw) {
    const chunk = byId.get(c.chunkId);
    if (!chunk || seen.has(c.chunkId)) continue;
    seen.add(c.chunkId);
    citations.push({ chunkId: c.chunkId, source: chunk.source, quote: c.quote.trim() || chunk.content.slice(0, 160) });
  }
  return { citations, dropped: raw.length - citations.length };
}

export async function askWithGraph(
  question: string,
  deps: { store: DocStore; brain: RagBrain; k: number; model: string },
): Promise<AskResult> {
  const t0 = performance.now();
  const graph = buildRagGraph(deps);
  const s = await graph.invoke({ question, query: question });
  return {
    answer: s.answer,
    citations: s.citations,
    confidence: s.confidence,
    needsReview: s.confidence === "low" || s.citations.length === 0,
    trace: s.trace,
    latencyMs: Math.round(performance.now() - t0),
    usage: s.usage,
    model: deps.model,
  };
}
