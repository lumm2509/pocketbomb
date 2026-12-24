import { useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { CopyField } from "@/components/common/copy-button"
import { Form, SwitchField, TextField } from "@/components/common/form"
import { Switch } from "@/components/ui/switch"
import { useSettings } from "@/hooks/api/settings"
import type { Collection } from "@/lib/js-sdk"
import { issuerURL } from "@/lib/oauth2"

/** Options for using an external OpenID Connect issuer as the source of the collection tokens and sessions. */
export const ExternalIssuerPanel = ({ collection }: { collection?: Collection }) => {
  const { t } = useTranslation()
  const { control, setValue } = useFormContext<Collection>()
  const { settings } = useSettings()
  const config = useWatch({ control, name: "externalIssuer" }) as { enabled?: boolean; issuer?: string } | undefined

  return (
    <>
      <p className="text-muted-foreground text-pretty">
        {t("Sign in the users with another service, or with your own gateway in front of it. The API rules, roles and relations keep working with the records of this collection.")}
      </p>
      <Form.Field
        control={control}
        name="externalIssuer.enabled"
        render={({ field: { value, onChange, ...field } }) => (
          <Form.Item>
            <div className="flex items-start justify-between gap-4">
              <Form.Label>{t("Enable")}</Form.Label>
              <Form.Control>
                <Switch
                  {...field}
                  checked={!!value}
                  onCheckedChange={(checked) => {
                    onChange(checked)
                    // first setup
                    if (checked && !config?.issuer) {
                      setValue("externalIssuer.createRecords", true, { shouldDirty: true })
                    }
                  }}
                />
              </Form.Control>
            </div>
            <Form.ErrorMessage />
          </Form.Item>
        )}
      />
      {config?.enabled && (
        <Callout>
          {t("The local sign in methods and the hosted pages of this collection are turned off, and its current sessions stop working after saving.")}
        </Callout>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          name="externalIssuer.issuer"
          label={t("Issuer")}
          placeholder="https://auth.example.com"
          hint={t("Exact value of the iss claim of the tokens.")}
        />
        <TextField name="externalIssuer.audience" label={t("Audience")} placeholder="my-app" hint={t("Value that the aud claim must contain.")} />
      </div>
      <TextField
        name="externalIssuer.jwksURL"
        label={t("Public keys URL (JWKS)")}
        optional
        hint={t("Leave it empty to read it from the issuer discovery document.")}
      />
      <SwitchField
        name="externalIssuer.createRecords"
        label={t("Create missing accounts")}
        hint={t("Creates a record the first time that a new user makes a request.")}
      />
      <SwitchField
        name="externalIssuer.linkByEmail"
        label={t("Link existing accounts by email")}
        hint={t("Only for the emails verified by the issuer.")}
      />
      {collection && (
        <div className="space-y-1.5">
          <span className="font-medium">{t("Back-channel logout URL")}</span>
          <CopyField value={`${issuerURL(settings, collection.name)}/backchannel-logout`} />
          <p className="text-muted-foreground text-xs">
            {t("Register it in the issuer to end the sessions right away. Without it the issued tokens work until they expire.")}
          </p>
        </div>
      )}
    </>
  )
}
