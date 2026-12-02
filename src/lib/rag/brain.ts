import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { AIMessage } from "@langchain/core/messages";
import { z } from "zod";
import type { Confidence, RetrievedChunk, TokenUsage } from "../types";

/**
 * The three LLM calls the RAG workflow makes. The graph depends on this interface, not on a
 * model, so tests can drive every branch with a scripted brain and no API key.
 */
export interface RagBrain {
  grade(question: string, chunks: RetrievedChunk[]): Promise<{ relevantIds: string[]; usage: TokenUsage }>;
  rewrite(question: string): Promise<{ query: string; usage: TokenUsage }>;
  generate(
    question: string,
    chunks: RetrievedChunk[],
  ): Promise<{ answer: string; citations: { chunkId: string; quote: string }[]; confidence: Confidence; usage: TokenUsage }>;
}

// Structured outputs: each call returns JSON matching a zod schema, so the graph never parses free text.
const GradeSchema = z.object({
  relevantIds: z
    .array(z.string())
    .describe("Ids of the chunks that contain information useful for answering the question. Empty if none."),
});

const RewriteSchema = z.object({
  query: z.string().describe("A search query that is more likely to find the answer in the documents."),
});

const AnswerSchema = z.object({
  answer: z.string().describe("The answer, using only facts from the chunks. Say plainly when the chunks don't contain it."),
  citations: z
    .array(
      z.object({
        chunkId: z.string().describe("Id of a chunk that supports the answer."),
        quote: z.string().describe("A short verbatim quote from that chunk."),
      }),
    )
    .describe("One entry per supporting chunk."),
  confidence: z
    .enum(["high", "medium", "low"])
    .describe("high: the chunks state the answer directly. medium: it needs inference. low: the chunks barely cover it."),
});

function formatChunks(chunks: RetrievedChunk[]): string {
  return chunks.map((c) => `<chunk id="${c.id}" source="${c.source}">\n${c.content}\n</chunk>`).join("\n\n");
}

function usageOf(raw: unknown): TokenUsage {
  const u = (raw as AIMessage | undefined)?.usage_metadata;
  return { input: u?.input_tokens ?? 0, output: u?.output_tokens ?? 0, total: u?.total_tokens ?? 0 };
}

export function langchainBrain(model: BaseChatModel): RagBrain {
  const grader = model.withStructuredOutput(GradeSchema, { name: "grade_chunks", includeRaw: true });
  const rewriter = model.withStructuredOutput(RewriteSchema, { name: "rewrite_query", includeRaw: true });
  const answerer = model.withStructuredOutput(AnswerSchema, { name: "answer_question", includeRaw: true });

  return {
    async grade(question, chunks) {
      const { parsed, raw } = await grader.invoke([
        ["system", "You judge whether document chunks help answer a question. Be strict: topical overlap alone is not enough."],
        ["human", `Question: ${question}\n\n${formatChunks(chunks)}`],
      ]);
      return { relevantIds: parsed.relevantIds, usage: usageOf(raw) };
    },

    async rewrite(question) {
      const { parsed, raw } = await rewriter.invoke([
        ["system", "Rewrite the user's question as a search query for a company knowledge base. Use likely document wording and expand abbreviations."],
        ["human", question],
      ]);
      return { query: parsed.query, usage: usageOf(raw) };
    },

    async generate(question, chunks) {
      const { parsed, raw } = await answerer.invoke([
        [
          "system",
          "Answer using only the chunks provided. Cite every chunk you rely on with a short verbatim quote. " +
            "Never use outside knowledge. If the chunks don't answer the question, say so and set confidence to low.",
        ],
        ["human", `Question: ${question}\n\n${formatChunks(chunks)}`],
      ]);
      return { ...parsed, usage: usageOf(raw) };
    },
  };
}
