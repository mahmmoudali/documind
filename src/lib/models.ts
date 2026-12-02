import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { Embeddings } from "@langchain/core/embeddings";
import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
import { ChatAnthropic } from "@langchain/anthropic";
import { ChatGoogleGenerativeAI, GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { config } from "./config";

/** Defaults per provider. Override any of them with LLM_MODEL / EMBEDDINGS_MODEL. */
const DEFAULT_CHAT_MODELS = {
  openai: "gpt-4.1-mini",
  anthropic: "claude-haiku-5-5",
  gemini: "gemini-2.5-flash",
} as const;

const DEFAULT_EMBEDDING_MODELS = {
  openai: "text-embedding-3-small",
  gemini: "gemini-embedding-001",
} as const;

/**
 * One factory for every provider, so the rest of the app only sees LangChain's
 * `BaseChatModel`. Temperature 0 keeps grading and answers repeatable for evals.
 */
export function chatModel(): BaseChatModel {
  const { LLM_PROVIDER, LLM_MODEL } = config();
  const model = LLM_MODEL ?? DEFAULT_CHAT_MODELS[LLM_PROVIDER];
  switch (LLM_PROVIDER) {
    case "openai":
      return new ChatOpenAI({ model, temperature: 0 });
    case "anthropic":
      return new ChatAnthropic({ model, temperature: 0 });
    case "gemini":
      return new ChatGoogleGenerativeAI({ model, temperature: 0 });
  }
}

export function embeddings(): Embeddings {
  const { EMBEDDINGS_PROVIDER, EMBEDDINGS_MODEL } = config();
  const model = EMBEDDINGS_MODEL ?? DEFAULT_EMBEDDING_MODELS[EMBEDDINGS_PROVIDER];
  switch (EMBEDDINGS_PROVIDER) {
    case "openai":
      return new OpenAIEmbeddings({ model });
    case "gemini":
      return new GoogleGenerativeAIEmbeddings({ model });
  }
}

export function modelLabel(): string {
  const { LLM_PROVIDER, LLM_MODEL } = config();
  return `${LLM_PROVIDER}:${LLM_MODEL ?? DEFAULT_CHAT_MODELS[LLM_PROVIDER]}`;
}
