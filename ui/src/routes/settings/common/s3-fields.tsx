import { useMutation } from "@tanstack/react-query"
import { useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { SecretField, SwitchField, TextField } from "@/components/common/form"
import { Button } from "@/components/ui/button"
import { sdk } from "@/lib/client"
import { errorText } from "@/lib/form-helpers"
import type { S3Settings } from "@/lib/js-sdk"

type Props = {
  name: string
  label: string
  hint?: string
  filesystem: "storage" | "backups" | "analytics"
  /** Saved values. */
  saved: S3Settings
}

/** S3 compatible storage options with a connection test. */
export const S3Fields = ({ name, label, hint, filesystem, saved }: Props) => {
  const { t } = useTranslation()
  const { watch, formState } = useFormContext()
  const enabled = watch(`${name}.enabled`)
  const { mutate, isPending, error, isSuccess, reset } = useMutation({ mutationFn: () => sdk.admin.settings.testS3(filesystem) })

  return (
    <div className="space-y-4">
      <SwitchField name={`${name}.enabled`} label={label} hint={hint} />
      {enabled && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField name={`${name}.endpoint`} label={t("Endpoint")} required placeholder="https://s3.example.com" className="sm:col-span-2" />
            <TextField name={`${name}.bucket`} label="Bucket" required />
            <TextField name={`${name}.region`} label={t("Region")} required placeholder="us-east-1" />
            <TextField name={`${name}.accessKey`} label="Access key" required autoComplete="off" />
            <SecretField name={`${name}.secret`} label="Secret" isSet={!!saved.accessKey} required />
          </div>
          <SwitchField name={`${name}.forcePathStyle`} label={t("Force path-style addressing")} hint={t("Use {endpoint}/{bucket} instead of {bucket}.{endpoint}.")} />
          {saved.enabled && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={isPending}
                disabled={formState.isDirty}
                title={formState.isDirty ? t("Save the changes first") : undefined}
                onClick={() => {
                  reset()
                  mutate()
                }}
              >
                {t("Test connection")}
              </Button>
              {isSuccess && <span className="text-success">{t("The connection works")}</span>}
            </div>
          )}
          {error && <Callout variant="critical">{errorText(error)}</Callout>}
        </>
      )}
    </div>
  )
}
