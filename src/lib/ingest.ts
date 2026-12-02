import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { extractText } from "unpdf";
import type { Chunk } from "./types";

export const SUPPORTED_EXTENSIONS = [".pdf", ".md", ".markdown", ".txt"] as const;

export function isSupported(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return SUPPORTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Plain text from an uploaded file. PDFs go through unpdf; everything else is read as UTF-8. */
export async function fileToText(fileName: string, bytes: Uint8Array): Promise<string> {
  if (fileName.toLowerCase().endsWith(".pdf")) {
    const { text } = await extractText(bytes, { mergePages: true });
    return text;
  }
  return new TextDecoder("utf-8").decode(bytes);
}

/**
 * Splits text into overlapping chunks. ~1,000 characters keeps each chunk on one topic,
 * and the 150-character overlap stops a fact from being cut in half at a boundary.
 */
export async function chunkText(source: string, text: string): Promise<Chunk[]> {
  const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 1000, chunkOverlap: 150 });
  const pieces = await splitter.splitText(text.replace(/\r\n/g, "\n").trim());
  return pieces.map((content, index) => ({
    id: `${slug(source)}#${index}`,
    source,
    index,
    content,
  }));
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-|-$/g, "");
}
