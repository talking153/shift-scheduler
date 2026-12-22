// The week grid: tickets (drop targets) holding name chips (draggable), the fill-a-slot sheet and the "move to..." sheet.
// Pointer and touch drag, and keyboard drag (Space lifts, arrows pick a ticket, Space drops, Esc cancels). Every drag has
// the menu alternative (WCAG 2.5.7).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent, type KeyboardCoordinateGetter } from '@dnd-kit/core';
import type { Explanations } from '@shift-scheduler/engine';
import type { Business, RuleSet } from '@shift-scheduler/shared';
import { dayName, toHHMM } from '../setup/ui';
import { Pop } from '../ui/Pop';
import { Alert, Check, CircleAlert, Dots, Grip, Info, KindIcon, Lock, Plus, RoleIcon, roleSign, Swap } from './icons';
import { WhyNote } from './Notes';
import { CodeLine, type Names } from './texts';
import { assignKey, isFlagged, tryFill, tryMove, mostlyFilled, trySwap, type BoardView, type DropResult, type Placed, type Ticket } from './view';

const coordinateGetter: KeyboardCoordinateGetter = (event, { context: { droppableRects, droppableContainers, collisionRect } }) => {
  const dir = ({ ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] } as Record<string, [number, number]>)[event.code || event.key];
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
const collision: CollisionDetection = (args) => {
  const p = pointerWithin(args);
  const hits = p.length ? p : rectIntersection(args);
  const chip = hits.find((h) => String(h.id).startsWith('chip:'));
  return chip ? [chip, ...hits.filter((h) => h !== chip)] : hits; // a chip under the pointer means "swap with this person"
};

export interface GridProps {
  view: BoardView; business: Business; ruleSet: RuleSet; names: Names; placed: Placed[]; overrideKeys: Set<string>; ex: Explanations | null; weekStart: string;
  disabled: boolean; onAttempt: (res: DropResult, what: { name: string; shift: string }) => void; onRemove: (p: Placed) => void; onLock: (p: Placed) => void;
  /** A new object per request, so asking for the same shift twice scrolls and focuses again. */
  jumpTo: { shift: string } | null; today: string;
  /** What the last solve changed (placement key -> who was there, null: nobody), until the manager clears the marks. */
  changed: Map<string, string | null> | null; /** null: never used, so the strokes may play. */ onlyChanged: boolean | null;
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => { if (d?.open) d.close(); }; }, []);
  // `close` fires asynchronously: under StrictMode the remount's cleanup closes the dialog, it opens again, and only then
  // does the event arrive. A dialog that is open now was not closed by the user.
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onClose={() => { if (!ref.current?.open) onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="flex max-h-[86vh] flex-col">
        <div className="flex items-center justify-between gap-3 border-b-2 border-dashed border-line p-4"><h2 className="text-xl leading-tight font-extrabold">{title}</h2>
          <button type="button" className="btn" onClick={onClose}>{t('board.close')}</button></div>
        <div className="overflow-y-auto p-2">{children}</div>
      </div>
    </dialog>
  );
}

export function BoardGrid(p: GridProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const [why, setWhy] = useState<{ chip: Placed; anchor: HTMLElement } | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<Placed | null>(null);
  const [fill, setFill] = useState<{ shift: string; role: string } | null>(null);
  const [drag, setDrag] = useState<Placed | null>(null);
  const [hover, setHover] = useState<{ id: string; shift: string; res: DropResult } | null>(null);
  const [live, setLive] = useState('');
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter, keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } }), // Enter opens "why"; only Space lifts
  );
  const nameOf = (a: Placed) => p.names.name(a.employeeId);
  const verdict = (r: DropResult) => (r.kind === 'ok' ? t('board.drop.ok') : r.kind === 'warn' ? t('board.drop.warn') : t(reasonKey(r.reason)));

  /** Dropping on a ticket moves; dropping on a person swaps with them. */
  const outcome = (a: Placed, overId: string): { shift: string; res: DropResult } => {
    if (overId.startsWith('chip:')) { const b = placedOf(overId.slice(5)); if (b) return { shift: b.shift, res: trySwap(p.view, p.placed, a, b) }; }
    return { shift: overId, res: tryMove(p.view, p.placed, a, overId) };
  };
  const placedOf = (id: unknown) => p.placed.find((a) => assignKey(a) === String(id));
  const onStart = (e: DragStartEvent) => { const a = placedOf(e.active.id); if (a) { setDrag(a); setWhy(null); setLive(t('board.drag.start', { name: nameOf(a) })); } };
  const onOver = (e: DragOverEvent) => {
    const a = placedOf(e.active.id);
    if (!a || !e.over) { setHover(null); return; }
    const { shift, res } = outcome(a, String(e.over.id));
    setHover({ id: String(e.over.id), shift, res });
    setLive(t('board.drag.over', { target: p.names.shift(shift), verdict: verdict(res) }));
  };
  const onEnd = (e: DragEndEvent) => {
    const a = placedOf(e.active.id);
    setDrag(null); setHover(null);
    if (!a || !e.over) { setLive(t('board.drag.cancel')); return; }
    const { shift, res } = outcome(a, String(e.over.id));
    setLive(t('board.drag.drop', { name: nameOf(a), target: p.names.shift(shift) }));
    p.onAttempt(res, { name: nameOf(a), shift });
  };

  // While a name is in the air: which open shifts and which people (same role) it could go to, checked against the real rules.
  const targets = useMemo(() => {
    const out = new Map<string, DropResult['kind']>();
    if (!drag) return out;
    for (const tk of p.view.tickets) for (const s of tk.slots) {
      if (s.role !== drag.role || tk.key === drag.shift) continue;
      if (s.chips.length < s.need) out.set(tk.key, tryMove(p.view, p.placed, drag, tk.key).kind);
      for (const c of s.chips) out.set(`chip:${assignKey(c)}`, trySwap(p.view, p.placed, drag, c).kind);
    }
    return out;
  }, [drag, p.view, p.placed]);

  const isToday = (d: number) => new Date(Date.parse(`${p.weekStart}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10) === p.today;
  const today = [0, 1, 2, 3, 4, 5, 6].findIndex(isToday); // -1 in any other week
  const days = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ d, tickets: p.view.tickets.filter((x) => x.day === d).sort((a, b) => a.start - b.start) }));
  const date = (d: number, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric' }) => new Intl.DateTimeFormat(lang === 'en' ? 'en' : 'he-IL', { ...opts, timeZone: 'UTC' }).format(new Date(Date.parse(`${p.weekStart}T00:00:00Z`) + d * 86400000));
  const name = (d: number) => dayName(d, lang).replace(/^יום /, '');

  // On a phone the days are a sideways strip that opens on today; the day buttons above it follow and lead the scroll.
  const [shown, setShown] = useState(Math.max(0, today));
  const goTo = (d: number, behavior: ScrollBehavior = calm() ? 'instant' : 'smooth') => {
    const box = strip.current, el = box?.children[d] as HTMLElement | undefined;
    if (box && el && box.scrollWidth > box.clientWidth) box.scrollTo({ left: box.scrollLeft + el.getBoundingClientRect().left + el.offsetWidth / 2 - box.getBoundingClientRect().left - box.clientWidth / 2, behavior }); // not scrollBy: on a snapping strip even 0.1px of it goes on to the next day
  };
  useLayoutEffect(() => { goTo(Math.max(0, today), 'instant'); }, [p.weekStart]);
  // A window that becomes narrow turns the seven columns into the strip: put it on the marked day.
  const marked = useRef(shown);
  useEffect(() => { marked.current = shown; }, [shown]);
  useEffect(() => {
    const narrow = matchMedia('(max-width: 900px)');
    const onChange = () => { if (narrow.matches) goTo(marked.current, 'instant'); };
    narrow.addEventListener('change', onChange);
    return () => narrow.removeEventListener('change', onChange);
  }, []);
  const onScroll = () => {
    if (strip.current!.scrollWidth <= strip.current!.clientWidth) return; // seven columns: nothing to follow
    const box = strip.current!, mid = box.getBoundingClientRect().left + box.clientWidth / 2;
    const off = [...box.children].map((c) => { const r = c.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - mid); });
    setShown(off.indexOf(Math.min(...off)));
  };
  // Keyboard focus brings its day along: snapping would otherwise leave a focused name of another day off screen.
  const onFocus = (e: React.FocusEvent<HTMLElement>) => {
    const d = [...strip.current!.children].findIndex((c) => c.contains(e.target));
    if (d >= 0 && e.target.matches(':focus-visible')) goTo(d, 'instant');
  };
  useEffect(() => {
    if (!p.jumpTo) return;
    const el = document.getElementById(`ticket-${p.jumpTo.shift.replace(':', '-')}`);
    el?.scrollIntoView({ block: 'center', inline: 'center', behavior: calm() ? 'instant' : 'smooth' });
    el?.querySelector<HTMLElement>('.slot-empty')?.focus({ preventScroll: true });
  }, [p.jumpTo]);

  const changesOn = (d: number) => (p.changed ? p.placed.filter((a) => a.shift.startsWith(`${d}:`) && p.changed!.has(assignKey(a))).length : 0);
  let row = 0; // the marker strokes run down each day, one day after the other
  return (
    <>
      <nav className="days" aria-label={t('board.days')}>
        {days.map(({ d }) => <button key={d} type="button" data-today={isToday(d)} aria-current={shown === d} onClick={() => goTo(d)}>
          {new Intl.DateTimeFormat(lang === 'en' ? 'en' : 'he-IL', { weekday: lang === 'en' ? 'short' : 'narrow' }).format(new Date(2026, 11, 6 + d))}<b className="num">{date(d, { day: 'numeric' })}</b><span className="sr-only">{changesOn(d) ? t('board.dayChanges', { day: dayName(d, lang), count: changesOn(d) }) : dayName(d, lang)}</span>
          {p.onlyChanged && changesOn(d) > 0 && <i aria-hidden="true" />}
        </button>)}
      </nav>
      <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onStart} onDragOver={onOver} onDragEnd={onEnd} onDragCancel={() => { setDrag(null); setHover(null); setLive(t('board.drag.cancel')); }}
        accessibility={{ screenReaderInstructions: { draggable: t('board.drag.instructions') }, announcements: { onDragStart: () => '', onDragOver: () => '', onDragEnd: () => '', onDragCancel: () => '' } }}>
        <div ref={strip} onScroll={onScroll} onFocus={onFocus} className="board-grid" data-testid="board" data-lifting={!!drag} data-only={p.onlyChanged ?? undefined} style={today < 0 ? undefined : { ['--cols' as string]: days.map(({ d }) => (d === today ? 'var(--today)' : 'minmax(0, 1fr)')).join(' ') }}>
          {days.map(({ d, tickets }) => {
            row = 0;
            return (
              <section key={d} className="bon torn" data-day={d === today ? 'today' : d < today ? 'past' : undefined} aria-labelledby={`day-${d}`} style={{ ['--d' as string]: d }}>
                <header><h2 id={`day-${d}`}><span>{d === today ? t('board.today', { day: name(d) }) : name(d)}</span></h2><span className="num">{date(d)}</span></header>
                {tickets.length === 0 && <p className="px-3 text-sm text-muted">{t('board.noShifts')}</p>}
                {tickets.map((tk) => {
                  const first = row; row += tk.slots.reduce((n, s) => n + s.chips.length, 0);
                  return <TicketCard key={tk.key} {...{ ...p, tk, lang, first, why, setWhy, setMenu, setFill, hover: hover?.id === tk.key ? hover.res : null, hoverId: hover?.id ?? null, hoverKind: hover?.res.kind ?? null, dragging: drag, targets }} />;
                })}
              </section>
            );
          })}
        </div>
        <DragOverlay dropAnimation={calm() ? null : undefined}>{drag && <div className="lifted" role="presentation"><Grip /><RoleIcon sign={roleSign(drag.role, p.business.leadRole)} />{nameOf(drag)}</div>}</DragOverlay>
      </DndContext>
      <p className="sr-only" role="status" aria-live="assertive" data-testid="drag-live">{live}</p>
      {drag && hover && <p className="drag-hint" role="presentation" data-testid="drag-hint"><DropLine {...{ res: hover.res, ruleSet: p.ruleSet, names: p.names, verdict: verdict(hover.res), shift: hover.shift }} /></p>}

      {why && <Pop anchor={why.anchor} label={t('board.why.title', { name: nameOf(why.chip) })} testId="why-note" onClose={() => setWhy(null)}><WhyNote view={p.view} ruleSet={p.ruleSet} names={p.names} ex={p.ex} chip={why.chip} onClose={() => { const a = why.anchor; setWhy(null); a.focus(); }} /></Pop>}
      {menu && <MoveSheet {...p} chip={menu} onClose={() => setMenu(null)} />}
      {fill && <FillSheet {...p} slot={fill} onClose={() => setFill(null)} />}
    </>
  );
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function DropLine({ res, ruleSet, names, verdict, shift }: { res: DropResult; ruleSet: RuleSet; names: Names; verdict: string; shift: string }) {
  const { t } = useTranslation();
  const f = res.added[0];
  return (
    <span className={`flex flex-wrap items-center gap-2 ${res.kind === 'ok' ? 'text-success' : res.kind === 'warn' ? 'text-warning' : 'text-danger'}`}>
      {res.kind === 'ok' ? <Check size={18} /> : res.kind === 'warn' ? <Alert size={18} /> : <CircleAlert size={18} />}
      <strong>{names.shift(shift)}: {verdict}</strong>
      {f && <span className="text-ink"><CodeLine t={t} ruleSet={ruleSet} kind="violation" code={f.code} rule={f.rule} /></span>}
    </span>
  );
}

type Why = { chip: Placed; anchor: HTMLElement } | null;
type CardProps = GridProps & {
  tk: Ticket; lang: 'he' | 'en'; /** Rows above this shift in its day. */ first: number; why: Why; setWhy: (w: Why) => void; setMenu: (p: Placed) => void; setFill: (s: { shift: string; role: string }) => void;
  hover: DropResult | null; hoverId: string | null; hoverKind: DropResult['kind'] | null; dragging: Placed | null; targets: Map<string, DropResult['kind']>;
};

function TicketCard(p: CardProps) {
  const { t } = useTranslation();
  const { tk } = p;
  const { setNodeRef } = useDroppable({ id: tk.key });
  const found = p.view.found.filter((f) => f.shifts.includes(tk.key));
  const problems = found.filter((f) => !isFlagged(f, p.overrideKeys));
  const flagged = found.length > problems.length;
  const names = tk.slots.flatMap((s) => s.chips.map((c) => p.names.name(c.employeeId)));
  const aria = t('board.ticket.aria', { shift: p.names.shift(tk.key), from: toHHMM(tk.start), to: toHHMM(tk.end), names: names.length ? names.join(', ') : t('board.ticket.nobody'), missing: tk.missing });
  const planned = mostlyFilled(p.view); // an open slot is a problem only once the week has taken shape
  let row = p.first;
  return (
    <article ref={setNodeRef} id={`ticket-${tk.key.replace(':', '-')}`} className="shift" aria-label={aria} data-problem={problems.length > 0 ? 'true' : flagged ? 'override' : 'false'} data-can={p.targets.get(tk.key)} data-drop={p.hover && p.dragging ? p.hover.kind : undefined} data-testid="ticket" data-key={tk.key}>
      <h3><span><KindIcon kind={tk.kind} size={16} className="shrink-0" />{p.names.label(tk.key)}</span><time>{toHHMM(tk.start)}–{toHHMM(tk.end)}</time></h3>
      {problems.length > 0 && <p className="flag text-danger"><CircleAlert size={14} />{t('board.badge.hard')}</p>}
      {problems.length === 0 && flagged && <p className="flag text-warning"><Alert size={14} />{t('board.badge.override')}</p>}
      <ul>
        {tk.slots.flatMap((s) => [
          ...s.chips.map((c) => <Chip key={assignKey(c)} {...p} chip={c} row={row++} />),
          ...Array.from({ length: Math.max(0, s.need - s.chips.length) }, (_, i) => (
            <li key={`${s.role}${i}`} className="seat open">
              <button type="button" className="slot-empty" data-planned={planned} disabled={p.disabled} onClick={() => p.setFill({ shift: tk.key, role: s.role })} data-testid="empty-slot">
                {planned && <Plus size={14} />}<span>{t(planned ? 'board.slot.missing' : 'board.slot.add', { role: p.names.role(s.role) })}</span>
              </button>
            </li>
          )),
        ])}
      </ul>
    </article>
  );
}

function Chip(p: CardProps & { chip: Placed; row: number }) {
  const { t } = useTranslation();
  const { chip } = p;
  const id = assignKey(chip);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id });
  const { setNodeRef: dropRef } = useDroppable({ id: `chip:${id}`, disabled: isDragging });
  const over = p.hoverId === `chip:${id}` && p.dragging ? p.hoverKind : undefined;
  const can = p.targets.get(`chip:${id}`);
  const name = p.names.name(chip.employeeId), role = p.names.role(chip.role);
  const problem = p.view.found.some((f) => f.employeeId === chip.employeeId && f.shifts.includes(chip.shift) && !isFlagged(f, p.overrideKeys));
  const override = p.overrideKeys.has(id);
  const sign = roleSign(chip.role, p.business.leadRole);
  const open = !!p.why && assignKey(p.why.chip) === id;
  const moved = p.changed?.has(id) ?? false;
  const was = p.changed?.get(id);
  const wasText = was ? t('board.result.was', { name: p.names.name(was) }) : t('board.result.wasOpen');
  const toggleWhy = (anchor: HTMLElement) => p.setWhy(open ? null : { chip, anchor });
  return (
    <li ref={dropRef} className={`seat r-${sign}`} style={moved ? { ['--n' as string]: p.row } : undefined} data-changed={moved} data-problem={problem} data-override={override} data-dragging={isDragging} data-can={can} data-swap={over} data-testid="chip">
      <span ref={setNodeRef} {...attributes} {...listeners} className="grip" aria-disabled={p.disabled} aria-expanded={open}
        onClick={(e) => toggleWhy(e.currentTarget)} onKeyDown={(e) => { if (e.key === 'Enter' && !p.dragging) { e.preventDefault(); toggleWhy(e.currentTarget); return; } listeners?.onKeyDown?.(e); }}>
        <Grip className="dots" /><span className="mk" title={role}>{can === 'ok' || can === 'warn' ? <Swap size={14} /> : <RoleIcon sign={sign} />}</span>
        <span className="nm"><span className="mark">{name}</span></span>
        {moved && <span className="sr-only">, {t('board.result.changed', { what: wasText })}</span>}
        {override && <span className="sr-only">, {t('board.badge.override')}</span>}
        <span className="sr-only">, {t('board.chip.aria', { role })}</span>
      </span>
      {moved && <span className="was" aria-hidden="true">{was ? <s>{p.names.name(was)}</s> : wasText}</span>}
      <span className="rl" aria-hidden="true" data-testid="chip-role">{role}</span>
      {chip.locked && <Lock size={13} className="st text-muted" />}
      {problem && <CircleAlert size={15} className="st text-danger" />}
      {override && <Alert size={15} className="st text-warning" />}
      <span className="act">
        <button type="button" className="ib why-b" aria-label={t('board.why.open', { name })} aria-expanded={open} onClick={(e) => toggleWhy(e.currentTarget)} data-testid="why-btn"><Info size={17} /></button>
        <button type="button" className="ib" aria-label={t('board.chip.menu', { name })} disabled={p.disabled} onClick={() => p.setMenu(chip)} data-testid="menu-btn"><Dots size={17} /></button>
      </span>
    </li>
  );
}

const reasonKey = (r: 'NO_SLOT' | 'SAME' | 'RULES' | 'ROLE') => (r === 'NO_SLOT' ? 'board.drop.noSlot' : r === 'SAME' ? 'board.drop.same' : r === 'ROLE' ? 'board.drop.role' : 'board.drop.blocked');

function Status({ res, p }: { res: DropResult; p: GridProps }) {
  const { t } = useTranslation();
  const f = res.added[0];
  if (res.kind === 'ok') return <span className="inline-flex items-center gap-1 text-success"><Check size={16} />{t('board.drop.ok')}</span>;
  if (res.kind === 'warn') return <span className="text-warning"><span className="inline-flex items-center gap-1 font-semibold"><Alert size={16} />{t('board.drop.warn')}</span>{f && <span className="block text-ink"><CodeLine t={t} ruleSet={p.ruleSet} kind="violation" code={f.code} rule={f.rule} /></span>}</span>;
  if (res.reason !== 'RULES') return <span className="text-muted">{t(reasonKey(res.reason))}</span>; // not a problem to fix: just not possible here
  return <span className="text-danger"><span className="inline-flex items-center gap-1 font-semibold"><CircleAlert size={16} />{t('board.drop.blocked')}</span>{f && <span className="block text-ink"><CodeLine t={t} ruleSet={p.ruleSet} kind="violation" code={f.code} rule={f.rule} /></span>}</span>;
}

function MoveSheet(p: GridProps & { chip: Placed; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'he';
  const name = p.names.name(p.chip.employeeId);
  const pick = (shift: string, res: DropResult) => { p.onClose(); p.onAttempt(res, { name, shift }); };
  return (
    <Sheet title={t('board.menu.title', { name })} onClose={p.onClose}>
      <div className="flex flex-wrap gap-2 p-2">
        <button type="button" className="btn" onClick={() => { p.onClose(); p.onLock(p.chip); }}>{t(p.chip.locked ? 'board.menu.unlock' : 'board.menu.lock')}</button>
        <button type="button" className="btn" onClick={() => { p.onClose(); p.onRemove(p.chip); }} data-testid="remove-btn">{t('board.menu.remove')}</button>
      </div>
      {[0, 1, 2, 3, 4, 5, 6].map((d) => {
        const list = p.view.tickets.filter((x) => x.day === d && x.slots.some((s) => s.role === p.chip.role)).sort((a, b) => a.start - b.start);
        if (!list.length) return null;
        return (
          <section key={d} aria-label={dayName(d, lang)} className="p-2">
            <h3 className="font-extrabold">{dayName(d, lang)}</h3>
            <ul className="space-y-1">
              {list.map((tk) => {
                const here = tk.key === p.chip.shift;
                const slot = tk.slots.find((x) => x.role === p.chip.role)!;
                const free = slot.chips.length < slot.need;
                const head = <span className="font-semibold"><KindIcon kind={tk.kind} className="inline me-1" />{p.names.label(tk.key)} <bdi dir="ltr" className="font-normal text-muted">{toHHMM(tk.start)}–{toHHMM(tk.end)}</bdi></span>;
                if (here) return <li key={tk.key} className="flex min-h-11 items-center justify-between gap-3 rounded border border-line-strong px-3 py-2">{head}<span className="text-sm text-muted">{t('board.menu.here')}</span></li>;
                if (free) {
                  const res = tryMove(p.view, p.placed, p.chip, tk.key);
                  return (
                    <li key={tk.key}>
                      <button type="button" disabled={res.kind === 'blocked'} onClick={() => pick(tk.key, res)} className="flex min-h-11 w-full items-start justify-between gap-3 rounded border border-line-strong px-3 py-2 text-start enabled:hover:bg-(--hover) disabled:opacity-70" data-testid="move-target" data-status={res.kind}>
                        {head}<span className="text-sm"><Status res={res} p={p} /></span>
                      </button>
                    </li>
                  );
                }
                return (
                  <li key={tk.key} className="rounded border border-line-strong px-3 py-2">
                    {head}
                    <ul className="mt-1 space-y-1">
                      {slot.chips.map((other) => {
                        const res = trySwap(p.view, p.placed, p.chip, other);
                        return (
                          <li key={assignKey(other)}>
                            <button type="button" disabled={res.kind === 'blocked'} onClick={() => pick(tk.key, res)} className="flex min-h-11 w-full items-start justify-between gap-3 rounded border border-line-strong px-3 py-1 text-start enabled:hover:bg-(--hover) disabled:opacity-70" data-testid="move-target" data-status={res.kind} data-swap="true">
                              <span>{t('board.menu.swap', { name: p.names.name(other.employeeId) })}</span><span className="text-sm"><Status res={res} p={p} /></span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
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
            <button type="button" disabled={res.kind === 'blocked'} onClick={() => { p.onClose(); p.onAttempt(res, { name: e.name, shift: p.slot.shift }); }} className="flex min-h-11 w-full items-start justify-between gap-3 rounded border border-line-strong px-3 py-2 text-start enabled:hover:bg-(--hover) disabled:opacity-70" data-testid="fill-option" data-status={res.kind}>
              <span className="font-semibold">{e.name}</span><span className="text-sm"><Status res={res} p={p} /></span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
