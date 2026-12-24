import { Lock, LockOpen } from "lucide-react"
import { type ReactNode, useMemo } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { CodeEditor } from "@/components/common/code-editor"
import { Form } from "@/components/common/form"
import { Button } from "@/components/ui/button"
import { useCollections } from "@/hooks/api/collections"
import { filterCompletions } from "@/lib/collections"

type RuleFieldProps = {
  name: string
  label: string
  hint?: ReactNode
  disabled?: boolean
  superuserText?: string
  /** Whether the rule can be null (superusers only). */
  lockable?: boolean
}

/** API rule: null = only superusers, empty = everyone, otherwise a filter expression. */
export const RuleField = ({ name, label, hint, disabled, superuserText, lockable = true }: RuleFieldProps) => {
  const { t } = useTranslation()
  const { control } = useFormContext()
  const { collections } = useCollections()
  const [fields, type] = useWatch({ control, name: ["fields", "type"] })
  const completions = useMemo(() => filterCompletions({ fields: fields ?? [], type }, collections, true), [fields, type, collections])

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field: { ref: _, ...field } }) => (
        <Form.Item>
          <div className="flex items-center justify-between gap-2">
            <Form.Label>{label}</Form.Label>
            <Button type="button" variant="ghost" size="xs" hidden={!lockable} disabled={disabled} onClick={() => field.onChange(field.value === null ? "" : null)}>
              {field.value === null ? <LockOpen /> : <Lock />}
              {field.value === null ? t("Set a custom rule") : t("Set superusers only")}
            </Button>
          </div>
          <Form.Control>
            {lockable && (field.value === null || field.value === undefined) ? (
              <div className="bg-muted text-muted-foreground flex min-h-8 items-center gap-2 rounded-lg border border-dashed px-3">
                <Lock className="size-3.5" /> {superuserText ?? t("Only superusers can perform this action")}
              </div>
            ) : (
              <CodeEditor {...field} value={field.value ?? ""} language="filter" readOnly={disabled} completions={completions} placeholder={lockable ? t("Leave empty to grant everyone access") : undefined} />
            )}
          </Form.Control>
          {hint && <Form.Hint>{hint}</Form.Hint>}
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )
}
