import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ensureGroqApiKey } from './utils/secureEnv.ts';

// Garante que a chave de API da Groq seja carregada no localStorage no primeiro acesso
ensureGroqApiKey();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
