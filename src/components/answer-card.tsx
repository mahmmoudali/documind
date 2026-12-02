"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { AskResult, Confidence } from "@/lib/types";

const CONFIDENCE_STYLE: Record<Confidence, string> = {
  high: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  medium: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  low: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300",
};

export function AnswerCard({ question, result }: { question: string; result: AskResult }) {
  const [showTrace, setShowTrace] = useState(false);
  const [feedback, setFeedback] = useState<"idle" | "correcting" | "sent">("idle");
  const [correction, setCorrection] = useState("");

  async function send(rating: "up" | "down", text?: string) {
    await fetch("/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        question,
        answer: result.answer,
        rating,
        correction: text || undefined,
        confidence: result.confidence,
        model: result.model,
      }),
    });
    setFeedback("sent");
  }

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      {result.needsReview && (
        <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
          Needs review: the documents don’t clearly support this answer. Check it before you rely on it.
        </p>
      )}

      <p className="whitespace-pre-wrap leading-relaxed">{result.answer}</p>

      {result.citations.length > 0 && (
        <ol className="space-y-2">
          {result.citations.map((c, i) => (
            <li key={c.chunkId} className="rounded-md bg-muted/60 px-3 py-2 text-sm">
              <span className="font-medium">[{i + 1}] {c.source}</span>
              <span className="text-muted-foreground"> · chunk {c.chunkId.split("#")[1]}</span>
              <blockquote className="mt-1 border-l-2 pl-2 italic text-muted-foreground">“{c.quote}”</blockquote>
            </li>
          ))}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge className={CONFIDENCE_STYLE[result.confidence]}>confidence: {result.confidence}</Badge>
        <span>{(result.latencyMs / 1000).toFixed(1)} s</span>
        <span>·</span>
        <span>{result.usage.total.toLocaleString()} tokens</span>
        <span>·</span>
        <span>{result.model}</span>
        <button className="ml-auto underline-offset-2 hover:underline" onClick={() => setShowTrace((v) => !v)}>
          {showTrace ? "Hide" : "Show"} steps
        </button>
      </div>

      {showTrace && (
        <ol className="space-y-1 rounded-md border px-3 py-2 font-mono text-xs">
          {result.trace.map((t, i) => (
            <li key={i}>
              <span className="font-semibold">{t.step}</span> <span className="text-muted-foreground">({t.ms} ms)</span> {t.detail}
            </li>
          ))}
        </ol>
      )}

      <div className="flex items-center gap-2 border-t pt-3 text-sm">
        {feedback === "sent" ? (
          <span className="text-muted-foreground">Thanks, feedback saved.</span>
        ) : feedback === "correcting" ? (
          <div className="w-full space-y-2">
            <Textarea
              placeholder="What should the answer be? (optional)"
              value={correction}
              onChange={(e) => setCorrection(e.target.value)}
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => send("down", correction)}>Send</Button>
              <Button size="sm" variant="ghost" onClick={() => setFeedback("idle")}>Cancel</Button>
            </div>
          </div>
        ) : (
          <>
            <span className="text-muted-foreground">Was this right?</span>
            <Button size="sm" variant="outline" onClick={() => send("up")}>Yes</Button>
            <Button size="sm" variant="outline" onClick={() => setFeedback("correcting")}>No, correct it</Button>
          </>
        )}
      </div>
    </div>
  );
}
