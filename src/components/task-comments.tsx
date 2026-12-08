"use client";

import { useRef } from "react";
import { actionAddTaskComment, actionDeleteTaskComment } from "@/app/actions";
import { IconBell, IconSend } from "@/components/icons";
import { GhostDelete } from "@/components/task-controls";
import { DayText } from "@/components/due-date";
import { OwnerAvatar } from "@/components/ui";
import { fmtStamp, relTime } from "@/lib/dates";

type Comment = { id: number; id_task: number; body_md: string; date_created: string };

// A chase is logged as a comment (chaseTouch in db/mutations): 'Chase #N — next YYYY-MM-DD', then
// an optional note on the lines below. Such a comment renders as a chase entry, not as raw text.
const CHASE_COMMENT = /^Chase #(\d+) — next (\d{4}-\d{2}-\d{2})(?:\n([\s\S]*))?$/;

/** One entry of the timeline: an avatar, a heading line with the time and a delete button, then the text in a bubble. */
function Entry({ comment, avatar, heading, deleteLabel, children }: { comment: Comment; avatar: React.ReactNode; heading: React.ReactNode; deleteLabel: string; children?: React.ReactNode }) {
  return (
    <li className="group flex items-start gap-2.5">
      {avatar}
      <div className="min-w-0 flex-1">
        <div className="flex min-h-[26px] items-center gap-1.5 text-[12.5px]">
          {heading}
          <span className="text-muted-foreground/50">·</span>
          {/* The relative time is computed in the browser and may differ from the server's by a minute. */}
          <span data-tip={fmtStamp(comment.date_created)} suppressHydrationWarning className="shrink-0 text-muted-foreground">
            {relTime(comment.date_created)}
          </span>
          <GhostDelete onDelete={() => actionDeleteTaskComment(comment.id)} label={deleteLabel} className="ml-auto" />
        </div>
        {children}
      </div>
    </li>
  );
}

const BUBBLE = "w-fit max-w-full whitespace-pre-wrap break-words rounded-[14px] rounded-tl-[5px] bg-muted/70 px-3 py-2 text-[13.5px] leading-relaxed";

/**
 * The comments of a task and the composer under them, for the task panel. Beacon has one user, so
 * every comment is the owner's. The composer clears itself once the comment is saved;
 * Ctrl+Enter (Cmd+Enter) sends from the text box.
 */
export function TaskComments({ comments, taskId, owner }: { comments: Comment[]; taskId: number; owner: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const submit = async (formData: FormData) => {
    await actionAddTaskComment(formData);
    formRef.current?.reset();
  };

  return (
    <div className="space-y-3">
      {comments.length > 0 && (
        <ol className="space-y-3.5">
          {comments.map((comment) => {
            const chase = comment.body_md.match(CHASE_COMMENT);
            if (!chase) {
              return (
                <Entry key={comment.id} comment={comment} avatar={<OwnerAvatar name={owner} />} heading={<span className="font-medium">{owner}</span>} deleteLabel="Delete comment">
                  <div className={`mt-0.5 ${BUBBLE}`}>{comment.body_md}</div>
                </Entry>
              );
            }
            const [, number, nextChase, note] = chase;
            return (
              <Entry
                key={comment.id}
                comment={comment}
                avatar={
                  <span className="tone-amber flex size-[26px] shrink-0 items-center justify-center rounded-full">
                    <IconBell className="size-3.5" />
                  </span>
                }
                heading={
                  <>
                    <span className="font-medium">Chase #{number}</span>
                    <span className="text-muted-foreground">
                      · next chase <DayText date={nextChase} />
                    </span>
                  </>
                }
                deleteLabel="Delete entry"
              >
                {note?.trim() && <div className={`mt-1 ${BUBBLE}`}>{note.trim()}</div>}
              </Entry>
            );
          })}
        </ol>
      )}
      <form ref={formRef} action={submit} className="ui-row-card overflow-hidden transition-shadow focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25">
        <input type="hidden" name="id_task" value={taskId} />
        <textarea
          name="body"
          rows={2}
          required
          aria-label="Comment"
          placeholder={comments.length === 0 ? "No comments yet — note what was said or decided, so future-you has the story…" : "Add a comment…"}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") e.currentTarget.form?.requestSubmit();
          }}
          className="block max-h-48 min-h-16 w-full resize-none bg-transparent px-3 pb-1 pt-2.5 text-[13.5px] leading-relaxed outline-none field-sizing-content placeholder:text-muted-foreground/60"
        />
        <div className="flex items-center justify-between gap-3 pb-2 pl-3 pr-2">
          <span className="flex items-center gap-1 text-[12px] text-muted-foreground">
            <kbd className="ui-kbd">Ctrl</kbd>
            <kbd className="ui-kbd">Enter</kbd>
            <span className="ml-0.5">to send</span>
          </span>
          <button className="ui-btn-primary">
            <IconSend className="size-3.5" />
            Comment
          </button>
        </div>
      </form>
    </div>
  );
}
