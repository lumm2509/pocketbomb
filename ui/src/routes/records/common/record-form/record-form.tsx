import { type PropsWithChildren, type ReactNode, useMemo, useRef } from "react"
import { type UseFormReturn, useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Form } from "@/components/common/form"
import { RouteDrawer, RouteModalForm } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { KeyboundForm } from "@/components/utilities/keybound-form"
import { useSaveRecord } from "@/hooks/api/records"
import { handleFormError } from "@/lib/form-helpers"
import type { Collection, RecordModel } from "@/lib/js-sdk"

import { AuthFields } from "./auth-fields"
import { RecordField } from "./record-field"
import { InvalidJSONError, toFormValues, toPayload } from "./values"

type RecordFormProps = {
  collection: Collection
  record?: RecordModel
  /** Initial values of a new record. */
  defaultValues?: Record<string, any>
  onSaved: (record: RecordModel, close: boolean) => void
  /** Rendered inside another form (without the unsaved changes prompt). */
  nested?: boolean
  readOnly?: boolean
  children?: ReactNode
}

const PlainForm = ({ form, children }: PropsWithChildren<{ form: UseFormReturn<any> }>) => <Form {...form}>{children}</Form>

const authFields = ["email", "emailVisibility", "verified", "password", "tokenKey"]

export const RecordForm = ({ collection, record, defaultValues, onSaved, nested, readOnly }: RecordFormProps) => {
  const { t } = useTranslation()
  const initial = useMemo(() => toFormValues(collection, record ?? defaultValues), [collection, record, defaultValues])
  const form = useForm<Record<string, any>>({ defaultValues: initial })
  const { mutateAsync, isPending } = useSaveRecord(collection.name, record?.id)
  const shouldClose = useRef(true)
  const Wrapper = nested ? PlainForm : RouteModalForm
  const isAuth = collection.type === "auth"

  const onSubmit = form.handleSubmit(async (values) => {
    const close = shouldClose.current
    shouldClose.current = true
    try {
      const saved = (await mutateAsync(toPayload(collection, values, record))) as RecordModel
      toast.success(record ? t("Record saved") : t("Record created"))
      form.reset(toFormValues(collection, saved))
      onSaved(saved, close)
    } catch (error) {
      if (error instanceof InvalidJSONError) {
        form.setError(error.field, { message: error.message })
        return
      }
      handleFormError(form, error)
    }
  })

  const fields = collection.fields.filter((f) => f.type !== "autodate" && !(isAuth && authFields.includes(f.name)))
  const isDisabled = isPending || (!!record && !form.formState.isDirty)

  return (
    <Wrapper form={form}>
      <KeyboundForm className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>
        <RouteDrawer.Body>
          <fieldset disabled={readOnly} className="space-y-4">
            {fields
              .filter((f) => f.name === "id")
              .map((field) => (
                <RecordField key={field.name} field={field} collection={collection} record={record} />
              ))}
            {isAuth && <AuthFields collection={collection} isNew={!record} />}
            {fields
              .filter((f) => f.name !== "id")
              .map((field) => (
                <RecordField key={field.name} field={field} collection={collection} record={record} />
              ))}
          </fieldset>
        </RouteDrawer.Body>
        {!readOnly && (
          <RouteDrawer.Footer>
            <Button type="button" variant="ghost" className="mr-auto" disabled={!form.formState.isDirty} onClick={() => form.reset()}>
              {t("Discard changes")}
            </Button>
            {!nested && (
              <Button
                type="submit"
                variant="outline"
                disabled={isDisabled}
                onClick={() => {
                  shouldClose.current = false
                }}
              >
                {t("Save and continue")}
              </Button>
            )}
            <Button type="submit" disabled={isDisabled} isLoading={isPending}>
              {record ? t("Save") : t("Create")}
            </Button>
          </RouteDrawer.Footer>
        )}
      </KeyboundForm>
    </Wrapper>
  )
}
