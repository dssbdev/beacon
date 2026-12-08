// The icons of the app, inlined as SVG so no icon package is needed. Each is drawn in strokes on
// a 24×24 box and takes its size and colour from className (size-* and the text colour).
import type { VocabIconName } from "@/lib/vocab";

function Svg({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {children}
    </svg>
  );
}

export function IconSun({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </Svg>
  );
}

export function IconMonth({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <rect x="3" y="4.5" width="18" height="16" rx="2" />
      <path d="M3 9.5h18M8 2.5v4M16 2.5v4" />
      <path d="M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 17h.01M12 17h.01" />
    </Svg>
  );
}

export function IconWeek({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M21 11V6.5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5" />
      <path d="M3 9.5h18M8 2.5v4M16 2.5v4" />
      <circle cx="17" cy="17" r="4.5" />
      <path d="M17 15.2V17l1.4 1" />
    </Svg>
  );
}

export function IconProjects({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      <path d="M8 13v3M12 11v5M16 14v2" />
    </Svg>
  );
}

export function IconPeople({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3.5 19.5c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8" />
      <circle cx="17" cy="9.5" r="2.4" />
      <path d="M16.2 14.6c2.3.2 3.9 1.7 4.4 4" />
    </Svg>
  );
}

export function IconTicket({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M3 9V7a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v2a2.5 2.5 0 0 0 0 6v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2a2.5 2.5 0 0 0 0-6Z" />
      <path d="M13.5 6v2.2M13.5 11v2M13.5 15.8V18" />
    </Svg>
  );
}

export function IconJournal({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M7 3.5h11a2 2 0 0 1 2 2V17a2.5 2.5 0 0 1-2.5 2.5H7" />
      <path d="M7 3.5a2.5 2.5 0 0 0-2.5 2.5v11A2.5 2.5 0 0 1 7 19.5" />
      <path d="M9.5 8h6M9.5 11.5h6" />
    </Svg>
  );
}

export function IconTemplates({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
      <path d="M3.5 9h17M9.5 9v11.5" />
    </Svg>
  );
}

export function IconMoon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
    </Svg>
  );
}

export function IconCheck({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M5 12.5l4.2 4.2L19 7" />
    </Svg>
  );
}

export function IconCopy({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <rect x="9" y="9" width="11.5" height="11.5" rx="2" />
      <path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5" />
    </Svg>
  );
}

export function IconChevronLeft({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M14.5 5.5 8 12l6.5 6.5" />
    </Svg>
  );
}

export function IconChevronRight({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M9.5 5.5 16 12l-6.5 6.5" />
    </Svg>
  );
}

export function IconChevronDown({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M5.5 9.5 12 16l6.5-6.5" />
    </Svg>
  );
}

export function IconPin({ className, filled }: { className?: string; filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M15 4.5 19.5 9l-3.2 1.1-2.7 2.7-.5 4.2-6.1-6.1 4.2-.5 2.7-2.7Z" />
      <path d="M9 15 4.5 19.5" />
    </svg>
  );
}

export function IconTasks({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M3.5 6.5 5 8l2.5-3M3.5 12.5 5 14l2.5-3M3.5 18.5 5 20l2.5-3" />
      <path d="M11 6h9.5M11 12h9.5M11 18h9.5" />
    </Svg>
  );
}

export function IconSearch({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20.5 20.5-4.9-4.9" />
    </Svg>
  );
}

export function IconComment({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M21 14.5a2 2 0 0 1-2 2H8l-4.5 4V5.5a2 2 0 0 1 2-2H19a2 2 0 0 1 2 2Z" />
    </Svg>
  );
}

export function IconFlag({ className, filled }: { className?: string; filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M5.5 21V4a1 1 0 0 1 1-1c4.5 0 6.5 2.5 11 1.5V14c-4.5 1-6.5-1.5-11-1.5" />
    </svg>
  );
}

export function IconPlus({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function IconTrash({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M4 6.5h16M9.5 6.5V4.8a1.3 1.3 0 0 1 1.3-1.3h2.4a1.3 1.3 0 0 1 1.3 1.3v1.7" />
      <path d="M6.5 6.5 7.3 19a1.8 1.8 0 0 0 1.8 1.7h5.8a1.8 1.8 0 0 0 1.8-1.7l.8-12.5" />
      <path d="M10 10.5v6M14 10.5v6" />
    </Svg>
  );
}

export function IconDiamond({ className, filled }: { className?: string; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M12 3.5 20.5 12 12 20.5 3.5 12Z" />
    </svg>
  );
}

export function IconArrowUp({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
    </Svg>
  );
}

export function IconArrowDown({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M12 5v14M5.5 12.5 12 19l6.5-6.5" />
    </Svg>
  );
}

export function IconExternal({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M14 4.5h5.5V10M19.5 4.5 11 13M9.5 5.5H6a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h10.5a2 2 0 0 0 2-2v-3.5" />
    </Svg>
  );
}

export function IconChart({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M4 4v15a1 1 0 0 0 1 1h15" />
      <path d="M8 16v-5M12.5 16V7.5M17 16v-3" />
    </Svg>
  );
}

export function IconAlert({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.8v4.9M12 16h.01" />
    </Svg>
  );
}

export function IconInfo({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11.3v4.9M12 8h.01" />
    </Svg>
  );
}

export function IconClock({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 1.8" />
    </Svg>
  );
}

export function IconHourglass({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M6.5 3.5h11M6.5 20.5h11" />
      <path d="M7.5 3.5v3.2c0 1.2.6 2.3 1.6 3L12 12l2.9-2.3c1-.7 1.6-1.8 1.6-3V3.5M7.5 20.5v-3.2c0-1.2.6-2.3 1.6-3L12 12l2.9 2.3c1 .7 1.6 1.8 1.6 3v3.2" />
    </Svg>
  );
}

export function IconList({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M8.5 6h12M8.5 12h12M8.5 18h12M4 6h.01M4 12h.01M4 18h.01" />
    </Svg>
  );
}

export function IconBoard({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <rect x="3.5" y="4" width="7" height="16" rx="1.8" />
      <rect x="13.5" y="4" width="7" height="10" rx="1.8" />
    </Svg>
  );
}

export function IconLink({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" />
    </Svg>
  );
}

export function IconClose({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  );
}

function IconBolt({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M13 3 5 13.5h6L10.5 21 19 10.5h-6.2Z" />
    </Svg>
  );
}

export function IconRepeat({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M17 3.5 20.5 7 17 10.5M20.5 7H8a4.5 4.5 0 0 0-4.5 4.5V12M7 20.5 3.5 17 7 13.5M3.5 17H16a4.5 4.5 0 0 0 4.5-4.5V12" />
    </Svg>
  );
}

export function IconSend({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M20.5 3.5 10 14M20.5 3.5 14 20.5 10 14 3.5 10Z" />
    </Svg>
  );
}

export function IconTarget({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 12h.01" />
    </Svg>
  );
}

/** The brand glyph — the Beacon lighthouse, filled, single-colour (currentColor).
    Same geometry as public/brand/beacon-mark.svg, on the 512 grid rather than the
    24 one, cropped tight to the tower: inside the 26px sidebar chip the beam rays
    of the full mark collapse into noise, so the silhouette carries it alone. */
export function IconBeacon({ className }: { className?: string }) {
  return (
    <svg viewBox="156 96 200 368" fill="currentColor" className={className} aria-hidden>
      <path d="M164 448h184l-13-30H177Z" />
      <path d="M200 418 227 254h58l27 164Z" />
      <rect x="208" y="232" width="96" height="20" rx="7" />
      <rect x="227" y="174" width="58" height="54" rx="9" />
      <path d="M219 174 256 130l37 44Z" />
      <rect x="251" y="108" width="10" height="24" rx="5" />
    </svg>
  );
}

export function IconArrowRight({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M5 12h13.5M13 6.5 18.5 12 13 17.5" />
    </Svg>
  );
}

export function IconBell({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15Z" />
      <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
    </Svg>
  );
}

/** Four-point spark — a computed insight / suggestion. */
export function IconSpark({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M12 3.5c.6 4.4 2.1 5.9 6.5 6.5-4.4.6-5.9 2.1-6.5 6.5-.6-4.4-2.1-5.9-6.5-6.5 4.4-.6 5.9-2.1 6.5-6.5Z" />
      <path d="M18.5 16v4M16.5 18h4" />
    </Svg>
  );
}

export function IconLayers({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="m12 3.5 8.5 4.5-8.5 4.5L3.5 8Z" />
      <path d="m3.5 12 8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5" />
    </Svg>
  );
}

const VOCAB_ICON: Record<VocabIconName, (props: { className?: string }) => React.ReactNode> = {
  link: IconLink,
  folder: IconProjects,
  table: IconTemplates,
  checklist: IconTasks,
  document: IconJournal,
  chat: IconComment,
  people: IconPeople,
  repeat: IconRepeat,
  spark: IconSpark,
  bolt: IconBolt,
  calendar: IconMonth,
  ticket: IconTicket,
  flag: IconFlag,
  target: IconTarget,
  chart: IconChart,
  layers: IconLayers,
};

/** The icon a project type or a link kind names in the config. */
export function VocabIcon({ name, className }: { name: VocabIconName; className?: string }) {
  const Icon = VOCAB_ICON[name];
  return <Icon className={className} />;
}
