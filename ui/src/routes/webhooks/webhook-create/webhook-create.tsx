import { useState } from "react"
import { useTranslation } from "react-i18next"

import { RouteDrawer, useRouteModal } from "@/components/modals"
import { sdk } from "@/lib/client"
import { toastError } from "@/lib/form-helpers"

import { WebhookSecretDialog } from "../common/secret-dialog"
import { WebhookForm } from "../common/webhook-form"

export const WebhookCreate = () => {
  const { t } = useTranslation()

  return (
    <RouteDrawer>
      <RouteDrawer.Header title={t("Create webhook")} description={t("Sends an HTTP request to your server when something happens.")} />
      <CreateForm />
    </RouteDrawer>
  )
}

const CreateForm = () => {
  const { handleSuccess } = useRouteModal()
  const [secret, setSecret] = useState<string>()

  return (
    <>
      <WebhookForm
        onSaved={async ({ id }) => {
          try {
            setSecret((await sdk.admin.webhooks.revealSecret(id)).secret)
          } catch (error) {
            toastError(error)
            handleSuccess()
          }
        }}
      />
      {secret && <WebhookSecretDialog secret={secret} onClose={() => handleSuccess()} />}
    </>
  )
}
