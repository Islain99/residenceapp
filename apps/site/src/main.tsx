// Navigateur : reprend la page pré-générée (hydratation), ou la dessine si le
// HTML est vide (serveur de développement).
import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import './index.css';
import { routerBasename } from './lib/asset';
import { routes } from './routes';

const router = createBrowserRouter(routes, { basename: routerBasename() });
const app = (
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);

const container = document.getElementById('root')!;
if (container.firstElementChild) hydrateRoot(container, app);
else createRoot(container).render(app);
