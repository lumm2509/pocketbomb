import { Fingerprint } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { Callout } from "@/components/common/callout"
import { SelectField } from "@/components/common/form"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { SingleColumnPage } from "@/components/layout/pages"
import { Skeleton } from "@/components/ui/skeleton"
import { useCollections } from "@/hooks/api/collections"
import { useSettings } from "@/hooks/api/settings"
import { useSettingsForm } from "@/hooks/use-setting-form"
import { SUPERUSERS } from "@/lib/collections"
import type { Collection, Settings } from "@/lib/js-sdk"
import { discoveryURL, issuerURL } from "@/lib/oauth2"
import { usePermissions } from "@/providers/permissions-provider"

import { LinkRow } from "../common/link-row"
import { SettingsForm } from "../common/settings-page"

export const OAuth2Settings = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { collections } = useCollections()
  const { settings } = useSettings()
  const issuers = collections?.filter((c) => c.type === "auth")

  return (
    <SingleColumnPage narrow title={t("OAuth2 server")} icon={Fingerprint}>
      <p className="text-muted-foreground">
        {t("Every auth collection is an OpenID Connect issuer with its own login pages, sessions and signing keys, configured in the options of the collection.")}
      </p>
      {settings && !settings.meta.appURL && (
        <Callout variant="warning">
          {t("The issuers are based on the app URL.")}{" "}
          <Link to="/settings/general" className="underline">
            {t("Set the app URL")}
          </Link>
        </Callout>
      )}
      {settings && issuers && <DefaultIssuer settings={settings} issuers={issuers} />}
      {!issuers && <Skeleton className="h-64" />}
      {issuers?.map((collection) => (
        <Section key={collection.id}>
          <SectionHeader
            title={
              <span className="flex items-center gap-2">
                {collection.name} {collection.name === SUPERUSERS && <StatusBadge>{t("Staff")}</StatusBadge>}
              </span>
            }
          >
            {permissions.can("oauth2_clients") && (
              <Link className="text-link hover:underline" to={`/settings/oauth2-clients?collection=${collection.id}`}>
                {t("Clients")}
              </Link>
            )}
            {permissions.can("collections", "write") && (
              <Link className="text-link hover:underline" to={`/collections/${collection.name}/schema`}>
                {t("Options")}
              </Link>
            )}
          </SectionHeader>
          <div className="border-t">
            <LinkRow label="Issuer" url={issuerURL(settings, collection.name)} />
            <LinkRow label="Discovery" url={discoveryURL(settings, collection.name)} />
            <LinkRow label="JWKS" url={`${issuerURL(settings, collection.name)}/jwks.json`} />
          </div>
        </Section>
      ))}
    </SingleColumnPage>
  )
}

const DefaultIssuer = ({ settings, issuers }: { settings: Settings; issuers: Collection[] }) => {
  const { t } = useTranslation()
  const form = useSettingsForm(settings, ({ oauth2Server: { defaultCollection } }) => ({
    oauth2Server: { defaultCollection: issuers.find((c) => c.id === defaultCollection || c.name === defaultCollection)?.id ?? "" },
  }))

  return (
    <SettingsForm {...form}>
      <Section>
        <SectionHeader title={t("Default issuer")} description={t("Its metadata is also served in /.well-known/openid-configuration of the app root.")} />
        <SectionBody>
          <SelectField
            name="oauth2Server.defaultCollection"
            className="max-w-sm"
            options={[{ value: "", label: t("None") }, ...issuers.map((c) => ({ value: c.id, label: c.name }))]}
          />
        </SectionBody>
      </Section>
    </SettingsForm>
  )
}
