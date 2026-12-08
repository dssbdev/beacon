"use client";

import { useState } from "react";
import { IconCheck, IconCopy } from "@/components/icons";
import { cn } from "@/lib/utils";

const COPIED_FLASH_MS = 1500;

/**
 * Copies ready-made chat text (lib/chat-format) to the clipboard; the button reads "Copied" for
 * a moment as confirmation. `brand` is the green button, for a surface whose one action is to copy.
 */
export function CopyButton({ text, label = "Copy for chat", brand = false }: { text: string; label?: string; brand?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), COPIED_FLASH_MS);
  };
  return (
    <button type="button" onClick={copy} className={cn(brand ? "ui-btn-brand" : "ui-btn", copied && !brand && "text-tone-green")}>
      {copied ? <IconCheck className="size-4" /> : <IconCopy className={cn("size-4", !brand && "text-muted-foreground")} />}
      {copied ? "Copied" : label}
    </button>
  );
}
