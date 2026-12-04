import { useTranslation } from 'react-i18next';

// Employee route (token link). Must never import the engine worker or highs (AD-15, bundle test).
export default function EmployeeAvailability() {
  const { t } = useTranslation();
  return (
    <main className="mx-auto max-w-lg p-4">
      <h1 className="font-display text-2xl font-bold">{t('employee.title')}</h1>
    </main>
  );
}
