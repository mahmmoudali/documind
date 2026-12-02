import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

/**
 * Human-in-the-loop feedback: a person rates an answer and can correct it. Each entry is one JSON
 * line in data/feedback.jsonl. Corrected answers are ready to become new eval cases (see evals/).
 */
const Body = z.object({
  question: z.string().min(1).max(1000),
  answer: z.string().max(10_000),
  rating: z.enum(["up", "down"]),
  correction: z.string().max(5_000).optional(),
  confidence: z.enum(["high", "medium", "low"]),
  model: z.string().max(200),
});

const FILE = path.join(process.cwd(), "data", "feedback.jsonl");

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid feedback." }, { status: 400 });
  await mkdir(path.dirname(FILE), { recursive: true });
  await appendFile(FILE, JSON.stringify({ ...parsed.data, at: new Date().toISOString() }) + "\n");
  return Response.json({ ok: true });
}
