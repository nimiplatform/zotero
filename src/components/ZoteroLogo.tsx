export function ZoteroLogo({ compact = false }: { readonly compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 32 32"
        className="h-6 w-6 shrink-0"
        aria-hidden="true"
      >
        <rect
          x="1.5"
          y="1.5"
          width="29"
          height="29"
          rx="6.5"
          fill="var(--zot-surface)"
          stroke="var(--zot-border-strong)"
          strokeWidth="1.25"
        />
        <rect x="27" y="7" width="3.5" height="6" rx="1" fill="#2ea8e5" />
        <rect x="27" y="14.5" width="3.5" height="6" rx="1" fill="#5fb236" />
        <rect x="27" y="22" width="3.5" height="4.5" rx="1" fill="#eab308" />
        <path
          d="M22.5 9.2L12.1 22.8H22.9V25.2H8.5V23.3L18.9 9.7H9V7.3H22.5V9.2Z"
          fill="var(--zot-accent)"
        />
      </svg>
      {!compact && (
        <span className="text-[15px] font-bold tracking-tight text-[var(--zot-text)]">
          <span className="text-[var(--zot-accent)]">Z</span>otero
        </span>
      )}
    </span>
  );
}
