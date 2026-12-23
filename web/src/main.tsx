import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// No <StrictMode> yet (stage 6): the event poll and the walks are started once, not undone.
createRoot(document.getElementById('root')!).render(<App />);
