// Inline icons (stroke 1.75, 20 px), so no icon package is needed. Directional ones use `dir-icon`.
import type { ReactNode } from 'react';

function Svg({ children, size = 20, className = '', sw = 1.75 }: { children: ReactNode; size?: number; className?: string; sw?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>{children}</svg>;
}
type P = { size?: number; className?: string };
export const Sunrise = (p: P) => <Svg {...p}><path d="M12 2v2M4.9 4.9l1.4 1.4M2 12h2M20 12h2M17.7 6.3l1.4-1.4M8 12a4 4 0 0 1 8 0M2 18h20" /></Svg>;
export const Sun = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></Svg>;
export const Moon = (p: P) => <Svg {...p}><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /></Svg>;
export const Info = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></Svg>;
export const Dots = (p: P) => <Svg {...p} sw={2.8}><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></Svg>;
export const Alert = (p: P) => <Svg {...p}><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></Svg>;
export const CircleAlert = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></Svg>;
export const Lock = (p: P) => <Svg {...p}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Svg>;
export const Check = (p: P) => <Svg {...p} sw={2.6}><path d="M20 6 9 17l-5-5" /></Svg>;
export const ChevronStart = (p: P) => <Svg {...p} className={`dir-icon ${p.className ?? ''}`}><path d="m15 18-6-6 6-6" /></Svg>;
export const ChevronEnd = (p: P) => <Svg {...p} className={`dir-icon ${p.className ?? ''}`}><path d="m9 18 6-6-6-6" /></Svg>;
export const Cup = (p: P) => <Svg {...p}><path d="M17 8h1a4 4 0 1 1 0 8h-1" /><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" /><path d="M6 2v2M10 2v2M14 2v2" /></Svg>;
export const ChevronDown = (p: P) => <Svg {...p} sw={2.2}><path d="m6 9 6 6 6-6" /></Svg>;
export const Plus = (p: P) => <Svg {...p} sw={2.4}><path d="M12 5v14M5 12h14" /></Svg>;
export const Swap = (p: P) => <Svg {...p} sw={2.2}><path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7" /></Svg>;
/** Six dots: "this can be picked up". */
export const Grip = ({ className = '' }: { className?: string }) => <svg width="8" height="14" viewBox="0 0 8 14" fill="currentColor" aria-hidden="true" className={className}>{[2, 7, 12].flatMap((y) => [1.8, 6.2].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.4" />))}</svg>;

// One solid sign per role, so a role reads without its colour. A role the manager added gets a plain tag, and its name in text.
const ROLE_SIGNS: Record<string, ReactNode> = {
  lead: (<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8Z" fill="currentColor" />),
  barista: (<><path d="M4 8h13v7a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Z" fill="currentColor" /><path d="M17 9h1.5a3 3 0 0 1 0 6H17M8 2v2.5M13 2v2.5" /></>),
  waiter: (<><path d="M3 17a9 9 0 0 1 18 0Z" fill="currentColor" /><path d="M12 8V5M2 20.5h20" /></>),
  cook: (<><path d="M7 13.5A4.3 4.3 0 0 1 7.3 5a5 5 0 0 1 9.4 0 4.3 4.3 0 0 1 .3 8.5V17H7Z" fill="currentColor" /><path d="M7 21h10" /></>),
  dish: (<path d="M12 2.500s7 7.200 7 12a7 7 0 0 1-14 0c0-4.800 7-12 7-12Z" fill="currentColor" />),
  other: (<path d="M4 4h8l8 8-8 8-8-8Z" />),
};
/** The sign family of a role id: `lead` is whichever role the café uses as its shift lead. */
export const roleSign = (role: string, leadRole: string) => (role === leadRole ? 'lead' : role !== 'lead' && role in ROLE_SIGNS ? role : 'other');
export const RoleIcon = ({ sign, ...p }: P & { sign: string }) => <Svg {...p} size={p.size ?? 14}>{ROLE_SIGNS[sign]}</Svg>;
export const KindIcon = ({ kind, ...p }: P & { kind: 'morning' | 'afternoon' | 'closing' }) => (kind === 'morning' ? <Sunrise {...p} size={p.size ?? 18} /> : kind === 'afternoon' ? <Sun {...p} size={p.size ?? 18} /> : <Moon {...p} size={p.size ?? 18} />);
