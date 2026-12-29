import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/theme.css';
import './styles/editorial.css';
import './styles/command-center.css';
import './styles/command-screen.css';
import { App } from './App';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Service worker registration is optional
    });
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
