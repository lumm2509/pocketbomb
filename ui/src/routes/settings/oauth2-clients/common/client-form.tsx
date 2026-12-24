import { useForm } from "react-hook-form"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { ChipsField, ComboboxField, SelectField, SwitchField, TextField } from "@/components/common/form"
import { useCollections } from "@/hooks/api/collections"
import { randomId, SUPERUSERS } from "@/lib/collections"
import type { RecordModel } from "@/lib/js-sdk"
import { allowedScopes } from "@/lib/oauth2"
import { usePermissions } from "@/providers/permissions-provider"

export const INSTALLATIONS = "_applicationInstallations"
/** Client id of the dashboard. */
export const DASHBOARD_CLIENT = "pb_dashboard"

export type ClientValues = {
  name: string
  clientId: string
  type: "public" | "confidential"
  collectionRef: string
  logo: string
  redirectURIs: string[]
  postLogoutRedirectURIs: string[]
  scopes: string[]
  resources: string[]
  firstParty: boolean
  disabled: boolean
}

export const useClientForm = (client?: RecordModel, collectionRef = "") =>
  useForm<ClientValues>({
    defaultValues: {
      name: client?.name ?? "",
      clientId: client?.clientId ?? randomId(24),
      type: client?.type || "public",
      collectionRef: client?.collectionRef ?? collectionRef,
      logo: client?.logo ?? "",
      redirectURIs: client?.redirectURIs ?? [],
      postLogoutRedirectURIs: client?.postLogoutRedirectURIs ?? [],
      scopes: client?.scopes ?? ["openid", "email", "profile"],
      resources: client?.resources ?? [],
      firstParty: client?.firstParty ?? false,
      disabled: client?.disabled ?? false,
    },
  })

/** Fields of an OAuth2 client (must be rendered within its form). */
export const ClientFields = ({ form, isNew, isDashboard, section }: { form: ReturnType<typeof useClientForm>; isNew?: boolean; isDashboard?: boolean; section: (title: string, children: ReactNode) => ReactNode }) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { collections } = useCollections()
  const collectionRef = form.watch("collectionRef")
  const issuer = collections?.find((c) => c.id === collectionRef)
  const isStaff = issuer?.name === SUPERUSERS
  const scopes = allowedScopes(issuer, collections)
  const resources: { identifier: string; name?: string }[] = issuer?.oauth2Server?.resources ?? []

  const issuers = (collections ?? []).filter((c) => c.type === "auth" && (c.name !== SUPERUSERS || permissions.isOwner) && c.name !== INSTALLATIONS)

  // keep only the options supported by the new issuer
  const onIssuerChange = (id: string) => {
    const next = collections?.find((c) => c.id === id)
    const nextScopes = allowedScopes(next, collections)
    const nextResources = (next?.oauth2Server?.resources ?? []).map((r: { identifier: string }) => r.identifier)
    form.setValue("scopes", form.getValues("scopes").filter((s) => nextScopes.includes(s)), { shouldDirty: true })
    form.setValue("resources", form.getValues("resources").filter((r) => nextResources.includes(r)), { shouldDirty: true })
    if (next?.name === SUPERUSERS) {
      form.setValue("firstParty", true, { shouldDirty: true })
    }
  }

  return (
    <>
      {section(
        t("Details"),
        <>
          <TextField name="name" label={t("Name")} required maxLength={255} />
          <TextField name="clientId" label={t("Client ID")} required readOnly={!isNew} hint={isNew ? t("It can't be changed later.") : undefined} />
          {!isDashboard && (
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                name="type"
                label={t("Type")}
                options={[
                  { value: "public", label: t("Public (browser, mobile or CLI)") },
                  { value: "confidential", label: t("Confidential (server with a secret)") },
                ]}
              />
              <SelectField name="collectionRef" label={t("Users of")} options={issuers.map((c) => ({ value: c.id, label: c.name }))} onValueChange={onIssuerChange} />
            </div>
          )}
          <TextField name="logo" type="url" label={t("Logo URL")} optional placeholder="https://example.com/logo.png" />
        </>
      )}
      {!isDashboard &&
        section(
          t("Redirects"),
          <>
            <ChipsField name="redirectURIs" label={t("Redirect URIs")} placeholder="https://example.com/auth/callback" hint={t("Exact URLs where the users return after signing in.")} />
            <ChipsField name="postLogoutRedirectURIs" label={t("Logout redirect URIs")} optional placeholder="https://example.com" />
          </>
        )}
      {section(
        t("Access"),
        <>
          <ComboboxField name="scopes" label={t("Allowed scopes")} multiple options={scopes.map((value) => ({ value, label: value }))} />
          {resources.length > 0 && (
            <ComboboxField
              name="resources"
              label={t("Protected resources")}
              optional
              multiple
              options={resources.map((r) => ({ value: r.identifier, label: r.name || r.identifier }))}
              hint={t("APIs for which the client can request JWT access tokens.")}
            />
          )}
          {!isDashboard && (
            <>
              <SwitchField
                name="firstParty"
                label={t("First-party")}
                hint={t("Trusted client of your own that skips the consent screen.")}
                disabled={!permissions.isOwner || isStaff}
              />
              <SwitchField name="disabled" label={t("Disabled")} hint={t("The issued tokens stop working immediately.")} />
            </>
          )}
        </>
      )}
    </>
  )
}
