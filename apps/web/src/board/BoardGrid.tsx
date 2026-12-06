// The week grid: tickets (drop targets) holding name chips (draggable), the fill-a-slot sheet and the "move to..." sheet.
// Pointer and touch drag, and keyboard drag (Space lifts, arrows pick a ticket, Space drops, Esc cancels). Every drag has
// the menu alternative (WCAG 2.5.7).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent, type KeyboardCoordinateGetter } from '@dnd-kit/core';
import type { Explanations } from '@shift-scheduler/engine';
import type { Business, RuleSet } from '@shift-scheduler/shared';
import { dayName, toHHMM } from '../setup/ui';
import { Alert, CircleAlert, Dots, Info, KindIcon, Lock } from './icons';
import { WhyNote } from './Notes';
import { CodeLine, type Names } from './texts';
import { assignKey, tryFill, tryMove, type BoardView, type DropResult, type Placed, type Ticket } from './view';

const coordinateGetter: KeyboardCoordinateGetter = (event, { context: { droppableRects, droppableContainers, collisionRect } }) => {
  const dir = ({ ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] } as Record<string, [number, number]>)[event.code];
  if (!dir || !collisionRect) return undefined;
  event.preventDefault();
  const cx = collisionRect.left + collisionRect.width / 2, cy = collisionRect.top + collisionRect.height / 2;
  let best: { x: number; y: number } | undefined; let bestScore = Infinity;
  for (const c of droppableContainers.getEnabled()) {
    const r = droppableRects.get(c.id);
    if (!r) continue;
    const dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
    const along = dx * dir[0] + dy * dir[1];
    if (along < 8) continue;
    const score = along + (Math.abs(dx * dir[1]) + Math.abs(dy * dir[0])) * 2;
    if (score < bestScore) { bestScore = score; best = { x: r.left + (r.width - collisionRect.width) / 2, y: r.top + (r.height - collisionRect.height) / 2 }; }
  }
  return best;
};
const collision: CollisionDetection = (args) => { const p = pointerWithin(args); return p.length ? p : rectIntersection(args); };

export interface GridProps {
  view: BoardView; business: Business; ruleSet: RuleSet; names: Names; placed: Placed[]; overrideKeys: Set<string>; ex: Explanations | null; weekStart: string;
  disabled: boolean; onAttempt: (res: DropResult, what: { name: string; shift: string }) => void; onRemove: (p: Placed) => void; onLock: (p: Placed) => void;
  jumpTo: string | null; today: string;
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => { if (d?.open) d.close(); }; }, []);
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="flex max-h-[86vh] flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-line p-4"><h2 className="font-display text-lg font-semibold">{title}</h2>
          <button type="button" className="min-h-11 min-w-11 rounded-md border-2 border-line-strong px-3 font-semibold" onClick={onClose}>{t('board.close')}</button></div>
        <div className="overflow-y-auto p-2">{children}</div>
      </div>
    </dialog>
  );
}

export function BoardGrid(p: GridProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const [why, setWhy] = useState<string | null>(null);
  const [menu, setMenu] = useState<Placed | null>(null);
  const [fill, setFill] = useState<{ shift: string; role: string } | null>(null);
  const [drag, setDrag] = useState<Placed | null>(null);
  const [hover, setHover] = useState<{ shift: string; res: DropResult } | null>(null);
  const [live, setLive] = useState('');
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter }),
  );
  const nameOf = (a: Placed) => p.names.name(a.employeeId);
  const verdict = (r: DropResult) => (r.kind === 'ok' ? t('board.drop.ok') : r.kind === 'warn' ? t('board.drop.warn') : r.reason === 'NO_SLOT' ? t('board.drop.noSlot') : r.reason === 'SAME' ? t('board.drop.same') : t('board.drop.blocked'));

  const placedOf = (id: unknown) => p.placed.find((a) => assignKey(a) === String(id));
  const onStart = (e: DragStartEvent) => { const a = placedOf(e.active.id); if (a) { setDrag(a); setWhy(null); setLive(t('board.drag.start', { name: nameOf(a) })); } };
  const onOver = (e: DragOverEvent) => {
    const a = placedOf(e.active.id);
    if (!a || !e.over) { setHover(null); return; }
    const shift = String(e.over.id);
    const res = tryMove(p.view, p.placed, a, shift);
    setHover({ shift, res });
    setLive(t('board.drag.over', { target: p.names.shift(shift), verdict: verdict(res) }));
  };
  const onEnd = (e: DragEndEvent) => {
    const a = placedOf(e.active.id);
    setDrag(null); setHover(null);
    if (!a || !e.over) { setLive(t('board.drag.cancel')); return; }
    const shift = String(e.over.id);
    setLive(t('board.drag.drop', { name: nameOf(a), target: p.names.shift(shift) }));
    p.onAttempt(tryMove(p.view, p.placed, a, shift), { name: nameOf(a), shift });
  };

  useEffect(() => { if (p.jumpTo) document.getElementById(`ticket-${p.jumpTo.replace(':', '-')}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [p.jumpTo]);

  const days = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ d, tickets: p.view.tickets.filter((x) => x.day === d).sort((a, b) => a.start - b.start) }));
  const date = (d: number) => new Intl.DateTimeFormat(lang === 'en' ? 'en' : 'he-IL', { day: 'numeric', month: 'numeric', timeZone: 'UTC' }).format(new Date(Date.parse(`${p.weekStart}T00:00:00Z`) + d * 86400000));
  const isToday = (d: number) => new Date(Date.parse(`${p.weekStart}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10) === p.today;

  return (
    <>
      <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onStart} onDragOver={onOver} onDragEnd={onEnd} onDragCancel={() => { setDrag(null); setHover(null); setLive(t('board.drag.cancel')); }}
        accessibility={{ screenReaderInstructions: { draggable: t('board.drag.instructions') }, announcements: { onDragStart: () => '', onDragOver: () => '', onDragEnd: () => '', onDragCancel: () => '' } }}>
        <div className="board-grid" data-testid="board">
          {days.map(({ d, tickets }) => (
            <section key={d} className="day-col" aria-labelledby={`day-${d}`}>
              <h2 id={`day-${d}`} className={`flex items-baseline justify-between font-display text-base font-semibold ${isToday(d) ? 'text-primary' : ''}`}>{dayName(d, lang)}<small className="font-body text-sm font-normal text-muted">{date(d)}</small></h2>
              {tickets.length === 0 && <p className="text-sm text-muted">{t('board.noShifts')}</p>}
              {tickets.map((tk) => (
                <TicketCard key={tk.key} {...{ ...p, tk, lang, why, setWhy, setMenu, setFill, hover: hover?.shift === tk.key ? hover.res : null, dragging: drag }} />
              ))}
            </section>
          ))}
        </div>
        <DragOverlay>{drag && <div className="chip lifted" role="presentation"><span className="grip"><span className="av" aria-hidden="true">{[...nameOf(drag)][0]}</span><span className="nm">{nameOf(drag)}</span></span></div>}</DragOverlay>
      </DndContext>
      <p className="sr-only" role="status" aria-live="assertive" data-testid="drag-live">{live}</p>
      {drag && hover && <p className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-line-strong bg-surface px-4 py-3 text-sm" role="presentation" data-testid="drag-hint"><DropLine {...{ res: hover.res, ruleSet: p.ruleSet, names: p.names, verdict: verdict(hover.res), shift: hover.shift }} /></p>}

      {menu && <MoveSheet {...p} chip={menu} onClose={() => setMenu(null)} />}
      {fill && <FillSheet {...p} slot={fill} onClose={() => setFill(null)} />}
    </>
  );
}

function DropLine({ res, ruleSet, names, verdict, shift }: { res: DropResult; ruleSet: RuleSet; names: Names; verdict: string; shift: string }) {
  const { t } = useTranslation();
  const f = res.added[0];
  return (
    <span className={`flex flex-wrap items-center gap-2 ${res.kind === 'ok' ? 'text-success' : res.kind === 'warn' ? 'text-warning' : 'text-danger'}`}>
      {res.kind === 'ok' ? <Info size={18} /> : res.kind === 'warn' ? <Alert size={18} /> : <CircleAlert size={18} />}
      <strong>{names.shift(shift)}: {verdict}</strong>
      {f && <span className="text-ink"><CodeLine t={t} ruleSet={ruleSet} kind="violation" code={f.code} rule={f.rule} /></span>}
    </span>
  );
}

type CardProps = GridProps & { tk: Ticket; lang: 'he' | 'en'; why: string | null; setWhy: (k: string | null) => void; setMenu: (p: Placed) => void; setFill: (s: { shift: string; role: string }) => void; hover: DropResult | null; dragging: Placed | null };

function TicketCard(p: CardProps) {
  const { t } = useTranslation();
  const { tk, lang } = p;
  const { setNodeRef, isOver } = useDroppable({ id: tk.key });
  const label = p.names.label(tk.key);
  const problems = p.view.found.filter((f) => f.shifts.includes(tk.key));
  const names = tk.slots.flatMap((s) => s.chips.map((c) => p.names.name(c.employeeId)));
  const data = p.hover && p.dragging ? (p.hover.kind) : undefined;
  const aria = t('board.ticket.aria', { label, day: dayName(tk.day, lang), from: toHHMM(tk.start), to: toHHMM(tk.end), names: names.length ? names.join(', ') : t('board.ticket.nobody'), missing: tk.missing });
  return (
    <article ref={setNodeRef} id={`ticket-${tk.key.replace(':', '-')}`} className={`ticket t-${tk.kind}`} aria-label={aria} data-problem={problems.length > 0} data-drop={isOver ? data : undefined} data-testid="ticket" data-key={tk.key}>
      <div className="t-head"><KindIcon kind={tk.kind} />{label}<time>{toHHMM(tk.start)}–{toHHMM(tk.end)}</time></div>
      {problems.length > 0 && <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-danger px-2 text-xs font-semibold text-danger"><CircleAlert size={14} />{t('board.badge.hard')}</p>}
      <div className="chips">
        {tk.slots.map((s) => (
          <div key={s.role} className="contents">
            {s.chips.map((c, i) => <Chip key={assignKey(c)} {...p} chip={c} lead={s.lead && i === 0} />)}
            {Array.from({ length: Math.max(0, s.need - s.chips.length) }, (_, i) => (
              <button key={`m${i}`} type="button" className="slot-empty" disabled={p.disabled} onClick={() => p.setFill({ shift: tk.key, role: s.role })} data-testid="empty-slot">
                <CircleAlert size={16} /><span>{t('board.slot.missing', { role: p.names.role(s.role) })}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </article>
  );
}

function Chip(p: CardProps & { chip: Placed; lead: boolean }) {
  const { t } = useTranslation();
  const { chip } = p;
  const id = assignKey(chip);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id });
  const name = p.names.name(chip.employeeId);
  const problem = p.view.found.some((f) => f.employeeId === chip.employeeId && f.shifts.includes(chip.shift));
  const override = p.overrideKeys.has(id);
  const open = p.why === id;
  return (
    <div className={`chip${p.lead ? ' lead' : ''}`} data-problem={problem && !override} data-override={override} data-dragging={isDragging} data-testid="chip">
      <span ref={setNodeRef} {...attributes} {...listeners} className="grip" aria-label={t('board.chip.aria', { name, role: p.names.role(chip.role) })} aria-disabled={p.disabled}>
        <span className="av" aria-hidden="true">{[...name][0]}</span>
        <span className="nm">{name}</span>
        {p.lead && <span className="tag">{t('board.chip.lead')}</span>}
        {chip.locked && <Lock size={14} className="text-muted" />}
        {override && <span className="sr-only">{t('board.badge.override')}</span>}
        {override && <Alert size={14} className="text-warning" />}
      </span>
      <button type="button" className="chip-btn" aria-label={t('board.why.open', { name })} aria-expanded={open} onClick={() => p.setWhy(open ? null : id)} data-testid="why-btn"><Info size={18} /></button>
      <button type="button" className="chip-btn" aria-label={t('board.chip.menu', { name })} disabled={p.disabled} onClick={() => p.setMenu(chip)} data-testid="menu-btn"><Dots size={18} /></button>
      {open && <WhyNote view={p.view} ruleSet={p.ruleSet} names={p.names} ex={p.ex} chip={chip} onClose={() => p.setWhy(null)} />}
    </div>
  );
}

function Status({ res, p }: { res: DropResult; p: GridProps }) {
  const { t } = useTranslation();
  const f = res.added[0];
  if (res.kind === 'ok') return <span className="inline-flex items-center gap-1 text-success"><Info size={16} />{t('board.drop.ok')}</span>;
  if (res.kind === 'warn') return <span className="text-warning"><span className="inline-flex items-center gap-1 font-semibold"><Alert size={16} />{t('board.drop.warn')}</span>{f && <span className="block text-ink"><CodeLine t={t} ruleSet={p.ruleSet} kind="violation" code={f.code} rule={f.rule} /></span>}</span>;
  return <span className="text-danger"><span className="inline-flex items-center gap-1 font-semibold"><CircleAlert size={16} />{t(res.reason === 'NO_SLOT' ? 'board.drop.noSlot' : res.reason === 'SAME' ? 'board.drop.same' : 'board.drop.blocked')}</span>{f && <span className="block text-ink"><CodeLine t={t} ruleSet={p.ruleSet} kind="violation" code={f.code} rule={f.rule} /></span>}</span>;
}

function MoveSheet(p: GridProps & { chip: Placed; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const name = p.names.name(p.chip.employeeId);
  const pick = (shift: string, res: DropResult) => { p.onClose(); p.onAttempt(res, { name, shift }); };
  return (
    <Sheet title={t('board.menu.title', { name })} onClose={p.onClose}>
      <div className="flex flex-wrap gap-2 p-2">
        <button type="button" className="min-h-11 rounded-md border-2 border-line-strong px-4 font-semibold" onClick={() => { p.onClose(); p.onLock(p.chip); }}>{t(p.chip.locked ? 'board.menu.unlock' : 'board.menu.lock')}</button>
        <button type="button" className="min-h-11 rounded-md border-2 border-line-strong px-4 font-semibold" onClick={() => { p.onClose(); p.onRemove(p.chip); }}>{t('board.menu.remove')}</button>
      </div>
      {[0, 1, 2, 3, 4, 5, 6].map((d) => {
        const list = p.view.tickets.filter((x) => x.day === d && x.slots.some((s) => s.role === p.chip.role)).sort((a, b) => a.start - b.start);
        if (!list.length) return null;
        return (
          <section key={d} aria-label={dayName(d, lang)} className="p-2">
            <h3 className="font-display font-semibold">{dayName(d, lang)}</h3>
            <ul className="space-y-1">
              {list.map((tk) => {
                const res = tryMove(p.view, p.placed, p.chip, tk.key);
                const here = tk.key === p.chip.shift;
                return (
                  <li key={tk.key}>
                    <button type="button" disabled={res.kind === 'blocked'} onClick={() => pick(tk.key, res)} className="flex min-h-11 w-full items-start justify-between gap-3 rounded-md border border-line px-3 py-2 text-start disabled:opacity-60" data-testid="move-target" data-status={here ? 'here' : res.kind}>
                      <span className="font-semibold"><KindIcon kind={tk.kind} className="inline me-1" />{p.names.label(tk.key)} <bdi dir="ltr" className="font-normal text-muted">{toHHMM(tk.start)}–{toHHMM(tk.end)}</bdi></span>
                      <span className="text-sm">{here ? t('board.menu.here') : <Status res={res} p={p} />}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </Sheet>
  );
}

function FillSheet(p: GridProps & { slot: { shift: string; role: string }; onClose: () => void }) {
  const { t } = useTranslation();
  const people = p.view.inst.employees.filter((e) => e.roles.includes(p.slot.role) && !p.placed.some((a) => a.shift === p.slot.shift && a.employeeId === e.key));
  const rows = people.map((e) => ({ e, res: tryFill(p.view, p.placed, e.key, p.slot.role, p.slot.shift) }));
  const rank = { ok: 0, warn: 1, blocked: 2 } as const;
  rows.sort((a, b) => rank[a.res.kind] - rank[b.res.kind]);
  return (
    <Sheet title={t('board.fill.title', { shift: p.names.shift(p.slot.shift), role: p.names.role(p.slot.role) })} onClose={p.onClose}>
      {rows.length === 0 && <p className="p-3 text-muted">{t('board.fill.nobody')}</p>}
      <ul className="space-y-1 p-2">
        {rows.map(({ e, res }) => (
          <li key={e.key}>
            <button type="button" disabled={res.kind === 'blocked'} onClick={() => { p.onClose(); p.onAttempt(res, { name: e.name, shift: p.slot.shift }); }} className="flex min-h-11 w-full items-start justify-between gap-3 rounded-md border border-line px-3 py-2 text-start disabled:opacity-60" data-testid="fill-option" data-status={res.kind}>
              <span className="font-semibold">{e.name}</span><span className="text-sm"><Status res={res} p={p} /></span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
