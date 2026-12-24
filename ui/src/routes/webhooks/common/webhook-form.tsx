import { useQuery } from "@tanstack/react-query"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { ChipsField, CodeField, ComboboxField, SelectField, SwitchField, TextField } from "@/components/common/form"
import { RouteDrawer, RouteModalForm } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { useCollections } from "@/hooks/api/collections"
import { useSaveWebhook } from "@/hooks/api/webhooks"
import { sdk } from "@/lib/client"
import { filterCompletions } from "@/lib/collections"
import { handleFormError } from "@/lib/form-helpers"
import type { RecordModel } from "@/lib/js-sdk"
import { OAUTH2_CLIENTS } from "@/lib/oauth2"
import { usePermissions } from "@/providers/permissions-provider"

import { splitTopic, useTopics } from "./topics"

type Props = { webhook?: RecordModel; onSaved: (webhook: RecordModel) => void; children?: React.ReactNode }

export const WebhookForm = ({ webhook, onSaved, children }: Props) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { collections } = useCollections()
  const { options, topicCollection, requiredScope } = useTopics()
  const { mutateAsync, isPending } = useSaveWebhook(webhook?.id)
  const { data: clients } = useQuery({
    queryKey: ["webhooks", "clients"],
    queryFn: () => sdk.admin.records(OAUTH2_CLIENTS).listAll({ sort: "name" }),
    enabled: permissions.can("oauth2_clients"),
  })

  const form = useForm({
    defaultValues: {
      name: webhook?.name ?? "",
      active: webhook?.active ?? true,
      uri: webhook?.uri ?? "",
      topics: (webhook?.topics ?? []) as string[],
      filter: webhook?.filter ?? "",
      fields: (webhook?.fields ?? []) as string[],
      client: webhook?.client ?? "",
    },
  })
  const { topics, client: clientId } = form.watch()
  // the subscriptions of the application installations are managed by their manifest
  const isManaged = !!webhook?.applicationInstallationRef

  const topicCollections = [...new Set(topics.map(topicCollection).filter((c) => !!c))]
  const hasWildcard = topics.some((topic) => splitTopic(topic)[0] === "*")
  const filterCollection = topicCollections.length === 1 && !hasWildcard ? topicCollections[0] : undefined
  const onlyCustom = topics.length > 0 && !hasWildcard && !topicCollections.length

  const client = clients?.find((c) => c.id === clientId)
  const scopes: string[] = client?.scopes ?? []
  const missing = client && !scopes.includes("webhooks:*") ? [...new Set(topics.map(requiredScope))].filter((s) => !scopes.includes(s)) : []

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const saved = await mutateAsync({ ...values, uri: values.uri.trim() })
      toast.success(t("Webhook saved"))
      onSaved(saved)
    } catch (error) {
      handleFormError(form, error)
    }
  })

  return (
    <RouteModalForm form={form}>
      <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <RouteDrawer.Body className="space-y-4">
          {isManaged && <Callout>{t("This webhook is managed by the manifest of an application.")}</Callout>}
          {webhook?.disabledReason && <Callout variant="critical">{webhook.disabledReason}</Callout>}
          <fieldset disabled={isManaged || !permissions.can("webhooks", "write")} className="space-y-4">
            <SwitchField name="active" label={t("Active")} />
            <TextField name="name" label={t("Name")} required />
            <TextField name="uri" type="url" label="URL" placeholder="https://example.com/webhooks" required />
            <ComboboxField name="topics" label={t("Topics")} multiple options={options} placeholder={t("Select the events to deliver")} />
            <CodeField
              name="filter"
              label={t("Filter")}
              optional
              language="filter"
              completions={filterCollection ? filterCompletions(filterCollection, collections) : undefined}
              hint={
                onlyCustom
                  ? t("The filter is supported only for collection topics.")
                  : t("Only the events whose record matches the filter are delivered, e.g. status = 'paid' && total > 100")
              }
            />
            <ChipsField
              name="fields"
              label={t("Payload fields")}
              optional
              suggestions={[...new Set(topicCollections.flatMap((c) => c.fields.filter((f) => !f.hidden).map((f) => f.name)))]}
              hint={t("Record fields to include in the payload. All visible fields are sent by default.")}
            />
            {clients && (
              <>
                <SelectField
                  name="client"
                  label={t("OAuth2 client")}
                  optional
                  options={[{ value: "", label: t("None") }, ...clients.map((c) => ({ value: c.id, label: c.name }))]}
                  hint={t("The linked client must have the scopes of the topics.")}
                />
                {missing.length > 0 && (
                  <Callout variant="warning">
                    {t("The client is missing the scopes")}: {missing.join(", ")}
                  </Callout>
                )}
              </>
            )}
          </fieldset>
          {children}
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <RouteDrawer.Close asChild>
            <Button type="button" variant="outline">
              {t("Cancel")}
            </Button>
          </RouteDrawer.Close>
          {!isManaged && permissions.can("webhooks", "write") && (
            <Button type="submit" isLoading={isPending}>
              {t("Save")}
            </Button>
          )}
        </RouteDrawer.Footer>
      </form>
    </RouteModalForm>
  )
}
