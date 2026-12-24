import { useMemo, useState } from "react"
import { useForm, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { SelectField, TextField } from "@/components/common/form"
import { prompt } from "@/components/common/prompt"
import { Section, SectionBody } from "@/components/common/section"
import { RouteFocusModal, useRouteModal } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { KeyboundForm } from "@/components/utilities/keybound-form"
import { useCollectionScaffolds, useSaveCollection } from "@/hooks/api/collections"
import { applyScaffold, describeChanges, updateIndex } from "@/lib/collections"
import { handleFormError } from "@/lib/form-helpers"
import type { Collection, CollectionType } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

import { AuthTab } from "./auth-tab"
import { FieldsTab } from "./fields-tab"
import { GraphQLTab } from "./graphql-tab"
import { RulesTab } from "./rules-tab"
import { ViewQueryTab } from "./view-query-tab"

type Tab = "fields" | "query" | "rules" | "auth" | "graphql"

/** Form to create or edit the schema and options of a collection. */
export const CollectionForm = ({ collection, defaultValues }: { collection?: Collection; defaultValues: Collection }) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { data: scaffolds } = useCollectionScaffolds()
  const { mutateAsync, isPending } = useSaveCollection(collection?.id)
  const [tab, setTab] = useState<Tab>()
  const form = useForm<Collection>({ defaultValues, shouldUnregister: false })
  const type = useWatch({ control: form.control, name: "type" })
  const { errors } = form.formState

  const tabs = useMemo(() => {
    const result: { value: Tab; label: string; hasErrors: boolean }[] = [
      type === "view"
        ? { value: "query", label: t("Query"), hasErrors: !!errors.viewQuery || !!errors.fields }
        : { value: "fields", label: t("Fields"), hasErrors: !!errors.fields || !!errors.indexes },
      { value: "rules", label: t("API rules"), hasErrors: Object.keys(errors).some((k) => k.endsWith("Rule")) },
    ]
    if (type === "auth") {
      const names = ["authAlert", "passwordAuth", "oauth2", "otp", "mfa", "externalIssuer", "oauth2Server", "defaultRoles"]
      result.push({
        value: "auth",
        label: t("Authentication"),
        hasErrors: Object.keys(errors).some((k) => names.includes(k) || k.endsWith("Token") || k.endsWith("Template")),
      })
    }
    if (collection) {
      result.push({ value: "graphql", label: "GraphQL", hasErrors: false })
    }
    return result
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, t, collection, form.formState])

  const active = tabs.some((item) => item.value === tab) ? tab : tabs[0].value

  const onSubmit = form.handleSubmit(async (values) => {
    const payload: Collection = {
      ...values,
      indexes: (values.indexes ?? []).map((idx) => updateIndex(idx, () => ({ tableName: values.name }))),
    }
    if (payload.type === "view") {
      // the fields are always generated from the query
      delete (payload as Partial<Collection>).fields
    }

    if (collection) {
      const changes = describeChanges(t, collection, { ...payload, fields: values.fields })
      if (
        changes.length &&
        !(await prompt({
          title: t("Save the collection changes?"),
          description: `${changes.map((c) => `• ${c}`).join("\n")}\n\n${t("The rules, filters and view queries of other collections that use the changed names must be updated manually.")}`,
          confirmText: t("Save changes"),
          destructive: changes.length > 0 && collection.fields.some((f) => !values.fields.some((n) => n.id === f.id)),
        }))
      ) {
        return
      }
    }

    try {
      const saved = await mutateAsync(payload)
      toast.success(collection ? t("{{name}} saved", { name: saved.name }) : t("{{name}} created", { name: saved.name }))
      handleSuccess(`/collections/${saved.name}`)
    } catch (error) {
      handleFormError(form, error)
    }
  })

  const changeType = (next: string) => {
    const scaffold = scaffolds?.[next as CollectionType]
    if (scaffold) {
      form.reset({ ...applyScaffold({ ...form.getValues(), type: next as CollectionType }, scaffold) }, { keepDefaultValues: true })
    }
  }

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <RouteFocusModal.Header title={collection ? t("Edit {{name}}", { name: collection.name }) : t("Create collection")}>
          <Button type="submit" isLoading={isPending} disabled={!!collection && !form.formState.isDirty}>
            {collection ? t("Save changes") : t("Create")}
          </Button>
        </RouteFocusModal.Header>
        <RouteFocusModal.Body>
          <div className="mx-auto max-w-[860px] space-y-4">
            <Section>
              <SectionBody className="grid gap-4 space-y-0 pt-4 sm:grid-cols-[1fr_220px]">
                <TextField
                  name="name"
                  label={t("Name")}
                  placeholder={t("e.g. posts")}
                  autoFocus={!collection}
                  autoComplete="off"
                  disabled={collection?.system}
                />
                <SelectField
                  name="type"
                  label={t("Type")}
                  disabled={!!collection}
                  onValueChange={changeType}
                  options={[
                    { value: "base", label: t("Base collection") },
                    { value: "auth", label: t("Auth collection") },
                    { value: "view", label: t("View collection") },
                  ]}
                />
              </SectionBody>
              <div role="tablist" className="flex gap-1 border-t px-2 py-1.5">
                {tabs.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    role="tab"
                    aria-selected={active === item.value}
                    className={cn(
                      "hover:bg-muted flex h-7 items-center gap-1.5 rounded-lg px-3 font-medium",
                      active === item.value ? "bg-accent" : "text-muted-foreground"
                    )}
                    onClick={() => setTab(item.value)}
                  >
                    {item.label}
                    {item.hasErrors && <span className="bg-destructive size-1.5 rounded-full" aria-label={t("Has errors")} />}
                  </button>
                ))}
              </div>
            </Section>
            {active === "fields" && <FieldsTab collection={collection} />}
            {active === "query" && <ViewQueryTab />}
            {active === "rules" && <RulesTab isSystem={collection?.system} />}
            {active === "auth" && <AuthTab collection={collection} />}
            {active === "graphql" && collection && <GraphQLTab collection={collection} />}
          </div>
        </RouteFocusModal.Body>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}
