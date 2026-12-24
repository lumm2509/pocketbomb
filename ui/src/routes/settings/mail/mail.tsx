import { AtSign, Send } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { NumberField, SecretField, SelectField, SwitchField, TextField } from "@/components/common/form"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { TestEmailDialog } from "@/components/common/test-email-dialog"
import { Button } from "@/components/ui/button"
import { useSettingsForm } from "@/hooks/use-setting-form"
import type { Settings } from "@/lib/js-sdk"

import { SettingsForm, SettingsPage } from "../common/settings-page"

export const MailSettings = () => {
  const { t } = useTranslation()
  const [isTesting, setIsTesting] = useState(false)

  return (
    <SettingsPage
      title={t("Mail")}
      icon={AtSign}
      actions={
        <Button variant="outline" onClick={() => setIsTesting(true)}>
          <Send /> {t("Send test email")}
        </Button>
      }
    >
      {(settings) => (
        <>
          <MailForm settings={settings} />
          {isTesting && <TestEmailDialog onClose={() => setIsTesting(false)} />}
        </>
      )}
    </SettingsPage>
  )
}

const MailForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation()
  const form = useSettingsForm(settings, ({ meta, smtp }) => ({
    meta: { senderName: meta.senderName, senderAddress: meta.senderAddress },
    smtp: { ...smtp, authMethod: smtp.authMethod || "PLAIN" },
  }))
  const enabled = form.form.watch("smtp.enabled")

  return (
    <SettingsForm {...form}>
      <Section>
        <SectionHeader title={t("Sender")} description={t("The templates are in the options of each auth collection.")} />
        <SectionBody>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField name="meta.senderName" label={t("Name")} required />
            <TextField name="meta.senderAddress" type="email" label="Email" required />
          </div>
        </SectionBody>
      </Section>
      <Section>
        <SectionHeader title={t("Mail server")} />
        <SectionBody>
          <SwitchField
            name="smtp.enabled"
            label={t("Use an SMTP server")}
            hint={t("By default the emails are sent with the sendmail command of the server. An SMTP server is recommended for a better deliverability.")}
          />
          {enabled && (
            <>
              <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
                <TextField name="smtp.host" label={t("Host")} required />
                <NumberField name="smtp.port" label={t("Port")} min={1} step={1} required />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField name="smtp.username" label={t("Username")} optional autoComplete="off" />
                <SecretField name="smtp.password" label={t("Password")} optional isSet={!!settings.smtp.username} />
                <SelectField
                  name="smtp.authMethod"
                  label={t("Authentication")}
                  options={[
                    { value: "PLAIN", label: "PLAIN" },
                    { value: "LOGIN", label: "LOGIN" },
                  ]}
                />
                <TextField name="smtp.localName" label={t("EHLO/HELO domain")} optional placeholder="localhost" />
              </div>
              <SwitchField name="smtp.tls" label={t("Always use TLS")} hint={t("When it's off, StartTLS is used if the server supports it.")} />
            </>
          )}
        </SectionBody>
      </Section>
    </SettingsForm>
  )
}
