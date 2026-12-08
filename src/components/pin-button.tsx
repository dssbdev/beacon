"use client";

import { useTransition } from "react";
import { actionToggleProjectPin } from "@/app/actions";
import { IconPin } from "@/components/icons";
import { cn } from "@/lib/utils";

/** Pins a project to the sidebar or unpins it. Safe inside a link: the click does not follow it. */
export function PinButton({ id, pinned, className }: { id: number; pinned: boolean; className?: string }) {
  const [pending, start] = useTransition();
  const label = pinned ? "Unpin from sidebar" : "Pin to sidebar";
  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        start(() => actionToggleProjectPin(id, !pinned));
      }}
      disabled={pending}
      data-tip={label}
      aria-label={label}
      className={cn("ui-icon-btn", pinned && "text-primary hover:text-primary", pending && "opacity-40", className)}
    >
      <IconPin className="size-4" filled={pinned} />
    </button>
  );
}
