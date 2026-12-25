import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { prompt } from "@/components/common/prompt"
import { useSaveWebsite } from "@/hooks/api/website"
import { errorText } from "@/lib/form-helpers"
import { isFetchError, type WebsiteChanges, type WebsiteTheme } from "@/lib/js-sdk"

/** Saves the files of a theme, asking first if someone else changed them in the meantime. */
export const useSaveFiles = (theme: WebsiteTheme) => {
  const { t } = useTranslation()
  const { mutateAsync, isPending } = useSaveWebsite(theme.id)

  /** Returns whether they were saved. */
  const save = async (files: WebsiteChanges, expected?: Record<string, string>): Promise<boolean> => {
    try {
      const { warnings } = await mutateAsync({ files, expected })
      toast.success(theme.published ? t("The website was published.") : t("The draft was saved."))
      if (warnings?.length) {
        toast.warning(warnings.slice(0, 3).join("\n"))
      }
      return true
    } catch (err) {
      if (!expected || !isFetchError(err) || err.status !== 409) {
        toast.error(errorText(err))
        return false
      }
    }
    const confirmed = await prompt({
      title: t("The theme was changed in the meantime"),
      description: t("Someone else, or an agent, changed the same files. Your version would replace theirs, that remains in the version history."),
      confirmText: t("Overwrite"),
      destructive: true,
    })
    return confirmed ? save(files) : false
  }

  return { save, isPending }
}
