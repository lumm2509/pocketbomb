import { useMutation } from "@tanstack/react-query"
import { AppWindow, Braces, Copy, MailCheck, MailQuestion, ShieldOff, Trash2, UserRoundCog } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useLocation, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"

import { type Action, ActionMenu } from "@/components/common/action-menu"
import { Callout } from "@/components/common/callout"
import { CopyButton } from "@/components/common/copy-button"
import { prompt } from "@/components/common/prompt"
import { SectionRow } from "@/components/common/section"
import { RouteDrawer, useRouteModal } from "@/components/modals"
import { Skeleton } from "@/components/ui/skeleton"
import { useApplicationExtensions } from "@/hooks/api/applications"
import { useCollection } from "@/hooks/api/collections"
import { useDeleteRecords, useRecord } from "@/hooks/api/records"
import { sdk } from "@/lib/client"
import { randomId, recordSummary, SUPERUSERS } from "@/lib/collections"
import { toastError } from "@/lib/form-helpers"
import type { Collection, RecordModel } from "@/lib/js-sdk"
import { AUTH_SESSIONS } from "@/lib/oauth2"
import { cn } from "@/lib/utils"
import { usePermissions } from "@/providers/permissions-provider"

import { FieldValue } from "../common/field-value"
import { RecordForm } from "../common/record-form/record-form"
import { ImpersonateDialog } from "./impersonate-dialog"
import { RecordExternalAuths } from "./record-external-auths"
import { RecordRoles } from "./record-roles"
import { RecordSessions } from "./record-sessions"

export const RecordEdit = () => {
  const { collection: name = "", recordId = "" } = useParams()
  const { collection } = useCollection(name)
  const expand = collection?.fields
    .filter((f) => f.type === "relation")
    .map((f) => f.name)
    .join(",")
  const { data: record, error } = useRecord(collection?.name ?? "", recordId, { expand })

  return (
    <RouteDrawer className="max-w-2xl">
      {error ? (
        <>
          <RouteDrawer.Header title={recordId} />
          <RouteDrawer.Body>
            <Callout variant="critical">{error.message}</Callout>
          </RouteDrawer.Body>
        </>
      ) : collection && record ? (
        <RecordDrawer collection={collection} record={record} />
      ) : (
        <>
          <RouteDrawer.Header title={recordId} />
          <RouteDrawer.Body>
            <Skeleton className="h-64" />
          </RouteDrawer.Body>
        </>
      )}
    </RouteDrawer>
  )
}

type Tab = "record" | "providers" | "sessions" | "roles"

const RecordDrawer = ({ collection, record }: { collection: Collection; record: RecordModel }) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { search } = useLocation()
  const { handleSuccess } = useRouteModal()
  const { collections } = useCollection()
  const permissions = usePermissions()
  const { data: extensions } = useApplicationExtensions()
  const { mutateAsync: deleteRecords } = useDeleteRecords(collection.name)
  const [tab, setTab] = useState<Tab>("record")
  const [isImpersonating, setIsImpersonating] = useState(false)

  const isAuth = collection.type === "auth"
  const isView = collection.type === "view"
  const canUpdate = !isView && permissions.canCollection(collection, "update")
  const canDelete = !isView && permissions.canCollection(collection, "delete")
  const canCreate = !isView && permissions.canCollection(collection, "create")
  const can = (name: string) => permissions.canCollection(collections?.find((c) => c.name === name), "list")

  const send = useMutation({
    mutationFn: ({ action }: { action: "request-verification" | "request-password-reset"; message: string }) =>
      sdk.client.fetch(`/api/collections/${encodeURIComponent(collection.name)}/${action}`, { method: "POST", body: { email: record.email } }),
    onSuccess: (_, { message }) => toast.success(message),
    onError: toastError,
  })

  const duplicate = () => {
    const values = Object.fromEntries(
      collection.fields.filter((f) => !["file", "autodate", "password"].includes(f.type) && !f.primaryKey).map((f) => [f.name, record[f.name]])
    )
    void navigate(`/collections/${collection.name}/create${search}`, { replace: true, state: { values } })
  }

  const resetTokens = async () => {
    if (
      await prompt({
        title: t("Reset all issued tokens?"),
        description: t("The record will be signed out from all its devices."),
        confirmText: t("Reset tokens"),
        destructive: true,
      })
    ) {
      await sdk.admin
        .records(collection.name)
        .update(record.id, { tokenKey: randomId(50) })
        .then(() => toast.success(t("Tokens reset")), toastError)
    }
  }

  const remove = async () => {
    if (await prompt({ title: t("Delete the record?"), description: t("This action can't be undone."), confirmText: t("Delete"), destructive: true })) {
      try {
        await deleteRecords([record.id])
        toast.success(t("Record deleted"))
        handleSuccess()
      } catch (error) {
        toastError(error)
      }
    }
  }

  const appActions: Action[] = (extensions ?? [])
    .filter((e) => e.type === "dashboard.record_action" && [collection.id, collection.name].includes(e.collectionId || e.collection || ""))
    .map((e) => ({
      icon: e.iconURL ? <img src={e.iconURL} alt="" className="size-4 rounded" /> : <AppWindow />,
      label: e.label,
      to: `/apps/${e.applicationHandle}?extension=${encodeURIComponent(e.handle)}&recordId=${encodeURIComponent(record.id)}`,
    }))

  const tabs = [
    { value: "record", label: t("Record"), isVisible: true },
    { value: "providers", label: t("Auth providers"), isVisible: collection.name !== SUPERUSERS && can("_externalAuths") },
    { value: "sessions", label: t("Sessions"), isVisible: can(AUTH_SESSIONS) },
    { value: "roles", label: t("Roles"), isVisible: permissions.can("roles") },
  ].filter((item) => item.isVisible) as { value: Tab; label: string }[]

  return (
    <>
      <RouteDrawer.Header
        title={recordSummary(record, collection, collections)}
        description={
          <span className="flex items-center gap-1">
            {record.id} <CopyButton content={record.id} />
          </span>
        }
      >
        <ActionMenu
          groups={[
            { actions: appActions },
            {
              actions: [
                isAuth && !!record.email && !record.verified && collection.name !== SUPERUSERS && {
                  icon: <MailCheck />,
                  label: t("Send verification email"),
                  onClick: () => send.mutate({ action: "request-verification", message: t("Verification email sent") }),
                },
                isAuth && !!record.email && {
                  icon: <MailQuestion />,
                  label: t("Send password reset email"),
                  onClick: () => send.mutate({ action: "request-password-reset", message: t("Password reset email sent") }),
                },
                isAuth && permissions.isOwner && { icon: <UserRoundCog />, label: t("Impersonate"), onClick: () => setIsImpersonating(true) },
                isAuth && canUpdate && { icon: <ShieldOff />, label: t("Reset issued tokens"), onClick: resetTokens },
              ],
            },
            {
              actions: [
                {
                  icon: <Braces />,
                  label: t("Copy JSON"),
                  onClick: async () => {
                    const { expand: _, ...data } = record
                    await navigator.clipboard.writeText(JSON.stringify(data, null, 2))
                    toast.success(t("Copied"))
                  },
                },
                canCreate && { icon: <Copy />, label: t("Duplicate"), onClick: duplicate },
              ],
            },
            { actions: [canDelete && { icon: <Trash2 />, label: t("Delete"), destructive: true, onClick: remove }] },
          ]}
        />
      </RouteDrawer.Header>
      {isAuth && tabs.length > 1 && (
        <div role="tablist" className="flex gap-1 border-b px-3 py-1.5">
          {tabs.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              className={cn("hover:bg-muted h-7 rounded-lg px-3 font-medium", tab === item.value ? "bg-accent" : "text-muted-foreground")}
              onClick={() => setTab(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      {/* the form stays mounted to keep its changes */}
      <div className={cn("flex min-h-0 flex-1 flex-col", tab !== "record" && "hidden")}>
        {canUpdate ? (
          <RecordForm collection={collection} record={record} onSaved={(_, close) => close && handleSuccess()} />
        ) : (
          <RouteDrawer.Body className="p-0">
            {collection.fields
              .filter((f) => f.type !== "password" && f.name !== "tokenKey")
              .map((field) => (
                <SectionRow key={field.name} title={field.name} value={<FieldValue record={record} field={field} full />} />
              ))}
          </RouteDrawer.Body>
        )}
      </div>
      {tab === "providers" && <RecordExternalAuths collection={collection} record={record} />}
      {tab === "sessions" && (
        <RouteDrawer.Body>
          <RecordSessions collection={collection} record={record} />
        </RouteDrawer.Body>
      )}
      {tab === "roles" && <RecordRoles collection={collection} record={record} />}
      {isImpersonating && <ImpersonateDialog collection={collection} record={record} onClose={() => setIsImpersonating(false)} />}
    </>
  )
}
