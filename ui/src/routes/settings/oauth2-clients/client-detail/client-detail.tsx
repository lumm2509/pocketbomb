import { RefreshCw, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"

import { ActionMenu } from "@/components/common/action-menu"
import { Callout } from "@/components/common/callout"
import { Form } from "@/components/common/form"
import { prompt } from "@/components/common/prompt"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { SingleColumnPage } from "@/components/layout/pages"
import { useUnsavedChanges } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useDeleteOAuth2Client, useOAuth2Client, useRotateClientSecret, useSaveOAuth2Client } from "@/hooks/api/oauth2-clients"
import { handleFormError, toastError } from "@/lib/form-helpers"
import type { RecordModel } from "@/lib/js-sdk"
import { usePermissions } from "@/providers/permissions-provider"

import { ClientFields, DASHBOARD_CLIENT, useClientForm } from "../common/client-form"
import { SecretDialog } from "../common/secret-dialog"
import { APIKeysSection } from "./api-keys-section"
import { Quickstart } from "./quickstart"

export const ClientDetail = () => {
  const { id = "" } = useParams()
  const { data, error } = useOAuth2Client(id)

  if (error) {
    throw error
  }

  return data ? <Detail key={data.id} client={data} /> : <Skeleton className="mx-auto h-96 max-w-[1000px]" />
}

const Detail = ({ client }: { client: RecordModel }) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const permissions = usePermissions()
  const [secret, setSecret] = useState<string>()
  const form = useClientForm(client)
  const { mutateAsync: save, isPending } = useSaveOAuth2Client(client.id)
  const { mutateAsync: remove } = useDeleteOAuth2Client()
  const rotate = useRotateClientSecret(client.id)

  const { isDirty } = form.formState
  useUnsavedChanges(isDirty)

  const isDashboard = client.clientId === DASHBOARD_CLIENT
  // changed only through its application installation
  const isManaged = !!client.applicationInstallationRef
  const canWrite = permissions.can("oauth2_clients", "write") && !isManaged

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      // the redirects of the dashboard are resolved by the server
      const { name, logo, scopes } = values
      await save(isDashboard ? { name, logo, scopes } : values)
      form.reset(values)
      toast.success(t("Client saved"))
    } catch (error) {
      handleFormError(form, error)
    }
  })

  const onRotate = async () => {
    if (
      client.hasClientSecret &&
      !(await prompt({
        title: t("Rotate the client secret?"),
        description: t("The current secret stops working immediately."),
        confirmText: t("Rotate"),
        destructive: true,
      }))
    ) {
      return
    }
    rotate.mutate(undefined, { onSuccess: ({ clientSecret }) => setSecret(clientSecret), onError: toastError })
  }

  const onDelete = async () => {
    const confirmed = await prompt({
      title: t("Delete {{name}}?", { name: client.name }),
      description: t("Its sessions and consents are deleted and the issued tokens stop working."),
      confirmText: t("Delete"),
      destructive: true,
    })
    if (!confirmed) {
      return
    }
    try {
      await remove(client.id)
      toast.success(t("Client deleted"))
      void navigate("/settings/oauth2-clients", { replace: true, state: { isSubmitSuccessful: true } })
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <SingleColumnPage
      narrow
      title={client.name}
      breadcrumbs={[{ label: t("OAuth2 clients"), to: "/settings/oauth2-clients" }]}
      subtitle={client.disabled && <StatusBadge>{t("Disabled")}</StatusBadge>}
      actions={
        canWrite && (
          <>
            {!isDashboard && <ActionMenu groups={[{ actions: [{ icon: <Trash2 />, label: t("Delete"), destructive: true, onClick: onDelete }] }]} />}
            <Button isLoading={isPending} disabled={!isDirty} onClick={onSubmit}>
              {t("Save")}
            </Button>
          </>
        )
      }
    >
      {isManaged && (
        <Callout>
          {t("These are the credentials of an installed app.")}{" "}
          <Link className="underline" to="/applications">
            {t("Manage the apps")}
          </Link>
        </Callout>
      )}
      {isDashboard && <Callout>{t("Built-in client of this dashboard. It can't be deleted or disabled.")}</Callout>}
      <Form {...form}>
        <form onSubmit={onSubmit}>
          <fieldset disabled={!canWrite || isPending} className="space-y-4">
            <ClientFields
              form={form}
              isDashboard={isDashboard}
              section={(title, children) => (
                <Section>
                  <SectionHeader title={title} />
                  <SectionBody>{children}</SectionBody>
                </Section>
              )}
            />
          </fieldset>
        </form>
      </Form>
      {client.type === "confidential" && !isManaged && (
        <Section>
          <SectionHeader
            title={t("Client secret")}
            description={client.hasClientSecret ? t("Only its hash is stored, generate a new one if it was lost.") : t("The client can't be used until a secret is generated.")}
          >
            {canWrite && (
              <Button variant="outline" size="sm" isLoading={rotate.isPending} onClick={onRotate}>
                <RefreshCw /> {client.hasClientSecret ? t("Rotate") : t("Generate secret")}
              </Button>
            )}
          </SectionHeader>
        </Section>
      )}
      {!isDashboard && !isManaged && (
        <>
          <APIKeysSection client={client} />
          <Quickstart client={client} />
        </>
      )}
      {secret && <SecretDialog title={t("Client secret")} value={secret} onClose={() => setSecret(undefined)} />}
    </SingleColumnPage>
  )
}
