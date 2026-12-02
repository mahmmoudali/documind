"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnswerCard } from "@/components/answer-card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { AskResult } from "@/lib/types";

type Doc = { source: string; chunks: number };
type Turn = { question: string; result?: AskResult; error?: string };

const EXAMPLES = [
  "How many vacation days do new employees get?",
  "What is the expense limit for client dinners?",
  "Who approves remote work from another country?",
];

export function DocuMindApp() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [docError, setDocError] = useState<string>();
  const [uploading, setUploading] = useState(false);
  const [uploadNote, setUploadNote] = useState<string>();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const applyDocs = useCallback((ok: boolean, body: { documents?: Doc[]; error?: string }) => {
    if (ok) {
      setDocs(body.documents ?? []);
      setDocError(undefined);
    } else setDocError(body.error);
  }, []);

  const loadDocs = useCallback(async () => {
    const res = await fetch("/api/documents");
    applyDocs(res.ok, await res.json());
  }, [applyDocs]);

  useEffect(() => {
    let active = true;
    fetch("/api/documents").then(async (res) => {
      const body = await res.json();
      if (active) applyDocs(res.ok, body);
    });
    return () => {
      active = false;
    };
  }, [applyDocs]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns]);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setUploadNote(undefined);
    const form = new FormData();
    for (const f of Array.from(files)) form.append("files", f);
    const res = await fetch("/api/documents", { method: "POST", body: form });
    const body = await res.json();
    const failed = (body.results ?? []).filter((r: { error?: string }) => r.error);
    setUploadNote(failed.length ? failed.map((r: { source: string; error: string }) => `${r.source}: ${r.error}`).join("\n") : undefined);
    setUploading(false);
    if (fileInput.current) fileInput.current.value = "";
    loadDocs();
  }

  async function clearAll() {
    await fetch("/api/documents", { method: "DELETE" });
    loadDocs();
  }

  async function submit(q: string) {
    const text = q.trim();
    if (text.length < 3 || asking) return;
    setQuestion("");
    setAsking(true);
    setTurns((t) => [...t, { question: text }]);
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: text }),
    });
    const body = await res.json();
    setTurns((t) => t.map((turn, i) => (i === t.length - 1 ? (res.ok ? { ...turn, result: body } : { ...turn, error: body.error }) : turn)));
    setAsking(false);
  }

  return (
    <div className="mx-auto grid h-dvh w-full max-w-6xl grid-cols-1 md:grid-cols-[280px_1fr]">
      <aside className="flex flex-col gap-4 border-b p-5 md:border-b-0 md:border-r">
        <div>
          <h1 className="text-xl font-semibold">DocuMind</h1>
          <p className="text-sm text-muted-foreground">Ask your documents. Every answer is cited.</p>
        </div>

        <input
          ref={fileInput}
          type="file"
          multiple
          accept=".pdf,.md,.markdown,.txt"
          className="hidden"
          onChange={(e) => upload(e.target.files)}
        />
        <Button onClick={() => fileInput.current?.click()} disabled={uploading}>
          {uploading ? "Embedding…" : "Upload PDF, Markdown or text"}
        </Button>
        {uploadNote && <p className="whitespace-pre-wrap text-xs text-rose-600">{uploadNote}</p>}

        <div className="flex-1 space-y-1 overflow-y-auto">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Documents</h2>
          {docError && <p className="text-xs text-rose-600">{docError}</p>}
          {docs.length === 0 && !docError && <p className="text-sm text-muted-foreground">None yet.</p>}
          {docs.map((d) => (
            <div key={d.source} className="flex justify-between gap-2 text-sm">
              <span className="truncate">{d.source}</span>
              <span className="shrink-0 text-muted-foreground">{d.chunks} chunks</span>
            </div>
          ))}
        </div>
        {docs.length > 0 && (
          <Button variant="ghost" size="sm" onClick={clearAll}>Remove all documents</Button>
        )}
      </aside>

      <main className="flex min-h-0 flex-col">
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {turns.length === 0 && (
            <div className="mx-auto mt-16 max-w-md space-y-3 text-center">
              <p className="text-muted-foreground">
                Upload documents, then ask a question. Try the sample handbook in <code>evals/corpus</code>:
              </p>
              {EXAMPLES.map((e) => (
                <button key={e} onClick={() => submit(e)} className="block w-full rounded-md border px-3 py-2 text-sm hover:bg-muted">
                  {e}
                </button>
              ))}
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className="space-y-3">
              <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-primary px-4 py-2 text-primary-foreground">{t.question}</p>
              {t.result && <AnswerCard question={t.question} result={t.result} />}
              {t.error && <p className="text-sm text-rose-600">{t.error}</p>}
              {!t.result && !t.error && <p className="animate-pulse text-sm text-muted-foreground">Retrieving and grading…</p>}
            </div>
          ))}
          <div ref={bottom} />
        </div>

        <form
          className="flex gap-2 border-t p-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit(question);
          }}
        >
          <Textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(question);
              }
            }}
            placeholder="Ask a question about your documents…"
            className="min-h-11 resize-none"
            rows={1}
          />
          <Button type="submit" disabled={asking || question.trim().length < 3}>Ask</Button>
        </form>
      </main>
    </div>
  );
}
