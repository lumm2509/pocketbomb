import { Send } from "lucide-react"
import type { PropsWithChildren, ReactNode } from "react"
import { useState } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { CodeField, Form, NumberField, SwitchField, TextField } from "@/components/common/form"
import { RuleField } from "@/components/common/rule-field"
import { prompt } from "@/components/common/prompt"
import { Section, SectionHeader } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { Combobox } from "@/components/inputs/combobox"
import { TestEmailDialog } from "@/components/common/test-email-dialog"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { useRoles } from "@/hooks/api/roles"
import { parseIndex, randomId, SUPERUSERS } from "@/lib/collections"
import type { Collection } from "@/lib/js-sdk"
import { usePermissions } from "@/providers/permissions-provider"

import { ExternalIssuerPanel } from "./external-issuer-panel"
import { OAuth2ProvidersPanel } from "./oauth2-providers-panel"
import { OAuth2ServerPanel } from "./oauth2-server-panel"

/** Accordion item with an optional enabled/disabled status. */
const Panel = ({ value, title, status, children }: PropsWithChildren<{ value: string; title: ReactNode; status?: boolean }>) => {
  const { t } = useTranslation()
  const { formState } = useFormContext()
  const hasErrors = value.split(".").reduce<any>((errors, key) => errors?.[key], formState.errors)

  return (
    <AccordionItem value={value} className="border-t last:border-b-0">
      <AccordionTrigger className="px-4 py-3 text-[13px] hover:no-underline">
        <span className="flex flex-1 items-center gap-2">
          {title}
          {hasErrors && <StatusBadge color="critical">{t("Has errors")}</StatusBadge>}
          {status !== undefined && (
            <StatusBadge className="ml-auto" color={status ? "success" : "neutral"}>
              {status ? t("Enabled") : t("Disabled")}
            </StatusBadge>
          )}
        </span>
      </AccordionTrigger>
      <AccordionContent className="space-y-4 px-4 pt-1 text-[13px]">{children}</AccordionContent>
    </AccordionItem>
  )
}

export const AuthTab = ({ collection }: { collection?: Collection }) => {
  const { t } = useTranslation()
  const { control, setValue, getValues } = useFormContext<Collection>()
  const values = useWatch({ control }) as Collection
  const permissions = usePermissions()
  const canReadRoles = permissions.can("roles")
  const { roles } = useRoles(canReadRoles)
  const [isTesting, setIsTesting] = useState(false)
  const isSuperusers = collection?.name === SUPERUSERS

  // only the fields with an unique index can be used to sign in
  const identityFields = [
    ...new Set([
      "email",
      ...(values.indexes ?? []).flatMap((raw) => {
        const index = parseIndex(raw!)
        return index?.unique && index.columns.length === 1 ? [index.columns[0].name] : []
      }),
    ]),
  ].filter((name) => name !== "tokenKey")

  const templates: { name: string; title: string; placeholders: string }[] = [
    { name: "verificationTemplate", title: t("Verification email"), placeholders: "{APP_NAME}, {APP_URL}, {ISSUER_URL}, {RECORD:*}, {TOKEN}" },
    { name: "resetPasswordTemplate", title: t("Password reset email"), placeholders: "{APP_NAME}, {APP_URL}, {ISSUER_URL}, {RECORD:*}, {TOKEN}" },
    { name: "confirmEmailChangeTemplate", title: t("Confirm email change"), placeholders: "{APP_NAME}, {APP_URL}, {ISSUER_URL}, {RECORD:*}, {TOKEN}" },
    { name: "otp.emailTemplate", title: t("One-time password email"), placeholders: "{APP_NAME}, {APP_URL}, {RECORD:*}, {OTP}, {OTP_ID}" },
    { name: "authAlert.emailTemplate", title: t("Login alert email"), placeholders: "{APP_NAME}, {APP_URL}, {RECORD:*}, {ALERT_INFO}" },
  ]

  const tokens = [
    { name: "authToken", label: t("Auth access token") },
    { name: "verificationToken", label: t("Email verification token") },
    { name: "passwordResetToken", label: t("Password reset token") },
    { name: "emailChangeToken", label: t("Email change token") },
    { name: "fileToken", label: t("Protected file access token") },
  ]

  const invalidate = async (name: string, label: string) => {
    if (
      await prompt({
        title: t("Invalidate all issued tokens?"),
        description: t("{{label}}: all the previously issued tokens will stop working after saving the collection.", { label }),
        confirmText: t("Invalidate"),
        destructive: true,
      })
    ) {
      setValue(`${name}.secret`, randomId(50), { shouldDirty: true })
      toast.info(t("Save the collection to invalidate the tokens."))
    }
  }

  return (
    <>
      <Section>
        <SectionHeader title={t("Auth methods")} />
        <Accordion type="multiple">
          {!isSuperusers && !collection?.system && (
            <Panel value="externalIssuer" title={t("External issuer")} status={!!values.externalIssuer?.enabled}>
              <ExternalIssuerPanel collection={collection} />
            </Panel>
          )}
          <Panel value="passwordAuth" title={t("Identity/Password")} status={!!values.passwordAuth?.enabled}>
            <SwitchField name="passwordAuth.enabled" label={t("Enable")} />
            <Form.Field
              control={control}
              name="passwordAuth.identityFields"
              render={({ field: { ref: _, ...field } }) => (
                <Form.Item>
                  <Form.Label>{t("Identity fields")}</Form.Label>
                  <Form.Control>
                    <Combobox
                      multiple
                      value={field.value ?? []}
                      onChange={field.onChange}
                      options={identityFields.map((name) => ({ value: name, label: name }))}
                    />
                  </Form.Control>
                  <Form.Hint>{t("Only the fields with an unique index can be used.")}</Form.Hint>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
          </Panel>
          {!isSuperusers && (
            <Panel value="oauth2" title="OAuth2" status={!!values.oauth2?.enabled}>
              <OAuth2ProvidersPanel />
            </Panel>
          )}
          <Panel value="otp" title={t("One-time password (OTP)")} status={!!values.otp?.enabled}>
            <SwitchField name="otp.enabled" label={t("Enable")} />
            <div className="grid gap-4 sm:grid-cols-2">
              <NumberField name="otp.duration" label={t("Duration")} suffix={t("seconds")} min={0} step={1} />
              <NumberField name="otp.length" label={t("Generated password length")} min={0} step={1} />
            </div>
          </Panel>
          <Panel value="mfa" title={t("Multi-factor authentication (MFA)")} status={!!values.mfa?.enabled}>
            <p className="text-muted-foreground">{t("Requires the user to authenticate with any 2 different auth methods.")}</p>
            <SwitchField name="mfa.enabled" label={t("Enable")} />
            <NumberField name="mfa.duration" label={t("Max time between both authentications")} suffix={t("seconds")} min={0} step={1} />
            <MFARule />
          </Panel>
        </Accordion>
        <div className="border-t p-4">
          <SwitchField name="authAlert.enabled" label={t("Send an email alert for new logins")} />
        </div>
      </Section>
      {!isSuperusers && (
        <Section className="p-4">
          <Form.Field
            control={control}
            name="defaultRoles"
            render={({ field: { ref: _, ...field } }) => (
              <Form.Item>
                <Form.Label>{t("Default roles")}</Form.Label>
                <Form.Control>
                  <Combobox
                    multiple
                    disabled={!canReadRoles}
                    placeholder={t("No default roles (no collection access)")}
                    value={field.value ?? []}
                    onChange={field.onChange}
                    options={(roles ?? []).filter((r) => !r.owner).map((r) => ({ value: r.id, label: r.name }))}
                  />
                </Form.Control>
                <Form.Hint>
                  {t(
                    "Roles of the records without explicit assignments. Each collection action needs a role permission besides the API rules; the built-in Customer role grants all of them."
                  )}
                </Form.Hint>
                <Form.ErrorMessage />
              </Form.Item>
            )}
          />
        </Section>
      )}
      <Section>
        <SectionHeader title={t("Identity provider")} />
        <Accordion type="multiple">
          <Panel value="oauth2Server" title={t("OAuth2 / OIDC provider")}>
            <OAuth2ServerPanel collection={collection} />
          </Panel>
        </Accordion>
      </Section>
      <Section>
        <SectionHeader title={t("Mail templates")}>
          {collection && (
            <Button type="button" variant="outline" size="sm" onClick={() => setIsTesting(true)}>
              <Send /> {t("Send test email")}
            </Button>
          )}
        </SectionHeader>
        <Accordion type="multiple">
          {templates.map(({ name, title, placeholders }) => (
            <Panel key={name} value={name} title={title}>
              <TextField name={`${name}.subject`} label={t("Subject")} />
              <CodeField name={`${name}.body`} label={t("Body (HTML)")} language="html" minHeight="160px" hint={`${t("Placeholders")}: ${placeholders}`} />
            </Panel>
          ))}
        </Accordion>
      </Section>
      <Section>
        <SectionHeader title={t("Tokens")} description={t("Duration of the tokens issued by this collection.")} />
        <div className="space-y-4 px-4 pb-4">
          {tokens
            .filter(({ name }) => getValues(name))
            .map(({ name, label }) => (
              <div key={name} className="flex items-end gap-2">
                <NumberField name={`${name}.duration`} label={label} suffix={t("seconds")} min={0} step={1} className="flex-1" />
                <Button type="button" variant="outline" onClick={() => invalidate(name, label)}>
                  {t("Invalidate")}
                </Button>
              </div>
            ))}
        </div>
      </Section>
      {isTesting && <TestEmailDialog collection={collection?.name} onClose={() => setIsTesting(false)} />}
    </>
  )
}

const MFARule = () => {
  const { t } = useTranslation()

  return (
    <RuleField
      name="mfa.rule"
      label={t("MFA rule")}
      lockable={false}
      hint={t("Optional filter to require MFA only for some accounts, e.g. @request.context = 'oauth2'. Leave it empty to require it for everyone.")}
    />
  )
}
