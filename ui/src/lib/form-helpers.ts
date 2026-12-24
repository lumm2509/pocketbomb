import type { FieldValues, Path, UseFormReturn } from "react-hook-form"
import { toast } from "sonner"

import { isFetchError } from "@/lib/js-sdk"

const isLeaf = (value: any) => value && typeof value === "object" && typeof value.message === "string"

/**
 * Shows a failed submit in a toast and assigns the server
 * validation errors to the related form fields.
 */
export const handleFormError = <T extends FieldValues>(form: UseFormReturn<T>, error: unknown, prefix = "") => {
  if (isFetchError(error)) {
    if (error.isAbort) {
      return
    }

    const assign = (data: Record<string, any>, path: string) => {
      for (const [key, value] of Object.entries(data)) {
        const name = path ? `${path}.${key}` : key
        if (isLeaf(value)) {
          form.setError(name as Path<T>, { type: "server", message: value.message })
        } else if (value && typeof value === "object") {
          assign(value, name)
        }
      }
    }
    assign(error.data, prefix)
  }

  toast.error(errorText(error))
}

/** Returns a short error message including the first validation error. */
export const errorText = (error: unknown) => {
  if (!isFetchError(error)) {
    return (error as Error)?.message || String(error)
  }

  const find = (data: Record<string, any>, path: string[]): string => {
    for (const [key, value] of Object.entries(data ?? {})) {
      if (isLeaf(value)) {
        return `${[...path, key].join(".")}: ${value.message}`
      }
      if (value && typeof value === "object") {
        const nested = find(value, [...path, key])
        if (nested) {
          return nested
        }
      }
    }
    return ""
  }
  const details = find(error.data, [])

  return details ? `${error.message} (${details})` : error.message
}

export const toastError = (error: unknown) => {
  if (!isFetchError(error) || !error.isAbort) {
    toast.error(errorText(error))
  }
}
