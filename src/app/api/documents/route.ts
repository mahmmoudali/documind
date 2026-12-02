import { chunkText, fileToText, isSupported, SUPPORTED_EXTENSIONS } from "@/lib/ingest";
import { docStore } from "@/lib/vector-store";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Lists ingested files and their chunk counts. */
export async function GET() {
  try {
    return Response.json({ documents: await docStore().sources() });
  } catch (error) {
    console.error("list failed", error);
    return Response.json({ error: "Couldn't reach the vector store." }, { status: 502 });
  }
}

/** Uploads files (multipart field `files`), then extracts, chunks, embeds and stores them. */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const files = (form?.getAll("files") ?? []).filter((f): f is File => f instanceof File);
  if (files.length === 0) {
    return Response.json({ error: "Attach at least one file in the `files` field." }, { status: 400 });
  }

  const results: { source: string; chunks?: number; error?: string }[] = [];
  for (const file of files) {
    if (!isSupported(file.name)) {
      results.push({ source: file.name, error: `Unsupported type. Use ${SUPPORTED_EXTENSIONS.join(", ")}.` });
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      results.push({ source: file.name, error: "Larger than 10 MB." });
      continue;
    }
    try {
      const text = await fileToText(file.name, new Uint8Array(await file.arrayBuffer()));
      if (!text.trim()) {
        results.push({ source: file.name, error: "No text found (scanned PDFs need OCR first)." });
        continue;
      }
      const chunks = await chunkText(file.name, text);
      await docStore().upsert(chunks);
      results.push({ source: file.name, chunks: chunks.length });
    } catch (error) {
      console.error("ingest failed", file.name, error);
      results.push({ source: file.name, error: "Embedding or storage failed." });
    }
  }
  const ok = results.some((r) => r.chunks !== undefined);
  return Response.json({ results }, { status: ok ? 200 : 422 });
}

/** Removes every chunk from the store. */
export async function DELETE() {
  await docStore().clear();
  return Response.json({ ok: true });
}
