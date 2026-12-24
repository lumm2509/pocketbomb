import { Ban, CircleCheck, Plus, RefreshCw, Trash2 } from "lucide-react"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { ActionMenu } from "@/components/common/action-menu"
import { Callout } from "@/components/common/callout"
import { CopyButton } from "@/components/common/copy-button"
import { DateDisplay } from "@/components/common/date-display"
import { ChipsField, Form, SelectField, TextField } from "@/components/common/form"
import { PermissionsEditor } from "@/components/common/permissions-editor"
import { prompt } from "@/components/common/prompt"
import { Section, SectionHeader } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useCollections } from "@/hooks/api/collections"
import { type APIKey, useAPIKeys, useAPIKeysMutation } from "@/hooks/api/oauth2-clients"
import { handleFormError, toastError } from "@/lib/form-helpers"
import type { PermissionsValue, RecordModel } from "@/lib/js-sdk"
import { permissionsSummary } from "@/lib/permissions-value"
import { usePermissions } from "@/providers/permissions-provider"

import { SecretDialog } from "../common/secret-dialog"

type KeyResult = { apiKey: APIKey; token: string }

/** Keys that identify the client (never a person) in the records API. */
export const APIKeysSection = ({ client }: { client: RecordModel }) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { collections } = useCollections()
  const { data, error } = useAPIKeys(client.id)
  const [isCreating, setIsCreating] = useState(false)
  const [token, setToken] = useState<string>()
  const canWrite = permissions.can("oauth2_clients", "write")

  const update = useAPIKeysMutation<{ id: string; disabled: boolean }>(client.id, (api, { id, ...body }) => api.update(id, body))
  const rotate = useAPIKeysMutation<string>(client.id, (api, id) => api.rotateSecret(id))
  const remove = useAPIKeysMutation<string>(client.id, (api, id) => api.delete(id))

  const onResult = ({ apiKey, token }: KeyResult) => {
    // the public keys are always visible
    if (apiKey.kind === "private") {
      setToken(token)
    }
  }

  const onRotate = async (key: APIKey) => {
    const confirmed = await prompt({
      title: t("Rotate {{name}}?", { name: key.name }),
      description: t("The current key stops working immediately."),
      confirmText: t("Rotate"),
      destructive: true,
    })
    if (confirmed) {
      rotate.mutate(key.id, { onSuccess: onResult, onError: toastError })
    }
  }

  const onDelete = async (key: APIKey) => {
    if (await prompt({ title: t("Delete {{name}}?", { name: key.name }), confirmText: t("Delete"), destructive: true })) {
      remove.mutate(key.id, { onSuccess: () => toast.success(t("API key deleted")), onError: toastError })
    }
  }

  return (
    <Section>
      <SectionHeader
        title={t("API keys")}
        description={t("They identify the client in the records API. The public keys can be used in the browser (X-PB-Public-Key) and the private ones only in a server (X-PB-Private-Key and X-PB-Buyer-IP).")}
      >
        {canWrite && (
          <Button variant="outline" size="sm" onClick={() => setIsCreating(true)}>
            <Plus /> {t("Create key")}
          </Button>
        )}
      </SectionHeader>
      {error && (
        <Callout variant="critical" className="m-4 mt-0">
          {error.message}
        </Callout>
      )}
      {data?.map((key) => (
        <div key={key.id} className="flex items-start gap-3 border-t px-4 py-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-medium">
              {key.name}
              <StatusBadge color={key.kind === "private" ? "warning" : "info"}>{key.kind === "private" ? t("Private") : t("Public")}</StatusBadge>
              {(key.disabled || key.expired) && <StatusBadge color="critical">{key.disabled ? t("Disabled") : t("Expired")}</StatusBadge>}
            </div>
            <div className="flex items-center gap-1">
              <code className="text-xs break-all">{key.token || `${key.tokenPrefix}…`}</code>
              {key.token && <CopyButton content={key.token} />}
            </div>
            <div className="text-muted-foreground text-xs">
              {permissionsSummary(key.permissions, collections, { all: t("All collections"), allActions: t("all actions") }).join("; ") || t("No access")}
              {" · "}
              {key.lastUsedAt ? (
                <>
                  {t("Last used")} <DateDisplay value={key.lastUsedAt} />
                </>
              ) : (
                t("Never used")
              )}
            </div>
          </div>
          {canWrite && (
            <ActionMenu
              groups={[
                {
                  actions: [
                    { icon: <RefreshCw />, label: t("Rotate"), onClick: () => onRotate(key) },
                    {
                      icon: key.disabled ? <CircleCheck /> : <Ban />,
                      label: key.disabled ? t("Enable") : t("Disable"),
                      onClick: () => update.mutate({ id: key.id, disabled: !key.disabled }, { onError: toastError }),
                    },
                  ],
                },
                { actions: [{ icon: <Trash2 />, label: t("Delete"), destructive: true, onClick: () => onDelete(key) }] },
              ]}
            />
          )}
        </div>
      ))}
      {isCreating && (
        <CreateKeyDialog
          clientId={client.id}
          onClose={() => setIsCreating(false)}
          onCreated={(result) => {
            setIsCreating(false)
            toast.success(t("API key created"))
            onResult(result)
          }}
        />
      )}
      {token && (
        <SecretDialog title={t("Private API key")} value={token} onClose={() => setToken(undefined)} />
      )}
    </Section>
  )
}

const CreateKeyDialog = ({ clientId, onClose, onCreated }: { clientId: string; onClose: () => void; onCreated: (result: KeyResult) => void }) => {
  const { t } = useTranslation()
  const form = useForm({ defaultValues: { name: "", kind: "public", buyerContext: "required", allowedOrigins: [] as string[] } })
  const [permissions, setPermissions] = useState<PermissionsValue>({ collections: { "*": ["list", "view"] }, system: {} })
  const { mutate, isPending } = useAPIKeysMutation<Record<string, unknown>>(clientId, (api, body) => api.create(body))
  const isPrivate = form.watch("kind") === "private"

  const onSubmit = form.handleSubmit(({ buyerContext, allowedOrigins, ...values }) =>
    mutate(
      {
        ...values,
        buyerContext: isPrivate ? buyerContext : "",
        allowedOrigins: isPrivate ? [] : allowedOrigins,
        permissions: { collections: permissions.collections },
      },
      { onSuccess: onCreated, onError: (error) => handleFormError(form, error) }
    )
  )

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <Form {...form}>
          <form className="space-y-4" onSubmit={onSubmit}>
            <DialogHeader>
              <DialogTitle>{t("Create API key")}</DialogTitle>
              <DialogDescription>{t("The rules of the collections still apply to the requests with the key.")}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField name="name" label={t("Name")} required maxLength={100} />
              <SelectField
                name="kind"
                label={t("Type")}
                options={[
                  { value: "public", label: t("Public (browser)") },
                  { value: "private", label: t("Private (server)") },
                ]}
              />
            </div>
            {isPrivate ? (
              <SelectField
                name="buyerContext"
                label={t("End user")}
                options={[
                  { value: "required", label: t("Required (X-PB-Buyer-IP)") },
                  { value: "none", label: t("None (background jobs)") },
                ]}
              />
            ) : (
              <ChipsField name="allowedOrigins" label={t("Allowed origins")} optional placeholder="https://shop.example.com" hint={t("Any origin by default.")} />
            )}
            <PermissionsEditor ceiling value={permissions} onChange={setPermissions} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("Cancel")}
              </Button>
              <Button type="submit" isLoading={isPending}>
                {t("Create")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
