import { config } from "../config";
import { chatModel, modelLabel } from "../models";
import type { AskResult } from "../types";
import { docStore } from "../vector-store";
import { langchainBrain } from "./brain";
import { askWithGraph } from "./graph";

/** Answers a question from the ingested documents with the configured model and store. */
export function ask(question: string): Promise<AskResult> {
  return askWithGraph(question, {
    store: docStore(),
    brain: langchainBrain(chatModel()),
    k: config().RETRIEVAL_K,
    model: modelLabel(),
  });
}
