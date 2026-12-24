import { useMutation } from "@tanstack/react-query"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Form, SelectField, TextField } from "@/components/common/form"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useCollections } from "@/hooks/api/collections"
import { sdk } from "@/lib/client"
import { handleFormError } from "@/lib/form-helpers"

export const TestEmailDialog = ({ collection, onClose }: { collection?: string; onClose: () => void }) => {
  const { t } = useTranslation()
  const { collections } = useCollections()
  const form = useForm({
    defaultValues: { collection: collection || "_superusers", template: "verification", email: sdk.authStore.record?.email ?? "" },
  })
  const { mutate, isPending } = useMutation({
    mutationFn: sdk.admin.settings.testEmail.bind(sdk.admin.settings),
    onSuccess: () => {
      toast.success(t("Test email sent"))
      onClose()
    },
    onError: (error) => handleFormError(form, error),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <Form {...form}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.stopPropagation()
              void form.handleSubmit((values) => mutate(values))(e)
            }}
          >
            <DialogHeader>
              <DialogTitle>{t("Send test email")}</DialogTitle>
              <DialogDescription>{t("The email is sent with the saved settings and templates.")}</DialogDescription>
            </DialogHeader>
            <SelectField
              name="template"
              label={t("Template")}
              options={[
                { value: "verification", label: t("Verification email") },
                { value: "password-reset", label: t("Password reset email") },
                { value: "email-change", label: t("Confirm email change") },
                { value: "otp", label: t("One-time password email") },
                { value: "login-alert", label: t("Login alert email") },
              ]}
            />
            <SelectField
              name="collection"
              label={t("Auth collection")}
              options={(collections ?? []).filter((c) => c.type === "auth").map((c) => ({ value: c.name, label: c.name }))}
            />
            <TextField name="email" type="email" label={t("To email address")} required />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("Cancel")}
              </Button>
              <Button type="submit" isLoading={isPending}>
                {t("Send")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
