import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

// Manager-only route: the one place that creates the solver worker (AD-15). Story 1.5 adds the race protocol.
export default function WeekBoard() {
  const { t } = useTranslation();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const worker = new Worker(new URL('../worker/solver.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ type: string }>) => { if (e.data.type === 'highs-ready') setReady(true); };
    worker.postMessage({ type: 'warmup' });
    return () => worker.terminate();
  }, []);
  return (
    <main className="p-6">
      <h1 className="font-display text-2xl font-bold">{t('board.title')}</h1>
      <p className="text-muted" aria-live="polite">{ready ? t('board.solverReady') : t('board.solverLoading')}</p>
    </main>
  );
}
