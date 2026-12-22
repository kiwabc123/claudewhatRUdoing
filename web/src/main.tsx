import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// No <StrictMode> yet: while the page code in ./legacy still changes the DOM itself,
// React must render the page exactly once and then leave it alone.
createRoot(document.getElementById('root')!).render(<App />);
