"use client";

import { createContext, useContext } from "react";
import { DEFAULT_VOCAB, type Vocab } from "@/lib/vocab";

const VocabContext = createContext<Vocab>(DEFAULT_VOCAB);

/** Hands the configured vocabulary (project types, roles, link kinds) to client components. Mounted once, in the root layout. */
export function VocabProvider({ vocab, children }: { vocab: Vocab; children: React.ReactNode }) {
  return <VocabContext.Provider value={vocab}>{children}</VocabContext.Provider>;
}

export const useVocab = (): Vocab => useContext(VocabContext);
