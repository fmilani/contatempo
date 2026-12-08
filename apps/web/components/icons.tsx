type IconProps = { path: string; filled?: boolean }

function Icon({ path, filled }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  )
}

export const PencilIcon = () => <Icon path="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
export const TrashIcon = () => <Icon path="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5" />
export const XIcon = () => <Icon path="M18 6 6 18M6 6l12 12" />
export const PlusIcon = () => <Icon path="M5 12h14M12 5v14" />
export const ChevronLeftIcon = () => <Icon path="m15 18-6-6 6-6" />
export const ChevronRightIcon = () => <Icon path="m9 18 6-6-6-6" />
export const PlayIcon = () => <Icon filled path="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
export const StopIcon = () => <Icon filled path="M7 6h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z" />
export const TagIcon = () => (
  <Icon path="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4ZM7.5 7.5h.01" />
)
export const CheckIcon = () => <Icon path="M20 6 9 17l-5-5" />
export const MoonIcon = () => <Icon path="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
export const SunIcon = () => (
  <Icon path="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
)
export const ChevronDownIcon = () => <Icon path="m6 9 6 6 6-6" />
export const CollapseAllIcon = () => <Icon path="M7 20l5-5 5 5M7 4l5 5 5-5" />
export const ExpandAllIcon = () => <Icon path="M7 15l5 5 5-5M7 9l5-5 5 5" />
export const MailIcon = () => (
  <Icon path="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM3 7l9 6 9-6" />
)

// The page tabs. The current page's icon is filled, the way app tab bars show where you are.
export const TrackIcon = ({ active = false }: { active?: boolean }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="13" r="8" fill={active ? "currentColor" : "none"} />
    <path d="M12 9v4l2.5 2.5" stroke={active ? "var(--ui-background)" : "currentColor"} />
    <path d="M10 2h4" />
  </svg>
)
export const HistoryIcon = ({ active = false }: { active?: boolean }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" fill={active ? "currentColor" : "none"} />
    <path d="M8 2.5v4M16 2.5v4" />
    <path d="M7.5 12h3M13.5 12h3M7.5 16h3" stroke={active ? "var(--ui-background)" : "currentColor"} />
  </svg>
)
