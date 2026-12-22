import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Cup, Dots } from '../board/icons';
import { LangToggle, ResetDemo, useLangSwitch } from '../demo/DemoBar';
import { toggleTheme } from '../main-theme';
import { Pop } from './Pop';

export interface BarLink { to: string; label: string; testId: string }

/** The one toolbar of the manager screens: the café, what the page needs, the way to the other screens and a menu for the rest. */
export function TopBar({ brand, links, board = false, help, children, actions, onReset }: { brand: ReactNode; links: BarLink[]; board?: boolean; help?: ReactNode; children?: ReactNode; actions?: ReactNode; onReset?: () => Promise<unknown> }) {
  return (
    <header className={`bar${board ? ' board-bar' : ''}`}>
      <span className="brand"><Cup size={24} />{brand}</span>
      {children}
      <span className="links wide-only">{links.map((l) => <Link key={l.testId} className="txt" to={l.to} data-testid={l.testId}>{l.label}</Link>)}<LangToggle quiet /></span>
      {actions}
      <MoreMenu links={board ? links : []} help={help} onReset={onReset} />
    </header>
  );
}

function MoreMenu({ links, help, onReset }: { links: BarLink[]; help?: ReactNode; onReset?: () => Promise<unknown> }) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const lang = useLangSwitch();
  const close = () => { setAnchor(null); setShowHelp(false); };
  return (
    <>
      <button type="button" className="sq more" aria-label={t('demo.menu')} aria-expanded={!!anchor} onClick={(e) => (anchor ? close() : setAnchor(e.currentTarget))} data-testid="more-menu"><Dots size={22} /></button>
      {anchor && (
        <Pop anchor={anchor} label={t('demo.menu')} menu onClose={close}>
          {links.map((l) => <Link key={l.testId} className="item narrow-only" to={l.to} data-testid={`menu-${l.testId}`}>{l.label}</Link>)}
          {links.length > 0 && <button type="button" className="item narrow-only" lang={lang.other} onClick={lang.go}>{t('lang.other')}</button>}
          {help && <button type="button" className="item" aria-expanded={showHelp} onClick={() => setShowHelp((v) => !v)}>{t('board.help')}</button>}
          {help && showHelp && <div className="px-3 pb-2 text-sm">{help}</div>}
          <button type="button" className="item" onClick={() => toggleTheme()} data-testid="theme-toggle">{t('board.theme')}</button>
          <div className="dash mt-1 pt-1"><ResetDemo reset={onReset} /></div>
        </Pop>
      )}
    </>
  );
}
