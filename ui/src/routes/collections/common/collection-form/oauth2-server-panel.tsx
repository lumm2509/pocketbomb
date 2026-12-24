import { useMutation } from "@tanstack/react-query"
import { Plus, RefreshCw, Trash2 } from "lucide-react"
import { useState } from "react"
import { useFieldArray, useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { CopyField } from "@/components/common/copy-button"
import { DateDisplay } from "@/components/common/date-display"
import { ChipsField, NumberField, SwitchField, TextField } from "@/components/common/form"
import { prompt } from "@/components/common/prompt"
import { StatusBadge } from "@/components/common/status-badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { useSettings } from "@/hooks/api/settings"
import { sdk } from "@/lib/client"
import { SUPERUSERS } from "@/lib/collections"
import { toastError } from "@/lib/form-helpers"
import type { Collection } from "@/lib/js-sdk"
import { BUILTIN_SCOPES, discoveryURL, issuerURL } from "@/lib/oauth2"
import { queryClient } from "@/lib/query-client"

/** Options of the collection as an OAuth2/OpenID Connect issuer. */
export const OAuth2ServerPanel = ({ collection }: { collection?: Collection }) => {
  const { t } = useTranslation()
  const { control, setValue, resetField, formState } = useFormContext<Collection>()
  const { settings } = useSettings()
  const resources = useFieldArray({ control, name: "oauth2Server.resources" as any })
  const keys = (useWatch({ control, name: "oauth2Server.signingKeys" }) ?? []) as { kid: string; alg: string; createdAt: string; active: boolean }[]
  const color = useWatch({ control, name: "oauth2Server.loginPage.primaryColor" })
  const [alg, setAlg] = useState("RS256")
  const errors = formState.errors.oauth2Server as any

  const rotate = useMutation({
    mutationFn: () => sdk.admin.collections.rotateSigningKey(collection!.id, alg),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["collections"] })
      const saved = (await sdk.admin.collections.list()).find((c) => c.id === collection!.id)
      resetField("oauth2Server.signingKeys", { defaultValue: saved?.oauth2Server?.signingKeys ?? [] })
      toast.success(t("New active signing key generated"))
    },
    onError: toastError,
  })

  const updateKeys = (next: typeof keys) => setValue("oauth2Server.signingKeys", next, { shouldDirty: true })

  return (
    <>
      <p className="text-muted-foreground text-pretty">
        {t("The auth collections are OpenID Connect issuers: other apps can sign in the records of this collection with the authorization code + PKCE flow.")}{" "}
        <Link className="text-link hover:underline" to="/settings/oauth2-clients">
          {t("Manage the OAuth2 clients")}
        </Link>
      </p>
      {collection?.name === SUPERUSERS && <Callout>{t("Staff issuer: it signs in the dashboard users.")}</Callout>}
      {collection && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="font-medium">{t("Issuer")}</span>
            <CopyField value={issuerURL(settings, collection.name)} />
          </div>
          <div className="space-y-1.5">
            <span className="font-medium">{t("Discovery")}</span>
            <CopyField value={discoveryURL(settings, collection.name)} />
          </div>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <NumberField name="oauth2Server.sessionDuration" label={t("SSO session")} suffix={t("seconds")} min={0} step={1} hint={t("Default 14 days")} />
        <NumberField
          name="oauth2Server.refreshTokenDuration"
          label={t("Refresh token")}
          suffix={t("seconds")}
          min={0}
          step={1}
          hint={t("Default 30 days")}
        />
        <NumberField name="oauth2Server.codeDuration" label={t("Authorization code")} suffix={t("seconds")} min={0} max={600} step={1} hint={t("Max 600")} />
      </div>
      <SwitchField name="oauth2Server.consentRequired" label={t("Require user consent")} hint={t("First-party apps always skip the consent screen.")} />
      <ChipsField name="oauth2Server.scopes" label={t("Custom scopes")} hint={`${t("Built-in scopes")}: ${BUILTIN_SCOPES.join(", ")}, read_*, write_*`} />

      <div className="space-y-2 border-t pt-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-semibold">{t("Protected resources")}</h4>
          <Button type="button" variant="outline" size="sm" onClick={() => resources.append({ identifier: "", name: "", accessTokenDuration: 300 })}>
            <Plus /> {t("Add resource")}
          </Button>
        </div>
        <p className="text-muted-foreground text-xs">
          {t("Other services that verify the access tokens offline (RFC 8707). Keep their tokens short, a revoked session is cut off when they expire.")}
        </p>
        {resources.fields.map((resource, i) => (
          <div key={resource.id} className="flex items-start gap-2">
            <TextField name={`oauth2Server.resources.${i}.identifier`} placeholder="https://api.example.com" aria-label={t("Identifier")} className="flex-[2]" />
            <TextField name={`oauth2Server.resources.${i}.name`} placeholder={t("Name")} aria-label={t("Name")} className="flex-1" />
            <NumberField name={`oauth2Server.resources.${i}.accessTokenDuration`} aria-label={t("Token duration")} suffix="s" min={0} step={1} className="w-28" />
            <Button type="button" variant="ghost" size="icon" aria-label={t("Remove resource")} onClick={() => resources.remove(i)}>
              <Trash2 />
            </Button>
          </div>
        ))}
        {typeof errors?.resources?.message === "string" && <p className="text-destructive text-xs">{errors.resources.message}</p>}
      </div>

      <div className="space-y-2 border-t pt-4">
        <div className="flex items-center gap-2">
          <h4 className="flex-1 font-semibold">{t("Signing keys")}</h4>
          {collection && (
            <>
              <Select value={alg} onValueChange={setAlg}>
                <SelectTrigger size="sm" className="h-7" aria-label={t("Algorithm")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["RS256", "ES256"].map((v) => (
                    <SelectItem key={v} value={v}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" size="sm" isLoading={rotate.isPending} onClick={() => rotate.mutate()}>
                <RefreshCw /> {t("Rotate key")}
              </Button>
            </>
          )}
        </div>
        <p className="text-muted-foreground text-xs">{t("The latest active key signs the id_tokens. All keys are published to verify the issued ones.")}</p>
        {keys.map((key, i) => (
          <div key={key.kid} className="flex items-center gap-3 rounded-lg border px-3 py-2">
            <code className="min-w-0 flex-1 truncate text-xs">{key.kid}</code>
            <StatusBadge>{key.alg}</StatusBadge>
            <span className="text-muted-foreground text-xs">
              <DateDisplay value={key.createdAt} />
            </span>
            <Switch
              aria-label={t("Active")}
              checked={key.active}
              onCheckedChange={(active) => updateKeys(keys.map((k, j) => (j === i ? { ...k, active } : k)))}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("Remove key")}
              onClick={async () => {
                if (
                  await prompt({
                    title: t("Remove the signing key?"),
                    description: t("The id_tokens signed with it will no longer be verifiable after saving the collection."),
                    confirmText: t("Remove"),
                    destructive: true,
                  })
                ) {
                  updateKeys(keys.filter((_, j) => j !== i))
                }
              }}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        {!keys.length && <p className="text-muted-foreground">{t("A new active key will be generated on save.")}</p>}
        {typeof errors?.signingKeys?.message === "string" && <p className="text-destructive text-xs">{errors.signingKeys.message}</p>}
      </div>

      <div className="space-y-4 border-t pt-4">
        <h4 className="font-semibold">{t("Hosted login page")}</h4>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField name="oauth2Server.loginPage.title" label={t("Title")} placeholder={settings?.meta.appName} optional />
          <TextField name="oauth2Server.loginPage.logoURL" type="url" label={t("Logo URL")} optional />
        </div>
        <label className="flex items-center gap-3">
          <Input
            type="color"
            className="w-14 p-1"
            value={color || settings?.meta.accentColor || "#16161a"}
            onChange={(e) => setValue("oauth2Server.loginPage.primaryColor", e.target.value, { shouldDirty: true })}
          />
          <span className="font-medium">{t("Primary color")}</span>
          {color ? (
            <Button type="button" variant="link" size="sm" onClick={() => setValue("oauth2Server.loginPage.primaryColor", "", { shouldDirty: true })}>
              {t("Reset")}
            </Button>
          ) : (
            <span className="text-muted-foreground text-xs">{t("Defaults to the application accent color.")}</span>
          )}
        </label>
      </div>
    </>
  )
}
