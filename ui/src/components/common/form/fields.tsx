import { type ComponentProps, type ReactNode } from "react"
import { useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { CodeEditor } from "@/components/common/code-editor"
import { Combobox, type ComboboxOption } from "@/components/inputs/combobox"
import { ChipInput } from "@/components/inputs/chip-input"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

import { Form } from "./form"

type BaseProps = {
  name: string
  label?: ReactNode
  hint?: ReactNode
  optional?: boolean
  className?: string
  disabled?: boolean
}

/** Fields of the most common inputs bound to the current form. */
export const TextField = ({ name, label, hint, optional, className, ...props }: BaseProps & ComponentProps<typeof Input>) => {
  const { control } = useFormContext()

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item className={className}>
          {label && <Form.Label optional={optional}>{label}</Form.Label>}
          <Form.Control>
            <Input {...props} {...field} value={field.value ?? ""} disabled={props.disabled} />
          </Form.Control>
          {hint && <Form.Hint>{hint}</Form.Hint>}
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )
}

type NumberFieldProps = BaseProps & Omit<ComponentProps<typeof Input>, "type"> & { nullable?: boolean; suffix?: ReactNode }

export const NumberField = ({ name, label, hint, optional, className, nullable, suffix, ...props }: NumberFieldProps) => {
  const { control } = useFormContext()

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item className={className}>
          {label && <Form.Label optional={optional}>{label}</Form.Label>}
          <div className="relative">
            <Form.Control>
              <Input
                step="any"
                {...props}
                {...field}
                type="number"
                className={suffix ? "pr-20" : undefined}
                value={field.value ?? ""}
                onChange={(e) => field.onChange(e.target.value === "" ? (nullable ? null : 0) : Number(e.target.value))}
              />
            </Form.Control>
            {suffix && (
              <span className="text-muted-foreground pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs">
                {suffix}
              </span>
            )}
          </div>
          {hint && <Form.Hint>{hint}</Form.Hint>}
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )
}

export const TextareaField = ({ name, label, hint, optional, className, ...props }: BaseProps & ComponentProps<typeof Textarea>) => {
  const { control } = useFormContext()

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item className={className}>
          {label && <Form.Label optional={optional}>{label}</Form.Label>}
          <Form.Control>
            <Textarea {...props} {...field} value={field.value ?? ""} />
          </Form.Control>
          {hint && <Form.Hint>{hint}</Form.Hint>}
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )
}

export type Option = { value: string; label: ReactNode; disabled?: boolean }

// the select items can't have an empty value
const EMPTY = "__empty__"

type SelectFieldProps = BaseProps & { options: Option[]; placeholder?: string; onValueChange?: (value: string) => void }

export const SelectField = ({ name, label, hint, optional, className, options, placeholder, disabled, onValueChange }: SelectFieldProps) => {
  const { control } = useFormContext()

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field: { onChange, value, ref, ...field } }) => (
        <Form.Item className={className}>
          {label && <Form.Label optional={optional}>{label}</Form.Label>}
          <Select
            {...field}
            disabled={disabled}
            value={value === "" && options.some((o) => o.value === "") ? EMPTY : String(value ?? "")}
            onValueChange={(v) => {
              const next = v === EMPTY ? "" : v
              onChange(next)
              onValueChange?.(next)
            }}
          >
            <Form.Control>
              <SelectTrigger ref={ref} className="w-full">
                <SelectValue placeholder={placeholder} />
              </SelectTrigger>
            </Form.Control>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value || EMPTY} disabled={option.disabled}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {hint && <Form.Hint>{hint}</Form.Hint>}
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )
}

export const SwitchField = ({ name, label, hint, className, disabled }: BaseProps) => {
  const { control } = useFormContext()

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field: { value, onChange, ...field } }) => (
        <Form.Item className={className}>
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-0.5">
              <Form.Label>{label}</Form.Label>
              {hint && <Form.Hint>{hint}</Form.Hint>}
            </div>
            <Form.Control>
              <Switch {...field} checked={!!value} onCheckedChange={onChange} disabled={disabled} />
            </Form.Control>
          </div>
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )
}

export const CheckboxField = ({ name, label, hint, className, disabled }: BaseProps) => {
  const { control } = useFormContext()

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field: { value, onChange, ...field } }) => (
        <Form.Item className={className}>
          <div className="flex items-start gap-2">
            <Form.Control>
              <Checkbox {...field} className="mt-0.5" checked={!!value} onCheckedChange={onChange} disabled={disabled} />
            </Form.Control>
            <div className="space-y-0.5">
              <Form.Label className="font-normal">{label}</Form.Label>
              {hint && <Form.Hint>{hint}</Form.Hint>}
            </div>
          </div>
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )
}

/** List of strings. */
export const ChipsField = ({ name, label, hint, optional, className, placeholder, disabled, suggestions }: BaseProps & { placeholder?: string; suggestions?: string[] }) => {
  const { control } = useFormContext()

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field: { ref: _, ...field } }) => (
        <Form.Item className={className}>
          {label && <Form.Label optional={optional}>{label}</Form.Label>}
          <Form.Control>
            <ChipInput {...field} value={field.value ?? []} placeholder={placeholder} disabled={disabled} suggestions={suggestions} />
          </Form.Control>
          {hint && <Form.Hint>{hint}</Form.Hint>}
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )
}

type ComboboxFieldProps = BaseProps & { options: ComboboxOption[]; placeholder?: string; multiple?: boolean }

/** Searchable select of one or multiple values. */
export const ComboboxField = ({ name, label, hint, optional, className, ...props }: ComboboxFieldProps) => {
  const { control } = useFormContext()

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field: { value, onChange } }) => (
        <Form.Item className={className}>
          {label && <Form.Label optional={optional}>{label}</Form.Label>}
          <Form.Control>
            {props.multiple ? (
              <Combobox {...props} multiple value={value ?? []} onChange={onChange} />
            ) : (
              <Combobox {...props} multiple={false} value={value ?? ""} onChange={onChange} />
            )}
          </Form.Control>
          {hint && <Form.Hint>{hint}</Form.Hint>}
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )
}

export const CodeField = ({ name, label, hint, optional, className, ...props }: BaseProps & Partial<ComponentProps<typeof CodeEditor>>) => {
  const { control } = useFormContext()

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field: { ref: _, ...field } }) => (
        <Form.Item className={className}>
          {label && <Form.Label optional={optional}>{label}</Form.Label>}
          <Form.Control>
            <CodeEditor {...props} {...field} value={field.value ?? ""} />
          </Form.Control>
          {hint && <Form.Hint>{hint}</Form.Hint>}
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )
}

/**
 * Write-only secret: the stored value is never returned by the API so it is
 * shown as masked until it is replaced (undefined = unchanged).
 */
export const SecretField = ({ name, label, hint, optional, className, isSet, ...props }: BaseProps & ComponentProps<typeof Input> & { isSet: boolean }) => {
  const { t } = useTranslation()
  const { control } = useFormContext()

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => {
        const isMasked = isSet && field.value === undefined

        return (
          <Form.Item className={className}>
            {label && <Form.Label optional={optional}>{label}</Form.Label>}
            <div className="flex gap-2">
              <Form.Control>
                {isMasked ? (
                  <Input disabled value="••••••••••••" readOnly />
                ) : (
                  <Input autoComplete="new-password" {...props} {...field} type="password" value={field.value ?? ""} />
                )}
              </Form.Control>
              {isSet && !props.disabled && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => field.onChange(isMasked ? "" : undefined)}
                >
                  {isMasked ? t("Replace") : t("Cancel")}
                </Button>
              )}
            </div>
            {hint && <Form.Hint>{hint}</Form.Hint>}
            <Form.ErrorMessage />
          </Form.Item>
        )
      }}
    />
  )
}
