import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// Strict Mode: in development React mounts each component twice and renders twice, to show
// effects that don't clean up after themselves (a second poll, a second 3D canvas). No effect in
// production builds.
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
