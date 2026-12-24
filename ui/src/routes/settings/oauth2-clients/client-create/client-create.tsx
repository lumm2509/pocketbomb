import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"
import { toast } from "sonner"

import { RouteDrawer, RouteModalForm, useRouteModal } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { useCollections } from "@/hooks/api/collections"
import { useSaveOAuth2Client } from "@/hooks/api/oauth2-clients"
import { sdk } from "@/lib/client"
import { SUPERUSERS } from "@/lib/collections"
import { handleFormError, toastError } from "@/lib/form-helpers"

import { ClientFields, INSTALLATIONS, useClientForm } from "../common/client-form"
import { SecretDialog } from "../common/secret-dialog"

export const ClientCreate = () => {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const { collections } = useCollections()
  const issuers = collections?.filter((c) => c.type === "auth" && c.name !== INSTALLATIONS)
  const issuer = issuers?.find((c) => c.id === params.get("collection")) ?? issuers?.find((c) => c.name !== SUPERUSERS) ?? issuers?.[0]

  return (
    <RouteDrawer>
      <RouteDrawer.Header title={t("Create client")} description={t("App where the records of an auth collection can sign in.")} />
      {issuers && <CreateForm collectionRef={issuer?.id ?? ""} />}
    </RouteDrawer>
  )
}

const CreateForm = ({ collectionRef }: { collectionRef: string }) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const form = useClientForm(undefined, collectionRef)
  const { mutateAsync, isPending } = useSaveOAuth2Client()
  const [created, setCreated] = useState<{ id: string; secret: string }>()

  const onSubmit = form.handleSubmit(async (values) => {
    let client
    try {
      client = await mutateAsync(values)
    } catch (error) {
      handleFormError(form, error)
      return
    }

    toast.success(t("Client created"))
    if (client.type === "confidential") {
      try {
        setCreated({ id: client.id, secret: (await sdk.admin.oauth2Clients.rotateSecret(client.id)).clientSecret })
        return
      } catch (error) {
        toastError(error)
      }
    }
    handleSuccess(`/settings/oauth2-clients/${client.id}`)
  })

  return (
    <RouteModalForm form={form}>
      <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <RouteDrawer.Body className="space-y-6">
          <ClientFields
            isNew
            form={form}
            section={(title, children) => (
              <div className="space-y-4">
                <h3 className="font-semibold">{title}</h3>
                {children}
              </div>
            )}
          />
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <RouteDrawer.Close asChild>
            <Button type="button" variant="outline">
              {t("Cancel")}
            </Button>
          </RouteDrawer.Close>
          <Button type="submit" isLoading={isPending}>
            {t("Create")}
          </Button>
        </RouteDrawer.Footer>
      </form>
      {created && <SecretDialog title={t("Client secret")} value={created.secret} onClose={() => handleSuccess(`/settings/oauth2-clients/${created.id}`)} />}
    </RouteModalForm>
  )
}
