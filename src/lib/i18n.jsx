import { createContext, useContext, useState, useCallback } from 'react';

const LangCtx = createContext({ lang: 'hi', setLang: () => {}, T: (hi) => hi });

function readLang() {
  try { return localStorage.getItem('nexora.lang') || 'hi'; } catch { return 'hi'; }
}

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(readLang);
  const setLang = useCallback((l) => {
    setLangState(l);
    try { localStorage.setItem('nexora.lang', l); } catch { /* ignore */ }
    document.documentElement.lang = l;
  }, []);
  // T('हिंदी पाठ', 'English text') — every string is written in both languages where it is used.
  const T = useCallback((hi, en) => (lang === 'en' && en ? en : hi), [lang]);
  return <LangCtx.Provider value={{ lang, setLang, T }}>{children}</LangCtx.Provider>;
}

export const useLang = () => useContext(LangCtx);
export const useT = () => useContext(LangCtx).T;
