import type { ClientIcon } from "@/sim/flow/request-flow.ts";

// Drawn icons, one stroke weight, in currentColor.
const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function ClientGlyph({ icon, className }: { icon: ClientIcon; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      {icon === "person" && (
        <g {...common}>
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
        </g>
      )}
      {icon === "job" && (
        <g {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 7.5V12l3 2" />
        </g>
      )}
      {icon === "script" && (
        <g {...common}>
          <rect x="3" y="4.5" width="18" height="15" rx="2" />
          <path d="M7 10l3 2.5L7 15M12.5 15h4.5" />
        </g>
      )}
      {icon === "office" && (
        <g {...common}>
          <path d="M4 20V5.5L12 3v17M12 8.5l8 2.5V20M2.5 20h19" />
          <path d="M7 8h2M7 11.5h2M7 15h2M15 13h2M15 16.5h2" />
        </g>
      )}
    </svg>
  );
}

export function ServerGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <g {...common}>
        <rect x="4" y="4" width="16" height="6.5" rx="1.5" />
        <rect x="4" y="13.5" width="16" height="6.5" rx="1.5" />
        <path d="M7.5 7.25h.01M7.5 16.75h.01" strokeWidth={2.4} />
      </g>
    </svg>
  );
}

export function ShieldGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <path {...common} d="M12 3l7.5 3v5.5c0 4.4-3.1 8-7.5 9.5-4.4-1.5-7.5-5.1-7.5-9.5V6z" />
    </svg>
  );
}

export function KeyGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <g {...common}>
        <circle cx="8" cy="15" r="4" />
        <path d="M11 12l8-8M16 7l2.5 2.5M14 9l2 2" />
      </g>
    </svg>
  );
}

export function PlayGlyph({ playing }: { playing: boolean }) {
  return playing ? (
    <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4 fill-current">
      <rect x="3" y="2" width="3.5" height="12" rx="0.5" />
      <rect x="9.5" y="2" width="3.5" height="12" rx="0.5" />
    </svg>
  ) : (
    <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4 fill-current">
      <path d="M4 2.5v11l9-5.5z" />
    </svg>
  );
}

export function RestartGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4">
      <path d="M3 8a5 5 0 1 0 1.5-3.6M3 2.5v2.5h2.5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
