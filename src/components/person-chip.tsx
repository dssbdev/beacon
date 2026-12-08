import { cn } from "@/lib/utils";

const SIZE_CLASS = {
  sm: "size-5 text-[9px]",
  md: "size-[26px] text-[10.5px]",
  lg: "size-10 text-[15px]",
};

/** A person as a round avatar: their initials on their colour, the full name in the tooltip. */
export function PersonChip({ initials, color, name, size = "md" }: { initials: string; color?: string | null; name?: string; size?: keyof typeof SIZE_CLASS }) {
  return (
    <span
      data-tip={name ?? initials}
      className={cn("inline-flex shrink-0 select-none items-center justify-center rounded-full text-center font-medium leading-none tracking-tight text-white", SIZE_CLASS[size])}
      style={{ backgroundColor: color ?? "#8b8b92" }}
    >
      {initials}
    </span>
  );
}
