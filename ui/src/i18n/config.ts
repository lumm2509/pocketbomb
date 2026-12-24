import i18n from "i18next"
import LanguageDetector from "i18next-browser-languagedetector"
import { initReactI18next } from "react-i18next"

import { languages } from "./languages"
import es from "./translations/es.json"

// the English texts are used as keys, so only the other languages have a translation file
void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { es: { translation: es } },
    supportedLngs: languages.map((l) => l.code),
    nonExplicitSupportedLngs: true,
    fallbackLng: "en",
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
    returnEmptyString: false,
    detection: { order: ["localStorage", "navigator"], lookupLocalStorage: "pb_dashboard_lng", caches: ["localStorage"] },
  })

export default i18n
