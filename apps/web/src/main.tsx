import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import '@fontsource-variable/heebo';
import '@fontsource-variable/rubik';
import './styles.css';
import './i18n';
import { DemoLanding } from './routes/DemoLanding';
import { applyTheme } from './main-theme';

applyTheme();

// Route chunks (AD-15): the manager board is the only route that may reach the solver worker, and only
// through its own lazy chunk. Employee routes and the landing never import it.
const WeekBoard = lazy(() => import('./routes/WeekBoard'));
const ManagerSetup = lazy(() => import('./routes/ManagerSetup'));
const ManagerLinks = lazy(() => import('./routes/ManagerLinks'));
const EmployeeAvailability = lazy(() => import('./routes/EmployeeAvailability'));

const router = createBrowserRouter([
  { path: '/', element: <DemoLanding /> },
  { path: '/manager/week', element: <Suspense><WeekBoard /></Suspense> },
  { path: '/manager/setup', element: <Suspense><ManagerSetup /></Suspense> },
  { path: '/manager/links', element: <Suspense><ManagerLinks /></Suspense> },
  { path: '/e/:token', element: <Suspense><EmployeeAvailability /></Suspense> },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
