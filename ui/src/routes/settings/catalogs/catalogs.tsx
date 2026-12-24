import { LayoutGrid, Plus, Trash2 } from "lucide-react"
import { useFieldArray } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { EmptyState } from "@/components/common/empty-state"
import { TextField } from "@/components/common/form"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { Button } from "@/components/ui/button"
import { useSettingsForm } from "@/hooks/use-setting-form"
import type { Settings } from "@/lib/js-sdk"

import { SettingsForm, SettingsPage } from "../common/settings-page"

export const CatalogsSettings = () => {
  const { t } = useTranslation()

  return (
    <SettingsPage title={t("App catalogs")} icon={LayoutGrid}>
      {(settings) => <CatalogsForm settings={settings} />}
    </SettingsPage>
  )
}

const CatalogsForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation()
  const form = useSettingsForm(settings, ({ applications }) => ({ applications: { catalogs: applications.catalogs ?? [] } }))
  const { fields, append, remove } = useFieldArray({ control: form.form.control, name: "applications.catalogs" })

  const add = (
    <Button type="button" variant="outline" onClick={() => append({ name: "", url: "", publicKey: "" })}>
      <Plus /> {t("Add catalog")}
    </Button>
  )

  return (
    <SettingsForm {...form}>
      {!fields.length && (
        <Section>
          <EmptyState icon={LayoutGrid} title={t("There are no catalogs")} description={t("The catalogs list the apps that can be installed from the dashboard.")}>
            {add}
          </EmptyState>
        </Section>
      )}
      {fields.map((field, i) => (
        <Section key={field.id}>
          <SectionHeader title={form.form.watch(`applications.catalogs.${i}.name`) || t("New catalog")}>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("Remove")} onClick={() => remove(i)}>
              <Trash2 />
            </Button>
          </SectionHeader>
          <SectionBody>
            <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
              <TextField name={`applications.catalogs.${i}.name`} label={t("Name")} required />
              <TextField name={`applications.catalogs.${i}.url`} type="url" label={t("Index URL")} required placeholder="https://apps.example.com/catalog/index.json" />
            </div>
            <TextField
              name={`applications.catalogs.${i}.publicKey`}
              label={t("Public key")}
              optional
              hint={t("Base64 Ed25519 key. If it's set, the index of the catalog must be signed with its private key.")}
            />
          </SectionBody>
        </Section>
      ))}
      {fields.length > 0 && add}
    </SettingsForm>
  )
}
