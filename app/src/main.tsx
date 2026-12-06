import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { HOST_ROUTES } from '../../shared/contract.ts';
import { Shell } from './Shell.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { GrafanaPage } from './pages/GrafanaPage.tsx';
import { MetabasePage } from './pages/MetabasePage.tsx';
import './styles.css';

const router = createBrowserRouter([
  {
    path: '/',
    element: <Shell />,
    children: [
      { index: true, element: <HomePage /> },
      { path: HOST_ROUTES.grafana, element: <GrafanaPage /> },
      { path: HOST_ROUTES.metabase, element: <MetabasePage /> },
      { path: '*', element: <p className="page">Page not found.</p> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
