import { type PropsWithChildren, useEffect } from "react"
import type { FieldValues, UseFormReturn } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useBlocker } from "react-router-dom"

import { Form } from "@/components/common/form"
import { prompt } from "@/components/common/prompt"

/** Asks for a confirmation before leaving a form with unsaved changes. */
export const useUnsavedChanges = (isDirty: boolean) => {
  const { t } = useTranslation()

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && !nextLocation.state?.isSubmitSuccessful && currentLocation.pathname !== nextLocation.pathname
  )

  useEffect(() => {
    if (blocker.state !== "blocked") {
      return
    }
    void prompt({
      title: t("Leave without saving?"),
      description: t("You have unsaved changes that will be lost."),
      confirmText: t("Leave"),
      destructive: true,
    }).then((confirmed) => (confirmed ? blocker.proceed() : blocker.reset()))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocker.state])
}

export const RouteModalForm = <T extends FieldValues>({ form, children }: PropsWithChildren<{ form: UseFormReturn<T> }>) => {
  useUnsavedChanges(form.formState.isDirty)

  return <Form {...form}>{children}</Form>
}
