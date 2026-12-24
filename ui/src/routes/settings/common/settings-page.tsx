import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import type { FieldValues, UseFormReturn } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Form } from "@/components/common/form"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useSettings } from "@/hooks/api/settings"
import type { Settings } from "@/lib/js-sdk"
import { usePermissions } from "@/providers/permissions-provider"

type SettingsPageProps = { title: string; icon?: LucideIcon; actions?: ReactNode; children: (settings: Settings) => ReactNode }

/** Page that loads the app settings. */
export const SettingsPage = ({ title, icon, actions, children }: SettingsPageProps) => {
  const { settings, error } = useSettings()

  if (error) {
    throw error
  }

  return (
    <SingleColumnPage narrow title={title} icon={icon} actions={actions}>
      {settings ? children(settings) : <Skeleton className="h-96" />}
    </SingleColumnPage>
  )
}

type SettingsFormProps<T extends FieldValues> = {
  form: UseFormReturn<T>
  onSubmit: (e: React.FormEvent) => void
  isPending: boolean
  discard: () => void
  children: ReactNode
}

/** Settings form with a save bar shown when there are changes (only the owners can change the settings). */
export const SettingsForm = <T extends FieldValues>({ form, onSubmit, isPending, discard, children }: SettingsFormProps<T>) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const canWrite = permissions.can("settings", "write")

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} noValidate={false}>
        <fieldset disabled={!canWrite || isPending} className="space-y-4">
          {children}
        </fieldset>
        {form.formState.isDirty && canWrite && (
          <div className="bg-topbar text-white sticky bottom-4 z-20 mt-4 flex items-center justify-between gap-3 rounded-xl px-4 py-2 shadow-lg">
            <span className="font-medium">{t("Unsaved changes")}</span>
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="ghost" className="hover:bg-white/15 hover:text-inherit" onClick={discard} disabled={isPending}>
                {t("Discard")}
              </Button>
              <Button type="submit" size="sm" variant="secondary" isLoading={isPending}>
                {t("Save")}
              </Button>
            </div>
          </div>
        )}
      </form>
    </Form>
  )
}
