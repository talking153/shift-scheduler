import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

export function DemoLanding() {
  const { t } = useTranslation();
  return (
    <main className="mx-auto max-w-2xl p-6">
      <h1 className="font-display text-3xl font-extrabold">{t('landing.title')}</h1>
      <Link className="mt-4 inline-block text-primary underline" to="/manager/week">{t('landing.toBoard')}</Link>
    </main>
  );
}
