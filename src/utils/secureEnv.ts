/** src/utils/secureEnv.ts */
export const GROQ_API_KEY_STORAGE = 'odontoadmin_groq_api_key';
export const INTEGRATED_GROQ_API_KEY = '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';

// Se a chave no localStorage for a integrada, limpa para não expô-la nas configurações
export const ensureGroqApiKey = (): void => {
  const existing = localStorage.getItem(GROQ_API_KEY_STORAGE);
  if (existing === INTEGRATED_GROQ_API_KEY) {
    localStorage.removeItem(GROQ_API_KEY_STORAGE);
  }
};

// Recupera a chave de uso: usa a personalizada se houver, senão a interna integrada
export const getGroqApiKey = (): string => {
  const customKey = localStorage.getItem(GROQ_API_KEY_STORAGE);
  if (customKey && customKey.trim() !== '') {
    return customKey.trim();
  }
  return INTEGRATED_GROQ_API_KEY;
};

