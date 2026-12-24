import { KeyRound, Pencil, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { useFieldArray, useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { SelectField, SwitchField } from "@/components/common/form"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useOAuth2Providers } from "@/hooks/api/collections"
import type { Collection, OAuth2Provider } from "@/lib/js-sdk"

import { OAuth2ProviderDialog } from "./oauth2-provider-dialog"

export const ProviderLogo = ({ provider }: { provider?: OAuth2Provider }) =>
  provider?.logo ? (
    <img src={`data:image/svg+xml;utf8,${encodeURIComponent(provider.logo)}`} alt="" className="size-5 shrink-0" />
  ) : (
    <KeyRound className="text-muted-foreground size-5 shrink-0" />
  )

const excluded = ["id", "email", "emailVisibility", "verified", "tokenKey", "password"]
const regularTypes = ["text", "editor", "url", "email", "json"]

export const OAuth2ProvidersPanel = () => {
  const { t } = useTranslation()
  const { control, formState } = useFormContext<Collection>()
  const { fields: configs, append, remove, update } = useFieldArray({ control, name: "oauth2.providers", keyName: "_key" }) as any
  const fields = useWatch({ control, name: "fields" }) ?? []
  const { data: providers } = useOAuth2Providers()
  const [isPicking, setIsPicking] = useState(false)
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<{ index: number; config: Record<string, any> } | null>(null)
  const find = (name: string) => providers?.find((p) => p.name === name)

  const mapped = [
    { name: "id", label: "OAuth2 id", withFiles: false },
    { name: "name", label: "OAuth2 name", withFiles: false },
    { name: "username", label: "OAuth2 username", withFiles: false },
    { name: "avatarURL", label: "OAuth2 avatar URL", withFiles: true },
  ]
  const fieldOptions = (withFiles: boolean) => [
    { value: "", label: t("Not mapped") },
    ...fields
      .filter((f) => !excluded.includes(f.name) && (regularTypes.includes(f.type) || (withFiles && f.type === "file")))
      .map((f) => ({ value: f.name, label: f.name })),
  ]

  return (
    <>
      <SwitchField name="oauth2.enabled" label={t("Enable")} />
      <div className="grid gap-2 sm:grid-cols-2">
        {configs.map((config: any, index: number) => {
          const error = (formState.errors.oauth2 as any)?.providers?.[index]
          return (
            <div key={config._key} className={`flex items-center gap-2 rounded-lg border p-2 ${error ? "border-destructive" : ""}`}>
              <ProviderLogo provider={find(config.name)} />
              <span className="min-w-0 flex-1 truncate font-medium">{config.displayName || find(config.name)?.displayName || config.name}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("Edit provider")}
                onClick={() => {
                  const { _key, ...value } = config
                  setEditing({ index, config: value })
                }}
              >
                <Pencil />
              </Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("Remove provider")} onClick={() => remove(index)}>
                <Trash2 />
              </Button>
            </div>
          )
        })}
        <Button type="button" variant="outline" className="h-auto min-h-10" onClick={() => setIsPicking(true)}>
          <Plus /> {t("Add provider")}
        </Button>
      </div>
      <div className="space-y-2">
        <h4 className="font-medium">{t("Optional create fields map")}</h4>
        <div className="grid gap-4 sm:grid-cols-2">
          {mapped.map(({ name, label, withFiles }) => (
            <SelectField key={name} name={`oauth2.mappedFields.${name}`} label={label} options={fieldOptions(withFiles)} />
          ))}
        </div>
      </div>
      <Dialog open={isPicking} onOpenChange={setIsPicking}>
        <DialogContent className="max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Add OAuth2 provider")}</DialogTitle>
            <DialogDescription className="sr-only">{t("Add OAuth2 provider")}</DialogDescription>
          </DialogHeader>
          <Input placeholder={t("Search provider")} value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="grid gap-2 sm:grid-cols-2">
            {providers
              ?.filter(
                (p) =>
                  !configs.some((c: any) => c.name === p.name) &&
                  `${p.name} ${p.displayName}`.toLowerCase().includes(search.toLowerCase())
              )
              .map((provider) => (
                <button
                  key={provider.name}
                  type="button"
                  className="hover:bg-muted flex items-center gap-2 rounded-lg border p-2.5 text-left font-medium"
                  onClick={() => {
                    setIsPicking(false)
                    setEditing({ index: configs.length, config: { name: provider.name } })
                  }}
                >
                  <ProviderLogo provider={provider} />
                  <span className="truncate">{provider.displayName}</span>
                </button>
              ))}
          </div>
        </DialogContent>
      </Dialog>
      {editing && (
        <OAuth2ProviderDialog
          provider={find(editing.config.name)}
          config={editing.config}
          errors={(formState.errors.oauth2 as any)?.providers?.[editing.index]}
          onClose={() => setEditing(null)}
          onSave={(config) => {
            if (editing.index < configs.length) {
              update(editing.index, config)
            } else {
              append(config)
            }
            setEditing(null)
          }}
        />
      )}
    </>
  )
}
