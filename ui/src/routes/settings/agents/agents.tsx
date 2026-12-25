import { Bot, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { CopyField } from "@/components/common/copy-button"
import { DateDisplay } from "@/components/common/date-display"
import { EmptyState } from "@/components/common/empty-state"
import { Form, SelectField, TextField } from "@/components/common/form"
import { prompt } from "@/components/common/prompt"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { useAgentTokens, useCreateAgentToken, useDeleteAgentToken } from "@/hooks/api/agent-tokens"
import { sdk } from "@/lib/client"
import { handleFormError, toastError } from "@/lib/form-helpers"
import type { AgentToken } from "@/lib/js-sdk/admin"

import { SecretDialog } from "../oauth2-clients/common/secret-dialog"

const endpoint = () => new URL(sdk.client.buildURL("/api/mcp"), window.location.href).toString()

const claudeCommand = (token: string) => `claude mcp add --transport http pocketbomb ${endpoint()} --header "Authorization: Bearer ${token}"`

const jsonConfig = (token: string) => JSON.stringify({ mcpServers: { pocketbomb: { type: "http", url: endpoint(), headers: { Authorization: `Bearer ${token}` } } } }, null, 2)

/** Tokens with which the AI agents use the MCP server. */
export const Agents = () => {
  const { t } = useTranslation()
  const { data, isPending, error } = useAgentTokens()
  const remove = useDeleteAgentToken()
  const [isCreating, setIsCreating] = useState(false)
  const [token, setToken] = useState("")

  const onDelete = async (item: AgentToken) => {
    const confirmed = await prompt({
      title: t("Revoke {{name}}?", { name: item.name }),
      description: t("The agents that use it lose the access immediately."),
      confirmText: t("Revoke"),
      destructive: true,
    })
    if (confirmed) {
      remove.mutate(item.id, { onSuccess: () => toast.success(t("Token revoked")), onError: toastError })
    }
  }

  return (
    <SingleColumnPage narrow title={t("Agents (MCP)")} icon={Bot}>
      <Section>
        <SectionHeader title={t("Connection")} description={t("Connect Claude Code, Cursor, VS Code or any other client of the Model Context Protocol, so your agents can work with the data and the themes.")} />
        <SectionBody>
          <CopyField value={endpoint()} />
          <p className="text-muted-foreground text-xs">{t("The client must send the token in the Authorization header. The clients that only support OAuth can't connect yet.")}</p>
        </SectionBody>
      </Section>

      <Section>
        <SectionHeader title={t("Tokens")} description={t("An agent never has more access than the person who created its token.")}>
          <Button variant="outline" size="sm" onClick={() => setIsCreating(true)}>
            <Plus /> {t("Create token")}
          </Button>
        </SectionHeader>
        {error && (
          <Callout variant="critical" className="m-4 mt-0">
            {error.message}
          </Callout>
        )}
        {isPending && <Skeleton className="m-4 mt-0 h-16" />}
        {data?.length === 0 && <EmptyState title={t("There are no tokens")} className="border-t py-8" />}
        {data?.map((item) => (
          <div key={item.id} className="flex items-start gap-3 border-t px-4 py-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2 font-medium">
                {item.name}
                {item.expired && <StatusBadge color="critical">{t("Expired")}</StatusBadge>}
              </div>
              <div className="flex flex-wrap gap-1">
                {item.scopes.map((scope) => (
                  <StatusBadge key={scope}>{scope}</StatusBadge>
                ))}
              </div>
              <p className="text-muted-foreground text-xs">
                <code>{item.tokenPrefix}…</code> · {item.staff} ·{" "}
                {item.lastUsedAt ? (
                  <>
                    {t("Last used")} <DateDisplay value={item.lastUsedAt} relative />
                  </>
                ) : (
                  t("Never used")
                )}
                {" · "}
                {item.expiresAt ? (
                  <>
                    {t("Expires")} <DateDisplay value={item.expiresAt} />
                  </>
                ) : (
                  t("Never expires")
                )}
              </p>
            </div>
            <Button variant="ghost" size="icon-sm" aria-label={t("Revoke {{name}}", { name: item.name })} title={t("Revoke")} onClick={() => void onDelete(item)}>
              <Trash2 />
            </Button>
          </div>
        ))}
      </Section>

      {isCreating && (
        <CreateDialog
          onClose={() => setIsCreating(false)}
          onCreated={(value) => {
            setIsCreating(false)
            setToken(value)
          }}
        />
      )}
      {token && (
        <SecretDialog title={t("Agent token")} value={token} onClose={() => setToken("")}>
          <div className="space-y-1.5">
            <p className="font-medium">Claude Code</p>
            <CopyField value={claudeCommand(token)} />
          </div>
          <div className="space-y-1.5">
            <p className="font-medium">{t("Other clients (JSON)")}</p>
            <CopyField value={jsonConfig(token)} />
          </div>
        </SecretDialog>
      )}
    </SingleColumnPage>
  )
}

const CreateDialog = ({ onClose, onCreated }: { onClose: () => void; onCreated: (token: string) => void }) => {
  const { t } = useTranslation()
  const form = useForm({ defaultValues: { name: "", expiresIn: "90" } })
  const [scopes, setScopes] = useState(["records:read", "collections:read", "website:write"])
  const { mutate, isPending } = useCreateAgentToken()

  const groups: { label: string; scopes: { value: string; label: string }[] }[] = [
    { label: t("Records"), scopes: [{ value: "records:read", label: t("Read") }, { value: "records:write", label: t("Create, change and delete") }] },
    { label: t("Collections"), scopes: [{ value: "collections:read", label: t("Read") }, { value: "collections:write", label: t("Create and change") }] },
    {
      label: t("Website"),
      scopes: [
        { value: "website:read", label: t("Read") },
        { value: "website:write", label: t("Create and change drafts") },
        { value: "website:publish", label: t("Publish themes") },
      ],
    },
    { label: t("Logs"), scopes: [{ value: "logs:read", label: t("Read") }] },
  ]

  const onSubmit = form.handleSubmit(({ name, expiresIn }) =>
    mutate({ name, scopes, expiresIn: Number(expiresIn) }, { onSuccess: (result) => onCreated(result.token), onError: (error) => handleFormError(form, error) })
  )

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <Form {...form}>
          <form className="space-y-4" onSubmit={onSubmit}>
            <DialogHeader>
              <DialogTitle>{t("Create token")}</DialogTitle>
              <DialogDescription>{t("Choose only what the agent needs.")}</DialogDescription>
            </DialogHeader>
            <TextField name="name" label={t("Name")} placeholder="Claude Code" required maxLength={100} />
            {groups.map((group) => (
              <fieldset key={group.label} className="space-y-2">
                <legend className="mb-1.5 font-medium">{group.label}</legend>
                {group.scopes.map((scope) => {
                  // the write access includes the read one
                  const isIncluded = scope.value.endsWith(":read") && scopes.includes(scope.value.replace(":read", ":write"))
                  return (
                    <label key={scope.value} className="flex items-center gap-2">
                      <Checkbox
                        checked={isIncluded || scopes.includes(scope.value)}
                        disabled={isIncluded}
                        onCheckedChange={(checked) => setScopes(checked ? [...scopes, scope.value] : scopes.filter((s) => s !== scope.value))}
                      />
                      {scope.label}
                    </label>
                  )
                })}
              </fieldset>
            ))}
            {scopes.includes("website:publish") && <Callout variant="warning">{t("The agent will be able to change the live website without a review.")}</Callout>}
            <SelectField
              name="expiresIn"
              label={t("Expiration")}
              options={[
                { value: "7", label: t("7 days") },
                { value: "30", label: t("30 days") },
                { value: "90", label: t("90 days") },
                { value: "365", label: t("1 year") },
                { value: "0", label: t("Never expires") },
              ]}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={!scopes.length} isLoading={isPending}>
                {t("Create")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
