import { z } from "zod";
import { ask } from "@/lib/rag";

const Body = z.object({ question: z.string().trim().min(3).max(1000) });

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Send { question } with 3–1000 characters." }, { status: 400 });
  }
  try {
    return Response.json(await ask(parsed.data.question));
  } catch (error) {
    console.error("ask failed", error);
    return Response.json(
      { error: "The model or vector store failed. Check your API keys and that Chroma is running." },
      { status: 502 },
    );
  }
}
