"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";

type Props = { taskId: number; className?: string; children: React.ReactNode };

/** Links to the page you are on with task=<id> added, so the task panel opens in place and every other query parameter stays. */
function CurrentPageLink({ taskId, className, children }: Props) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const params = new URLSearchParams(searchParams);
  params.set("task", String(taskId));
  return (
    <Link href={`${pathname}?${params.toString()}`} scroll={false} className={className}>
      {children}
    </Link>
  );
}

/**
 * A link from the daily rail that opens a task in the panel of the current page.
 * useSearchParams needs a Suspense boundary wherever a page is prerendered; the fallback is the
 * same link without the other parameters, so the rail never renders empty.
 */
export function RailTaskLink(props: Props) {
  return (
    <Suspense
      fallback={
        <Link href={`?task=${props.taskId}`} scroll={false} className={props.className}>
          {props.children}
        </Link>
      }
    >
      <CurrentPageLink {...props} />
    </Suspense>
  );
}
