// Inline lucide-style icons (stroke 1.75, 20 px), so no icon package is needed. Directional ones use `dir-icon`.
import type { ReactNode } from 'react';

function Svg({ children, size = 20, className = '', sw = 1.75 }: { children: ReactNode; size?: number; className?: string; sw?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>{children}</svg>;
}
type P = { size?: number; className?: string };
export const Sunrise = (p: P) => <Svg {...p}><path d="M12 2v2M4.9 4.9l1.4 1.4M2 12h2M20 12h2M17.7 6.3l1.4-1.4M8 12a4 4 0 0 1 8 0M2 18h20" /></Svg>;
export const Sun = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></Svg>;
export const Moon = (p: P) => <Svg {...p}><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /></Svg>;
export const Info = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></Svg>;
export const Dots = (p: P) => <Svg {...p}><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></Svg>;
export const Alert = (p: P) => <Svg {...p}><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></Svg>;
export const CircleAlert = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></Svg>;
export const Lock = (p: P) => <Svg {...p}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Svg>;
export const Check = (p: P) => <Svg {...p} sw={2}><path d="M20 6 9 17l-5-5" /></Svg>;
export const Sparkles = (p: P) => <Svg {...p}><path d="m12 3-1.9 5.8L4 10l4.9 3.6L7.1 20 12 16.4 16.9 20l-1.8-6.4L20 10l-6.1-1.2Z" /></Svg>;
export const ChevronStart = (p: P) => <Svg {...p} className={`dir-icon ${p.className ?? ''}`}><path d="m15 18-6-6 6-6" /></Svg>;
export const ChevronEnd = (p: P) => <Svg {...p} className={`dir-icon ${p.className ?? ''}`}><path d="m9 18 6-6-6-6" /></Svg>;
export const Cup = (p: P) => <Svg {...p}><path d="M17 8h1a4 4 0 1 1 0 8h-1" /><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" /><path d="M6 2v2M10 2v2M14 2v2" /></Svg>;
export const MoonSun = (p: P) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 3v18" /></Svg>;
export const Clipboard = ({ size = 96 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 96 96" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="22" y="14" width="52" height="68" rx="6" /><rect x="36" y="8" width="24" height="12" rx="4" /><path d="M34 40h28M34 52h28M34 64h16" strokeDasharray="1 7" />
  </svg>
);
export const KindIcon = ({ kind, ...p }: P & { kind: 'morning' | 'afternoon' | 'closing' }) => (kind === 'morning' ? <Sunrise {...p} size={p.size ?? 18} /> : kind === 'afternoon' ? <Sun {...p} size={p.size ?? 18} /> : <Moon {...p} size={p.size ?? 18} />);
