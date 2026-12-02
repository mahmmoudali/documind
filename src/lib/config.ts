import { z } from "zod";

/**
 * All runtime settings come from environment variables (see `.env.example`).
 * Parsing them once with zod gives typed values and a clear error when one is wrong.
 */
const EnvSchema = z.object({
  /** Which chat model family answers questions. */
  LLM_PROVIDER: z.enum(["openai", "anthropic", "gemini"]).default("openai"),
  /** Optional model override; each provider has a sensible default in `models.ts`. */
  LLM_MODEL: z.string().min(1).optional(),
  /** Anthropic has no embeddings API, so embeddings come from OpenAI or Gemini. */
  EMBEDDINGS_PROVIDER: z.enum(["openai", "gemini"]).default("openai"),
  EMBEDDINGS_MODEL: z.string().min(1).optional(),
  /** Chroma server URL. Unset: an in-memory store is used (fine for demos, lost on restart). */
  CHROMA_URL: z.url().optional(),
  CHROMA_COLLECTION: z.string().min(1).default("documind"),
  /** How many chunks to retrieve per question. */
  RETRIEVAL_K: z.coerce.number().int().min(1).max(20).default(6),
});

export type AppConfig = z.infer<typeof EnvSchema>;

let cached: AppConfig | undefined;

export function config(): AppConfig {
  cached ??= EnvSchema.parse(process.env);
  return cached;
}
