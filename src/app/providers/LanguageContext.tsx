import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Language } from '../../shared/types';
import {
  defaultTranslation,
  getLoadedTranslation,
  isTranslationLoaded,
  loadTranslation,
  TranslationSchema,
} from '../../shared/i18n/translations';

interface LanguageContextValue {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: TranslationSchema;
}

const LanguageContext = createContext<LanguageContextValue>({
  language: 'es',
  setLanguage: () => {},
  t: defaultTranslation,
});

export const LanguageProvider: React.FC<{
  language: Language;
  onChangeLanguage: (lang: Language) => void;
  children: React.ReactNode;
}> = ({ language, onChangeLanguage, children }) => {
  const [loadedDict, setLoadedDict] = useState<TranslationSchema>(() =>
    getLoadedTranslation(language)
  );

  useEffect(() => {
    if (isTranslationLoaded(language)) {
      const cached = getLoadedTranslation(language);
      setLoadedDict((prev) => (prev === cached ? prev : cached));
      return;
    }

    let cancelled = false;
    loadTranslation(language)
      .then((dict) => {
        if (!cancelled) {
          setLoadedDict(dict);
        }
      })
      .catch(() => {
        // Keep the previously loaded dictionary rendered if dynamic load fails
      });

    return () => {
      cancelled = true;
    };
  }, [language]);

  const currentT = isTranslationLoaded(language)
    ? getLoadedTranslation(language)
    : loadedDict;

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage: onChangeLanguage,
      t: currentT,
    }),
    [language, onChangeLanguage, currentT]
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
