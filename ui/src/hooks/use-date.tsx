import { format, formatDistanceToNow } from "date-fns"
import { useTranslation } from "react-i18next"

import { languages } from "@/i18n/languages"

export const parseDate = (value?: string | Date | null) => {
  if (!value) {
    return null
  }
  const date = value instanceof Date ? value : new Date(value.replace(" ", "T"))
  return isNaN(date.getTime()) ? null : date
}

/** Formats a date for the API filters and fields. */
export const toApiDate = (date: Date) => date.toISOString().replace("T", " ")

export const useDate = () => {
  const { i18n } = useTranslation()
  const locale = languages.find((l) => l.code === i18n.resolvedLanguage)?.dateLocale ?? languages[0].dateLocale

  return {
    locale,
    parse: parseDate,
    formatDate: (date: Date, pattern = "d MMM yyyy") => format(date, pattern, { locale }),
    formatDateTime: (date: Date) => format(date, "d MMM yyyy, HH:mm:ss", { locale }),
    formatRelative: (date: Date) => formatDistanceToNow(date, { locale, addSuffix: true }),
  }
}
