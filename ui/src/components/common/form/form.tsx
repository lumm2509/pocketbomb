import { Label as LabelPrimitive, Slot } from "radix-ui"
import { type ComponentProps, createContext, type ReactNode, useContext, useId } from "react"
import {
  Controller,
  type ControllerProps,
  type FieldPath,
  type FieldValues,
  FormProvider,
  useFormContext,
  useFormState,
} from "react-hook-form"
import { useTranslation } from "react-i18next"

import { cn } from "@/lib/utils"

const FieldContext = createContext<{ name: string }>({ name: "" })
const ItemContext = createContext<{ id: string }>({ id: "" })

const Field = <T extends FieldValues = FieldValues, N extends FieldPath<T> = FieldPath<T>>(props: ControllerProps<T, N>) => (
  <FieldContext.Provider value={{ name: props.name }}>
    <Controller {...props} />
  </FieldContext.Provider>
)

const useFormField = () => {
  const { name } = useContext(FieldContext)
  const { id } = useContext(ItemContext)
  const { getFieldState } = useFormContext()
  const state = useFormState({ name })

  return { id, name, hintId: `${id}-hint`, errorId: `${id}-error`, ...getFieldState(name, state) }
}

const Item = ({ className, ...props }: ComponentProps<"div">) => {
  const id = useId()

  return (
    <ItemContext.Provider value={{ id }}>
      <div className={cn("min-w-0 space-y-1.5", className)} {...props} />
    </ItemContext.Provider>
  )
}

const Label = ({
  className,
  optional,
  children,
  ...props
}: ComponentProps<typeof LabelPrimitive.Root> & { optional?: boolean }) => {
  const { id } = useFormField()
  const { t } = useTranslation()

  return (
    <LabelPrimitive.Root htmlFor={id} className={cn("block font-medium", className)} {...props}>
      {children}
      {optional && <span className="text-muted-foreground font-normal"> ({t("optional")})</span>}
    </LabelPrimitive.Root>
  )
}

const Control = (props: ComponentProps<typeof Slot.Root>) => {
  const { id, hintId, errorId, error } = useFormField()

  return <Slot.Root id={id} aria-describedby={error ? `${hintId} ${errorId}` : hintId} aria-invalid={!!error} {...props} />
}

const Hint = ({ className, ...props }: ComponentProps<"p">) => {
  const { hintId } = useFormField()

  return <p id={hintId} className={cn("text-muted-foreground text-xs text-pretty", className)} {...props} />
}

/** The first message of the (possibly nested) field errors. */
const errorMessage = (error: any): string => {
  if (!error || typeof error !== "object") {
    return ""
  }
  if (typeof error.message === "string" && error.message) {
    return error.message
  }
  for (const key of Object.keys(error)) {
    if (key !== "ref") {
      const message = errorMessage(error[key])
      if (message) {
        return message
      }
    }
  }
  return ""
}

const ErrorMessage = ({ className, children }: { className?: string; children?: ReactNode }) => {
  const { errorId, error } = useFormField()
  const { t } = useTranslation()
  const message = errorMessage(error)

  if (!message && !children) {
    return null
  }

  return (
    <p id={errorId} role="alert" className={cn("text-destructive text-xs", className)}>
      {message ? t(message) : children}
    </p>
  )
}

export const Form = Object.assign(FormProvider, { Field, Item, Label, Control, Hint, ErrorMessage })
