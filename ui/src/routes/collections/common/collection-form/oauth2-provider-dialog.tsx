import { useMutation } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { ChipsField, Form, NumberField, SecretField, SelectField, SwitchField, TextareaField, TextField } from "@/components/common/form"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { backendUrl, sdk } from "@/lib/client"
import { handleFormError } from "@/lib/form-helpers"
import type { OAuth2Provider } from "@/lib/js-sdk"

import { ProviderLogo } from "./oauth2-providers-panel"

type Config = Record<string, any>
type Props = { provider?: OAuth2Provider; config: Config; errors?: any; onSave: (config: Config) => void; onClose: () => void }

const LARK = ["feishu.cn", "larksuite.com"]

export const OAuth2ProviderDialog = ({ provider, config, errors, onSave, onClose }: Props) => {
  const { t } = useTranslation()
  const isOIDC = config.name.startsWith("oidc")
  const isNew = !config.clientId
  const [isGenerating, setIsGenerating] = useState(false)
  const form = useForm<Config>({
    defaultValues: {
      ...config,
      ...(isOIDC && { displayName: config.displayName ?? "OIDC", pkce: config.pkce ?? true }),
      __source: config.userInfoURL || !config.extra ? "url" : "token",
      __larkDomain: config.authURL?.includes(LARK[1]) ? LARK[1] : LARK[0],
    },
  })
  const source = form.watch("__source")
  const clientSecret = form.watch("clientSecret")

  useEffect(() => {
    for (const [name, error] of Object.entries<any>(errors ?? {})) {
      form.setError(name, { message: error?.message })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const submit = form.handleSubmit(({ __source, __larkDomain, ...values }) => {
    if (isOIDC) {
      // null resets the extra options because an empty object is merged with the stored one
      if (__source === "url") {
        values.extra = null
      } else {
        values.userInfoURL = ""
        values.extra = values.extra ?? {}
      }
    }
    if (config.name === "lark") {
      values.authURL = `https://accounts.${__larkDomain}/open-apis/authen/v1/authorize`
      values.tokenURL = `https://open.${__larkDomain}/open-apis/authen/v2/oauth/token`
      values.userInfoURL = `https://open.${__larkDomain}/open-apis/authen/v1/user_info`
    }
    if (values.clientSecret === undefined) {
      delete values.clientSecret
    }
    onSave(values)
  })

  const isSelfHosted = ["gitlab", "gitea", "mailcow"].includes(config.name)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <Form {...form}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.stopPropagation()
              void submit(e)
            }}
          >
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ProviderLogo provider={provider} /> {provider?.displayName ?? config.name}
              </DialogTitle>
              <DialogDescription>
                {t("Redirect URL")}: <code className="break-all">{backendUrl}/api/oauth2-redirect</code>
              </DialogDescription>
            </DialogHeader>
            <TextField name="clientId" label={t("Client ID")} required autoComplete="off" />
            <SecretField key={String(isGenerating)} name="clientSecret" label={t("Client secret")} isSet={!isNew && clientSecret === undefined} required={isNew} />
            {config.name === "apple" && (
              <Button type="button" variant="outline" size="sm" onClick={() => setIsGenerating(true)}>
                {t("Generate secret")}
              </Button>
            )}
            {isOIDC && <TextField name="displayName" label={t("Display name")} required />}
            {(isOIDC || isSelfHosted || config.name === "microsoft") && (
              <>
                <TextField name="authURL" type="url" label={t("Auth URL")} required={isOIDC || config.name === "mailcow"} />
                <TextField name="tokenURL" type="url" label={t("Token URL")} required={isOIDC || config.name === "mailcow"} />
              </>
            )}
            {isSelfHosted && <TextField name="userInfoURL" type="url" label={t("User info URL")} required={config.name === "mailcow"} />}
            {isOIDC && (
              <>
                <SelectField
                  name="__source"
                  label={t("Fetch user info from")}
                  options={[
                    { value: "url", label: t("User info URL") },
                    { value: "token", label: "ID Token" },
                  ]}
                />
                {source === "url" ? (
                  <TextField name="userInfoURL" type="url" label={t("User info URL")} required />
                ) : (
                  <>
                    <TextField name="extra.jwksURL" type="url" label={t("JWKS verification URL")} optional />
                    <ChipsField name="extra.issuers" label={t("Issuers")} optional />
                  </>
                )}
                <SwitchField name="pkce" label={t("Support PKCE")} />
              </>
            )}
            {config.name === "lark" && (
              <SelectField
                name="__larkDomain"
                label={t("Site")}
                options={[
                  { value: LARK[0], label: "Feishu (China)" },
                  { value: LARK[1], label: "Lark (International)" },
                ]}
              />
            )}
            {config.name === "microsoft" && (
              <SelectField
                name="extra.idTokenEmailClaim"
                label={t("Extract email from")}
                options={[
                  { value: "", label: t("Graph API mail field (default)") },
                  { value: "email", label: t("email id_token claim") },
                  { value: "email_and_xms_edov", label: "email + xms_edov" },
                  { value: "verified_primary_email", label: "verified_primary_email" },
                  { value: "any_verified", label: t("verified_primary_email or email + xms_edov") },
                ]}
              />
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("Cancel")}
              </Button>
              <Button type="submit">{t("Set provider")}</Button>
            </DialogFooter>
          </form>
        </Form>
        {isGenerating && (
          <AppleSecretDialog
            onClose={() => setIsGenerating(false)}
            onGenerate={(secret, clientId) => {
              form.setValue("clientSecret", secret, { shouldDirty: true })
              form.setValue("clientId", form.getValues("clientId") || clientId, { shouldDirty: true })
              setIsGenerating(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

const MAX_DURATION = 15_777_000

const AppleSecretDialog = ({ onGenerate, onClose }: { onGenerate: (secret: string, clientId: string) => void; onClose: () => void }) => {
  const { t } = useTranslation()
  const form = useForm({ defaultValues: { clientId: "", teamId: "", keyId: "", privateKey: "", duration: MAX_DURATION } })
  const { mutate, isPending } = useMutation({
    mutationFn: (values: { clientId: string; teamId: string; keyId: string; privateKey: string; duration: number }) =>
      sdk.admin.settings.generateAppleClientSecret(values),
    onSuccess: ({ secret }) => onGenerate(secret, form.getValues("clientId")),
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
              <DialogTitle>{t("Generate Apple client secret")}</DialogTitle>
              <DialogDescription>{t("The secret must be generated again before it expires.")}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField name="clientId" label={t("Client ID")} required />
              <TextField name="teamId" label={t("Team ID")} required />
              <TextField name="keyId" label={t("Key ID")} required />
              <NumberField name="duration" label={t("Duration")} suffix={t("seconds")} max={MAX_DURATION} min={0} step={1} />
            </div>
            <TextareaField name="privateKey" label={t("Private key")} rows={6} placeholder="-----BEGIN PRIVATE KEY-----" required />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("Cancel")}
              </Button>
              <Button type="submit" isLoading={isPending}>
                {t("Generate secret")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
