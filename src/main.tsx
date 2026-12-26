import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {pyodideClient} from './engine/pyodideClient';
import './index.css';

// Start booting Pyodide + caching numpy/pillow/fonts in parallel with app mount
pyodideClient.preload();

createRoot(document.getElementById('root')!).render(<App />);
