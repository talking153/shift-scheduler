import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * One floating note or menu, outside the torn tickets (their mask would clip it). Beside its opener on a wide screen, a
 * bottom sheet on a narrow one. Esc closes it and returns focus to the opener; a press or focus elsewhere closes it too.
 */
export function Pop({ anchor, label, menu = false, testId, onClose, children }: { anchor: HTMLElement; label: string; menu?: boolean; testId?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [sheet] = useState(() => innerWidth <= 700);
  const close = useRef(onClose); close.current = onClose;
  useLayoutEffect(() => {
    const el = ref.current!;
    const place = () => {
      const b = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, rtl = document.documentElement.dir === 'rtl';
      const above = b.bottom + h + 12 > innerHeight && b.top - h - 8 > 0;
      setAt({ x: Math.max(12, Math.min(document.documentElement.clientWidth - w - 12, rtl ? b.left - 8 : b.right - w + 8)) + scrollX, y: (above ? b.top - h - 8 : b.bottom + 8) + scrollY });
    };
    if (!sheet) place();
    el.focus({ preventScroll: true });
    const size = new ResizeObserver(() => { if (!sheet) place(); }); // the note grows when its reasons arrive
    size.observe(el);
    return () => size.disconnect();
  }, [anchor, sheet]);
  useEffect(() => {
    const out = (e: Event) => { const t = e.target as Node; if (!ref.current?.contains(t) && !anchor.contains(t)) close.current(); };
    document.addEventListener('pointerdown', out); document.addEventListener('focusin', out);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('focusin', out); };
  }, [anchor]);
  return createPortal(
    <div ref={ref} role="dialog" aria-label={label} tabIndex={-1} className={`pop${menu ? ' menu' : ''}`} data-sheet={sheet} data-testid={testId}
      style={sheet || !at ? undefined : { insetBlockStart: at.y, insetInline: 'auto', ...({ [physicalStart]: at.x } as object) }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); anchor.focus(); } }}>
      {children}
    </div>,
    document.body,
  );
}
/** The pane is placed from a measured x, which is always counted from the same physical side. */
const physicalStart = 'left';
