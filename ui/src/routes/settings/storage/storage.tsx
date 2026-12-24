import { HardDrive } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { useSettingsForm } from "@/hooks/use-setting-form"
import type { Settings } from "@/lib/js-sdk"

import { S3Fields } from "../common/s3-fields"
import { SettingsForm, SettingsPage } from "../common/settings-page"

export const StorageSettings = () => {
  const { t } = useTranslation()

  return (
    <SettingsPage title={t("Files storage")} icon={HardDrive}>
      {(settings) => <StorageForm settings={settings} />}
    </SettingsPage>
  )
}

const StorageForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation()
  const form = useSettingsForm(settings, ({ s3 }) => ({ s3 }))
  const enabled = form.form.watch("s3.enabled")

  return (
    <SettingsForm {...form}>
      <Section>
        <SectionHeader title={t("Files storage")} description={t("The uploaded files are stored in the local filesystem of the server by default.")} />
        <SectionBody>
          <S3Fields name="s3" filesystem="storage" saved={settings.s3} label={t("Use an S3 compatible storage")} />
          {enabled !== settings.s3.enabled && (
            <Callout variant="warning">
              {t("The existing files aren't moved. Copy them manually to the new storage with a tool such as rclone or aws s3 sync.")}
            </Callout>
          )}
        </SectionBody>
      </Section>
    </SettingsForm>
  )
}
