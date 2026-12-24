import { enUS, es, type Locale } from "date-fns/locale"

export type Language = { code: string; displayName: string; dateLocale: Locale }

export const languages: Language[] = [
  { code: "en", displayName: "English", dateLocale: enUS },
  { code: "es", displayName: "Español", dateLocale: es },
]
