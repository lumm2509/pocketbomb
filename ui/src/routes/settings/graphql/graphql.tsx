import { Braces } from "lucide-react"

import { useTranslation } from "react-i18next"

import { NumberField, SwitchField } from "@/components/common/form"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { useSettingsForm } from "@/hooks/use-setting-form"
import type { Settings } from "@/lib/js-sdk"
import { usePermissions } from "@/providers/permissions-provider"

import { SettingsForm, SettingsPage } from "../common/settings-page"
import { SchemaEditor } from "./schema-editor"

export const GraphQLSettings = () => {
  const permissions = usePermissions()

  return (
    <SettingsPage title="GraphQL" icon={Braces}>
      {(settings) => (
        <>
          <GraphQLForm settings={settings} />
          {permissions.can("collections", "write") && <SchemaEditor />}
        </>
      )}
    </SettingsPage>
  )
}

const GraphQLForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation()
  // the stored schema is changed only by the schema editor
  const form = useSettingsForm(settings, ({ graphql: { enabled, maxDepth, maxCost, maxPageSize } }) => ({
    graphql: { enabled, maxDepth, maxCost, maxPageSize },
  }))
  const enabled = form.form.watch("graphql.enabled")

  return (
    <SettingsForm {...form}>
      <Section>
        <SectionHeader title="API" description="/api/graphql" />
        <SectionBody>
          <SwitchField
            name="graphql.enabled"
            label={t("Enable the GraphQL API")}
            hint={t("Read-only API of the collections with a List or View rule. The records are read with the same access checks as the records API.")}
          />
          {enabled && (
            <div className="grid gap-4 sm:grid-cols-3">
              <NumberField name="graphql.maxDepth" label={t("Max depth")} min={1} max={50} step={1} required hint={t("Nested levels of a query.")} />
              <NumberField
                name="graphql.maxCost"
                label={t("Max cost")}
                min={1}
                max={1000000}
                step={1}
                required
                hint={t("Each record costs 1 and the lists multiply the cost of their children.")}
              />
              <NumberField name="graphql.maxPageSize" label={t("Max page size")} min={1} max={500} step={1} required hint={t("Max value of first and last.")} />
            </div>
          )}
        </SectionBody>
      </Section>
    </SettingsForm>
  )
}
