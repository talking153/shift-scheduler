import { LangToggle } from '../demo/DemoBar';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Cup } from '../board/icons';
import { api, type LinkView, type MyShifts as Data } from '../setup/api';
import { dateOf, dayName, toHHMM } from '../setup/ui';

// The employee's own published shifts (E05, INV-10): read-only, from the current published version only. Mobile first.
export default function MyShifts({ token, view, lang, onForm }: { token: string; view: LinkView; lang: 'he' | 'en'; onForm?: (() => void) | undefined }) {
  const { t } = useTranslation();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { let live = true; api.myShifts(token).then((d) => { if (live) setData(d); }).catch(() => { if (live) setFailed(true); }); return () => { live = false; }; }, [token]);

  return (
    <main className="employee pb-16" data-testid="my-shifts">
      <header className="bar"><span className="brand"><Cup size={22} />{view.business.name}</span><span className="push"><LangToggle /></span></header><div className="rail" aria-hidden="true" />
      <div className="sheet-paper torn">
      <h1>{t('employee.hello', { name: `⁨${view.employee.name}⁩` })}</h1>
      <p className="text-muted">{t('employee.week', { from: dateOf(view.weekStart, 0, lang, { day: 'numeric', month: 'numeric' }), to: dateOf(view.weekStart, 6, lang, { day: 'numeric', month: 'numeric' }) })}</p>
      <h2 className="mt-5 text-xl font-extrabold">{t('employee.shifts.title')}</h2>
      {failed && <p className="mt-3 text-danger" role="alert">{t('employee.shifts.failed')}</p>}
      {data && !data.version && <p className="mt-3" role="status" data-testid="not-published">{t('employee.shifts.notYet')}</p>}
      {data?.version && <p className="text-sm text-muted" data-testid="version" data-n={data.version.n}>{t('employee.shifts.version', { n: data.version.n })}</p>}
      {data?.version && data.shifts.length === 0 && <p className="mt-3" data-testid="no-shifts">{t('employee.shifts.none')}</p>}
      <ul className="mt-3">
        {data?.shifts.map((s) => (
          <li key={`${s.day}-${s.start}-${s.role.id}`} className="dash py-3" data-testid="my-shift">
            <p className="flex items-baseline justify-between text-xl font-extrabold">{dayName(s.day, lang)}<small className="num text-sm font-normal text-muted">{dateOf(view.weekStart, s.day, lang, { day: 'numeric', month: 'numeric' })}</small></p>
            <p className="font-semibold">{s.label[lang]} <bdi dir="ltr" className="num font-normal text-muted">{toHHMM(s.start)}–{toHHMM(s.end)}</bdi></p>
            <p className="text-sm">{t('employee.shifts.role', { role: s.role.label[lang] })}</p>
          </li>
        ))}
      </ul>
      {onForm && <button type="button" className="btn mt-3" onClick={onForm} data-testid="to-form">{t('employee.shifts.updateAvail')}</button>}
      </div>
    </main>
  );
}
