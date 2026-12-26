import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import { PetSurface } from './companion';
import { applyThemeTokens } from './theme';
import './styles.css';
import './companion.css';
import './quiet.css';
import './room.css';

const App = lazy(() => import('./App').then(module => ({ default: module.App })));
const QuickChat = lazy(() => import('./QuickChat').then(module => ({ default: module.QuickChat })));
const surface = new URLSearchParams(location.search).get('surface');
document.documentElement.dataset.surface = surface || 'manage';
applyThemeTokens();
createRoot(document.getElementById('root')!).render(
  <Suspense fallback={null}>
    {surface === 'pet' ? <PetSurface /> : surface === 'quick' ? <QuickChat /> : <App />}
  </Suspense>,
);
