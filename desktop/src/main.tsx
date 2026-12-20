import { createRoot } from 'react-dom/client';
import { App } from './App';
import { PetSurface, QuickChat } from './companion';
import { applyThemeTokens } from './theme';
import './styles.css';
import './companion.css';
import './quiet.css';
import './room.css';

const surface = new URLSearchParams(location.search).get('surface');
document.documentElement.dataset.surface = surface || 'manage';
applyThemeTokens();
createRoot(document.getElementById('root')!).render(
  surface === 'pet' ? <PetSurface /> : surface === 'quick' ? <QuickChat /> : <App />,
);
