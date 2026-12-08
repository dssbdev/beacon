import { getDaily, getEventsFor } from "@/db/queries";
import { dayStr, fmtDay, todayStr } from "@/lib/dates";
import { toneClass } from "@/lib/style";
import { CARRIED_TOO_OFTEN } from "@/lib/tasks";
import { clip } from "@/lib/text";
import { actionDailyAdd } from "@/app/actions";
import { DailyCheck, DailyDelete } from "@/components/task-controls";
import { DayText } from "@/components/due-date";
import { PersonChip } from "@/components/person-chip";
import { RailTaskLink } from "@/components/rail-task-link";
import { CarriedPill, Dot, Pill, ProjectLabel, Ring, type Tone } from "@/components/ui";
import { IconCheck, IconClock, IconRepeat, IconSpark, IconSun } from "@/components/icons";
import { cn } from "@/lib/utils";

// The right rail: today's list. Events dated today appear on their own; every other point is
// added by hand or through the MCP tools. Unfinished points roll over to the next day inside
// getDaily, which moves them to today and counts the carry.

const SECTION_LABEL = "mb-2 flex items-center gap-1.5 px-1 text-[12.5px] font-medium text-muted-foreground";
const ROW_CARD = "ui-row-card flex gap-2.5 px-3 py-2.5 text-[13.5px] leading-snug";
const TOMORROW_SHOWN = 4;

type Nudge = { tone: Tone; icon: React.ReactNode; text: React.ReactNode };

export async function DailyRail() {
  const today = todayStr();
  const tomorrow = dayStr(1);
  const [points, eventsToday, eventsTomorrow] = await Promise.all([getDaily(today), getEventsFor(today), getEventsFor(tomorrow)]);
  const doneCount = points.filter((point) => point.is_done).length;
  const open = points.filter((point) => !point.is_done);
  const mostCarried = open.filter((point) => point.count_carried >= CARRIED_TOO_OFTEN).sort((a, b) => b.count_carried - a.count_carried)[0];

  // The one sentence of the rail: the most useful thing to say about the list as it stands.
  const nudge: Nudge =
    points.length === 0
      ? { tone: "gray", icon: <IconSun />, text: "An empty list is a plan too. Add the two or three points that would make today a win." }
      : open.length === 0
        ? { tone: "green", icon: <IconCheck />, text: "Everything on today's list is done. Anything worth remembering belongs in the journal." }
        : mostCarried
          ? { tone: "amber", icon: <IconRepeat />, text: <>“{clip(mostCarried.task?.title ?? mostCarried.text_content ?? "", 42)}” has rolled over {mostCarried.count_carried} times. Do it first or drop it — carrying is a decision too.</> }
          : { tone: "green", icon: <IconSpark />, text: <>{open.length} to go{doneCount > 0 && `, ${doneCount} done`}. Unfinished points roll to tomorrow on their own, with a carry count, so nothing slips quietly.</> };

  return (
    <aside className="relative z-[60] flex w-72 shrink-0 flex-col gap-6 overflow-y-auto bg-card px-4 pb-5 pt-6 shadow-[-1px_0_0_var(--border)]">
      <div className="flex items-center gap-3 px-1">
        <Ring value={points.length ? (doneCount / points.length) * 100 : 0} size={44}>
          {points.length ? `${doneCount}/${points.length}` : "0"}
        </Ring>
        <div className="min-w-0">
          <div className="text-[17px] font-medium leading-6 tracking-[-0.01em]">Today</div>
          <div className="truncate text-[12.5px] text-muted-foreground">
            <DayText date={today} long />
          </div>
        </div>
      </div>

      {eventsToday.length > 0 && (
        <section>
          <div className={SECTION_LABEL}>
            <IconClock className="size-3.5" />
            On the clock
            <span className="ui-count ml-auto">{eventsToday.length}</span>
          </div>
          <ul className="space-y-1.5">
            {eventsToday.map((task) => (
              <li key={task.id}>
                <RailTaskLink taskId={task.id} className={cn(ROW_CARD, "items-start transition-colors hover:bg-accent/60")}>
                  <Pill tone="amber" className="mt-px shrink-0">
                    {task.time_start ?? "today"}
                  </Pill>
                  <span className="min-w-0">
                    <span className="block">{task.title}</span>
                    {task.project && (
                      <span className="ui-meta mt-1">
                        <ProjectLabel project={task.project} />
                      </span>
                    )}
                  </span>
                </RailTaskLink>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className={SECTION_LABEL}>
          Points
          {points.length > 0 && <span className="ui-count ml-auto">{open.length}</span>}
        </div>
        <form action={actionDailyAdd} className="mb-2">
          <input name="text" placeholder="Add a point…" autoComplete="off" className="ui-input h-9" />
        </form>
        {points.length > 0 && (
          <ul className="space-y-1.5">
            {points.map((point) => (
              <li key={point.id} className={cn(ROW_CARD, "group items-center", point.is_done && "bg-muted/40")}>
                <DailyCheck id={point.id} done={point.is_done} />
                {point.task ? (
                  <RailTaskLink taskId={point.task.id} className={cn("min-w-0 flex-1 transition-opacity hover:opacity-75", point.is_done && "text-muted-foreground line-through")}>
                    <span className="block truncate">{point.task.title}</span>
                    {(point.task.project || point.task.person) && (
                      <span className="ui-meta mt-0.5">
                        {point.task.project && <ProjectLabel project={point.task.project} />}
                        {point.task.person && <PersonChip initials={point.task.person.initials} color={point.task.person.color} name={point.task.person.name} size="sm" />}
                      </span>
                    )}
                  </RailTaskLink>
                ) : (
                  <span className={cn("min-w-0 flex-1", point.is_done && "text-muted-foreground line-through")}>{point.text_content}</span>
                )}
                {point.count_carried > 0 && !point.is_done && (
                  <CarriedPill count={point.count_carried} tip={`rolled over ${point.count_carried}× · added ${fmtDay(point.date_created)}`} />
                )}
                <DailyDelete id={point.id} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className={cn("flex items-start gap-2.5 rounded-[14px] px-3 py-2.5 text-[12.5px] leading-[18px]", toneClass(nudge.tone))}>
        <span className="mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-[6px] bg-current [&>svg]:size-3 [&>svg]:text-card">{nudge.icon}</span>
        <span className="min-w-0">{nudge.text}</span>
      </div>

      {eventsTomorrow.length > 0 && (
        <section>
          <div className={SECTION_LABEL}>
            Tomorrow
            <span className="font-normal text-muted-foreground/80">
              · <DayText date={tomorrow} />
            </span>
          </div>
          <ul className="space-y-0.5">
            {eventsTomorrow.slice(0, TOMORROW_SHOWN).map((task) => (
              <li key={task.id}>
                <RailTaskLink taskId={task.id} className="flex items-center gap-2.5 rounded-[10px] px-1 py-1.5 text-[13px] transition-colors hover:bg-accent">
                  <span className="w-10 shrink-0 text-[12px] tabular-nums text-muted-foreground">{task.time_start ?? "—"}</span>
                  <span className="min-w-0 flex-1 truncate">{task.title}</span>
                  {task.project && <Dot color={task.project.color} />}
                </RailTaskLink>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
