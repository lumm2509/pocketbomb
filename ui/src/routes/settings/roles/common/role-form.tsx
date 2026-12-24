import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Callout } from "@/components/common/callout"
import { Form, TextField } from "@/components/common/form"
import { PermissionsEditor } from "@/components/common/permissions-editor"
import { RouteDrawer, RouteModalForm, useRouteModal } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { useRoles, useSaveRole } from "@/hooks/api/roles"
import { handleFormError } from "@/lib/form-helpers"
import type { Role } from "@/lib/js-sdk"
import { normalizePermissions } from "@/lib/permissions-value"
import { usePermissions } from "@/providers/permissions-provider"

export const RoleForm = ({ role }: { role?: Role }) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { handleSuccess } = useRouteModal()
  const { resources } = useRoles()
  const { mutateAsync, isPending } = useSaveRole(role?.id)
  const form = useForm({
    defaultValues: { name: role?.name ?? "", description: role?.description ?? "", permissions: normalizePermissions(role?.permissions) },
  })
  const canWrite = permissions.can("roles", "write") && !role?.owner

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await mutateAsync(values)
      toast.success(t("Role saved"))
      handleSuccess()
    } catch (error) {
      handleFormError(form, error)
    }
  })

  return (
    <RouteModalForm form={form}>
      <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <RouteDrawer.Body>
          <fieldset disabled={!canWrite} className="space-y-4">
            <TextField name="name" label={t("Name")} required readOnly={role?.system} />
            <TextField name="description" label={t("Description")} optional />
          </fieldset>
          {role?.owner ? (
            <Callout>{t("The owners have full access to everything.")}</Callout>
          ) : (
            <Form.Field
              control={form.control}
              name="permissions"
              render={({ field: { value, onChange } }) => (
                <Form.Item>
                  <PermissionsEditor value={value} onChange={onChange} resources={resources} readOnly={!canWrite} />
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
          )}
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <RouteDrawer.Close asChild>
            <Button type="button" variant="outline">
              {t("Cancel")}
            </Button>
          </RouteDrawer.Close>
          {canWrite && (
            <Button type="submit" isLoading={isPending}>
              {t("Save")}
            </Button>
          )}
        </RouteDrawer.Footer>
      </form>
    </RouteModalForm>
  )
}
