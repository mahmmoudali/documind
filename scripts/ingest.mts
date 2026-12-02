/**
 * Ingests files or folders from the command line into the configured store (needs CHROMA_URL to persist).
 *
 *   npm run ingest -- evals/corpus
 */
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { chunkText, fileToText, isSupported } from "../src/lib/ingest";
import { docStore } from "../src/lib/vector-store";

async function collect(target: string): Promise<string[]> {
  const info = await stat(target);
  if (info.isFile()) return isSupported(target) ? [target] : [];
  const entries = await readdir(target);
  const nested = await Promise.all(entries.map((e) => collect(path.join(target, e))));
  return nested.flat();
}

const targets = process.argv.slice(2);
if (targets.length === 0) {
  console.error("Usage: npm run ingest -- <file-or-folder> [...]");
  process.exit(1);
}

const files = (await Promise.all(targets.map(collect))).flat();
for (const file of files) {
  const text = await fileToText(file, new Uint8Array(await readFile(file)));
  const chunks = await chunkText(path.basename(file), text);
  await docStore().upsert(chunks);
  console.log(`${path.basename(file)}: ${chunks.length} chunks`);
}
console.log(`Done: ${files.length} file(s).`);
