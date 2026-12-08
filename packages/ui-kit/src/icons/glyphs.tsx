/**
 * Custom domain glyphs (prompt 03 §2.2) in Lucide's grid (24×24, 2px round strokes), so they sit
 * next to Lucide icons without looking foreign. Each one is a second cue besides colour (§2.7).
 */
import type { ReactNode, SVGProps } from 'react';

export type GlyphProps = Omit<SVGProps<SVGSVGElement>, 'children'>;

function Svg({ children, ...props }: GlyphProps & { readonly children: ReactNode }): ReactNode {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  );
}

/** Temporal shape "moment": a single point on a line. */
export const ShapeMoment = (p: GlyphProps): ReactNode => (
  <Svg {...p}>
    <path d="M3 12h18" />
    <circle cx="12" cy="12" r="3.5" fill="currentColor" />
  </Svg>
);

/** Temporal shape "interval": a bracketed span. */
export const ShapeInterval = (p: GlyphProps): ReactNode => (
  <Svg {...p}>
    <path d="M5 7v10M19 7v10M5 12h14" />
  </Svg>
);

/** Temporal shape "calendar period": whole days. */
export const ShapePeriod = (p: GlyphProps): ReactNode => (
  <Svg {...p}>
    <rect x="3" y="5" width="18" height="15" rx="2" />
    <path d="M3 10h18M8 3v4M16 3v4" />
    <path d="M7 14h10" strokeWidth={3} />
  </Svg>
);

/** Availability "busy": a filled block. */
export const AvailabilityBusy = (p: GlyphProps): ReactNode => (
  <Svg {...p}>
    <rect x="4" y="4" width="16" height="16" rx="2" fill="currentColor" />
  </Svg>
);

/** Availability "free": an outlined block (matches the outlined event block). */
export const AvailabilityFree = (p: GlyphProps): ReactNode => (
  <Svg {...p}>
    <rect x="4" y="4" width="16" height="16" rx="2" />
  </Svg>
);

/** Availability "tentative": a hatched block (matches the hatch pattern). */
export const AvailabilityTentative = (p: GlyphProps): ReactNode => (
  <Svg {...p}>
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d="M4 12l8-8M4 20L20 4M12 20l8-8" strokeWidth={1.5} />
  </Svg>
);

/** Availability "unavailable": a block with a bar through it. */
export const AvailabilityUnavailable = (p: GlyphProps): ReactNode => (
  <Svg {...p}>
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d="M8 12h8" strokeWidth={3} />
  </Svg>
);

/** Priority 1 "low": a down chevron. */
export const PriorityLow = (p: GlyphProps): ReactNode => (
  <Svg {...p}>
    <path d="M7 10l5 5 5-5" />
  </Svg>
);

/** Priority 2 "normal": a level bar. */
export const PriorityNormal = (p: GlyphProps): ReactNode => (
  <Svg {...p}>
    <path d="M7 12h10" />
  </Svg>
);

/** Priority 3 "high": one exclamation mark. */
export const PriorityHigh = (p: GlyphProps): ReactNode => (
  <Svg {...p}>
    <path d="M12 4v11" strokeWidth={3} />
    <circle cx="12" cy="20" r="1.5" fill="currentColor" stroke="none" />
  </Svg>
);

/** Priority 4 "critical": two exclamation marks. */
export const PriorityCritical = (p: GlyphProps): ReactNode => (
  <Svg {...p}>
    <path d="M8 4v11M16 4v11" strokeWidth={3} />
    <circle cx="8" cy="20" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="16" cy="20" r="1.5" fill="currentColor" stroke="none" />
  </Svg>
);
