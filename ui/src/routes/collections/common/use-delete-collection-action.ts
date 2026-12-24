import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { prompt } from "@/components/common/prompt"
import { useDeleteCollection, useTruncateCollection } from "@/hooks/api/collections"
import { toastError } from "@/lib/form-helpers"
import type { Collection } from "@/lib/js-sdk"

export const useDeleteCollectionAction = () => {
  const { t } = useTranslation()
  const { mutateAsync } = useDeleteCollection()

  return async (collection: Collection) => {
    const confirmed = await prompt({
      title: t("Delete {{name}}?", { name: collection.name }),
      description:
        collection.type === "view" ? t("The view will be deleted.") : t("The collection and all of its records will be permanently deleted."),
      confirmText: t("Delete"),
      verificationText: collection.name,
      destructive: true,
    })
    if (!confirmed) {
      return false
    }
    try {
      await mutateAsync(collection.id)
      toast.success(t("{{name}} deleted", { name: collection.name }))
      return true
    } catch (error) {
      toastError(error)
      return false
    }
  }
}

export const useTruncateCollectionAction = () => {
  const { t } = useTranslation()
  const { mutateAsync } = useTruncateCollection()

  return async (collection: Collection) => {
    const confirmed = await prompt({
      title: t("Delete all records of {{name}}?", { name: collection.name }),
      description: t("The collection is kept but all of its records will be permanently deleted."),
      confirmText: t("Delete all records"),
      verificationText: collection.name,
      destructive: true,
    })
    if (confirmed) {
      await mutateAsync(collection.id).then(() => toast.success(t("{{name}} truncated", { name: collection.name })), toastError)
    }
  }
}
