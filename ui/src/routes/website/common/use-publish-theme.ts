import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { prompt } from "@/components/common/prompt"
import { useWebsiteMutation } from "@/hooks/api/website"
import { sdk } from "@/lib/client"
import { errorText } from "@/lib/form-helpers"
import type { WebsiteTheme } from "@/lib/js-sdk"

/** Replaces the live website with a draft. */
export const usePublishTheme = () => {
  const { t } = useTranslation()
  const { mutateAsync, isPending } = useWebsiteMutation((id: string) => sdk.admin.website.publishTheme(id))

  const publish = async (theme: WebsiteTheme) => {
    const confirmed = await prompt({
      title: t("Publish {{name}}?", { name: theme.name }),
      description: t("It will replace the current website. The current theme is kept as a draft."),
      confirmText: t("Publish"),
    })
    if (!confirmed) {
      return
    }
    try {
      const { warnings } = await mutateAsync(theme.id)
      toast.success(t("The website was published."))
      if (warnings?.length) {
        toast.warning(warnings.slice(0, 3).join("\n"))
      }
    } catch (err) {
      toast.error(errorText(err))
    }
  }

  return { publish, isPending }
}
