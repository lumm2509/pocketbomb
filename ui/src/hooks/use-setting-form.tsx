import { useEffect } from "react"
import { type DefaultValues, type FieldValues, useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { useUnsavedChanges } from "@/components/modals"
import { useUpdateSettings } from "@/hooks/api/settings"
import { handleFormError } from "@/lib/form-helpers"
import type { DeepPartial, Settings } from "@/lib/js-sdk"

/**
 * Form bound to a part of the app settings.
 *
 * The form values have the same structure as the settings so that the server errors match the fields.
 */
export const useSettingsForm = <T extends FieldValues & DeepPartial<Settings>>(
  settings: Settings,
  pick: (settings: Settings) => T,
  {
    confirm,
    prepare,
    onSaved,
  }: {
    /** Asks for a confirmation before saving. */
    confirm?: (values: T) => boolean | Promise<boolean>
    /** Transforms the submitted values. */
    prepare?: (values: T) => DeepPartial<Settings>
    onSaved?: (settings: Settings, values: T) => unknown
  } = {}
) => {
  const { t } = useTranslation()
  const { mutateAsync, isPending } = useUpdateSettings()
  const form = useForm<T>({ defaultValues: pick(settings) as DefaultValues<T> })

  // keep in sync after a save or refetch without losing the current changes
  useEffect(() => {
    form.reset(pick(settings), { keepDirtyValues: form.formState.isDirty })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings])

  useUnsavedChanges(form.formState.isDirty)

  const onSubmit = form.handleSubmit(async (values) => {
    if (confirm && !(await confirm(values as T))) {
      return
    }
    try {
      const updated = await mutateAsync(prepare ? prepare(values as T) : (values as DeepPartial<Settings>))
      form.reset(pick(updated))
      await onSaved?.(updated, values as T)
      toast.success(t("Settings saved"))
    } catch (error) {
      handleFormError(form, error)
    }
  })

  return { form, onSubmit, isPending, discard: () => form.reset(pick(settings)) }
}
