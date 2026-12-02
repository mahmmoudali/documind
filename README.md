# DocuMind

Ask questions about your own documents and get answers with citations. DocuMind is a learning project
that covers the main building blocks of a production AI app: **RAG with a vector database, an agentic
LangGraph workflow, structured outputs, multiple LLM providers, human-in-the-loop review, an MCP server
and automated evals.**

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS · shadcn/ui · LangChain.js ·
LangGraph.js · Chroma · OpenAI / Anthropic / Gemini · Model Context Protocol · Promptfoo · Vitest

## How it works

```mermaid
flowchart LR
  U[Upload PDF / MD / TXT] --> S[Split into ~1,000-char chunks] --> E[Embed: OpenAI or Gemini] --> C[(Chroma)]
  Q[Question] --> R[retrieve top-k]
  C --> R
  R --> G{grade: LLM picks relevant chunks}
  G -- some relevant --> A[generate: cited answer + confidence]
  G -- none, first try --> W[rewrite query] --> R
  G -- none after rewrite --> N[withhold answer, flag for review]
```

- **Corrective RAG (LangGraph):** retrieved chunks are graded by the LLM before answering, so
  off-topic text never reaches the prompt. A vague question gets one rewritten retry. If nothing
  relevant turns up, the app says so instead of guessing.
- **Structured outputs:** grading, rewriting and answering each return JSON validated against a
  zod schema (`src/lib/rag/brain.ts`), so the workflow never parses free text.
- **Citation checks:** citations that point to chunks the model wasn't given are dropped, and an
  answer left with no valid citation is downgraded to low confidence.
- **Human-in-the-loop:** low-confidence answers are flagged "Needs review". Users can rate any answer
  and correct it. Feedback is saved to `data/feedback.jsonl` and can be turned into new eval cases.
- **Observability:** each answer shows its workflow steps with timings, total latency, token use
  and the model it came from.
- **Provider-agnostic:** switch between OpenAI, Anthropic and Gemini with one env variable (`src/lib/models.ts`).
- **MCP server:** `mcp/server.mts` exposes `list_documents`, `search_documents` and `ask_documents`
  to any MCP client, such as Claude Code, Claude Desktop or Cursor.

## Run it

```bash
npm install
cp .env.example .env        # add at least one API key
npm run chroma              # terminal 1: local Chroma on :8000, data in .chroma/
npm run dev                 # terminal 2: http://localhost:3000
npm run ingest -- evals/corpus   # optional: load the sample handbook
```

Without `CHROMA_URL`, an in-memory store is used. It's fine for a quick try, but it's lost on restart.

## Use it from Claude Code (MCP)

```bash
claude mcp add documind -- npm --prefix "$(pwd)" run --silent mcp
```

Then ask Claude Code something like "use documind to find our hotel limit for Dubai". The MCP server
reads the same Chroma collection as the web app.

## Tests and evals

```bash
npm test          # unit tests: every graph branch, citation checks, chunking, retrieval (no API key needed)
npm run eval      # Promptfoo suite against the running app (needs the sample corpus ingested)
npm run eval:view # browse results
```

`evals/promptfooconfig.yaml` checks four things:

| Metric | How |
|---|---|
| Accuracy | expected facts present + `llm-rubric` grading |
| Grounding | the answer cites the right source document |
| Refusal | out-of-scope questions are withheld and flagged for review |
| Latency / tokens | every answer under 15 s; token use recorded per test |

Run the suite against each provider (`LLM_PROVIDER=openai|anthropic|gemini`) to compare quality,
latency and cost on the same questions.

## Project layout

```
src/lib/rag/graph.ts     LangGraph workflow (retrieve → grade → rewrite → generate)
src/lib/rag/brain.ts     the three LLM calls, with zod structured outputs
src/lib/vector-store.ts  Chroma and in-memory stores behind one interface
src/lib/ingest.ts        PDF/Markdown/text extraction and chunking
src/app/api/*            ask, documents (upload/list/clear), feedback
src/components/*         chat UI with citations, confidence, steps and feedback
mcp/server.mts           MCP server (stdio)
evals/                   Promptfoo config + sample corpus (fictional company)
tests/                   Vitest
```

## Ideas to extend

- Stream answers token by token
- Hybrid search (keyword + vector) with Chroma's full-text index
- Turn `data/feedback.jsonl` corrections into eval cases automatically
- Pinecone as a third `DocStore` implementation
