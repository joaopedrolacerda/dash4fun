import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { EmbedPage } from './pages/EmbedPage';
import { StudioPage } from './pages/StudioPage';
import './index.css';

const pathname = window.location.pathname;
const embedMatch = pathname.match(/^\/embed\/([^/]+)\/?$/);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {embedMatch ? (
      <EmbedPage routeId={decodeURIComponent(embedMatch[1])} />
    ) : (
      <StudioPage />
    )}
  </StrictMode>,
);
