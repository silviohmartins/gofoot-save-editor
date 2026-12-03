import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { UpdateNotice } from './components/UpdateNotice';
// Self-hosted fonts: the editor runs locally and must keep its type offline.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <UpdateNotice />
  </React.StrictMode>
);
