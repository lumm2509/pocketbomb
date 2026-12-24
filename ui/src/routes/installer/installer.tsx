import { useMutation } from "@tanstack/react-query"
import { Upload } from "lucide-react"
import { useRef } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { Form, TextField } from "@/components/common/form"
import { prompt } from "@/components/common/prompt"
import { Section } from "@/components/common/section"
import { Button } from "@/components/ui/button"
import { KeyboundForm } from "@/components/utilities/keybound-form"
import { sdk } from "@/lib/client"
import { handleFormError, toastError } from "@/lib/form-helpers"
import { isTokenExpired, tokenClaims } from "@/lib/js-sdk/auth-store"

/** Creates the first superuser (the page is opened with the link printed by the server). */
export const Installer = () => {
  const { t } = useTranslation()
  const { token = "" } = useParams()
  const fileInput = useRef<HTMLInputElement>(null)
  const isValid = tokenClaims(token).type === "installer" && !isTokenExpired(token)
  const form = useForm({ defaultValues: { email: "", password: "", passwordConfirm: "" } })

  const create = useMutation({
    mutationFn: sdk.admin.installer(token).create,
    onSuccess: () => {
      window.history.replaceState(null, "", window.location.pathname + "#/")
      return sdk.auth.login()
    },
    onError: (error) => handleFormError(form, error),
  })

  const restore = useMutation({
    mutationFn: async (file: File) => {
      const { backups } = sdk.admin.installer(token)
      await backups.upload(file)
      await backups.restore(file.name)
      toast.info(t("Please wait while the backup is being restored."))
      // the server is restarted without a response
      await new Promise((resolve) => setTimeout(resolve, 3000))
      window.location.href = window.location.pathname
    },
    onError: toastError,
    onSettled: () => {
      if (fileInput.current) {
        fileInput.current.value = ""
      }
    },
  })

  if (!isValid) {
    return <Callout variant="critical">{t("The installer link is invalid or has expired. Restart the server to get a new one.")}</Callout>
  }

  const isBusy = create.isPending || restore.isPending

  return (
    <Section className="space-y-5 p-8">
      <div className="space-y-1 text-center">
        <img src="./images/logo.svg" alt="" className="mx-auto mb-4 h-10 dark:invert" />
        <h1 className="text-lg font-semibold">{t("Set up PocketBomb")}</h1>
        <p className="text-muted-foreground">{t("Create your first superuser account in order to continue.")}</p>
      </div>
      <Form {...form}>
        <KeyboundForm className="space-y-4" onSubmit={form.handleSubmit((values) => create.mutate(values))}>
          <TextField name="email" type="email" label={t("Email")} autoFocus autoComplete="off" />
          <TextField name="password" type="password" label={t("Password")} hint={t("At least 10 characters are recommended.")} autoComplete="new-password" />
          <TextField name="passwordConfirm" type="password" label={t("Confirm password")} autoComplete="new-password" />
          <Button type="submit" size="lg" className="w-full" isLoading={create.isPending} disabled={isBusy}>
            {t("Create superuser and sign in")}
          </Button>
        </KeyboundForm>
      </Form>
      <input
        ref={fileInput}
        type="file"
        accept=".zip"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0]
          if (
            file &&
            (await prompt({
              title: t("Restore {{name}}?", { name: file.name }),
              description: t("The uploaded backups are not validated. Proceed only if you trust the source of the file."),
              confirmText: t("Restore"),
            }))
          ) {
            restore.mutate(file)
          }
        }}
      />
      <Button variant="outline" className="w-full" isLoading={restore.isPending} disabled={isBusy} onClick={() => fileInput.current?.click()}>
        <Upload /> {t("Or start from a backup")}
      </Button>
    </Section>
  )
}
