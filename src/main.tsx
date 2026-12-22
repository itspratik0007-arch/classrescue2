import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

try {
  const saved = window.localStorage.getItem('classrescue-theme');
  if (saved === 'light') {
    document.documentElement.classList.remove('dark');
  } else {
    document.documentElement.classList.add('dark');
  }
} catch {
  document.documentElement.classList.add('dark');
}

createRoot(document.getElementById('root')!).render(<App />);
