import { ArrowUpCircle, ExternalLink, KeyRound, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"

import { ActionMenu } from "@/components/common/action-menu"
import { Callout } from "@/components/common/callout"
import { CopyField } from "@/components/common/copy-button"
import { DateDisplay } from "@/components/common/date-display"
import { prompt } from "@/components/common/prompt"
import { Section, SectionBody, SectionHeader, SectionRow } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { TwoColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useApplicationCatalog, useApplicationMutation, useApplications } from "@/hooks/api/applications"
import { useCollections } from "@/hooks/api/collections"
import { sdk } from "@/lib/client"
import { toastError } from "@/lib/form-helpers"
import type { Application, Collection, PermissionsValue } from "@/lib/js-sdk"
import { holdsAll, normalizePermissions, scopesToPermissions } from "@/lib/permissions-value"
import { NoMatch } from "@/routes/no-match/no-match"
import { RecordSessions } from "@/routes/records/record-edit/record-sessions"
import { usePermissions } from "@/providers/permissions-provider"

import { ApplicationIcon } from "../common/application-icon"
import { type ApplicationCredentials, CredentialsDialog } from "../common/credentials-dialog"
import { GrantEditor } from "../common/grant-editor"
import { UpdateDialog } from "./update-dialog"

export const ApplicationDetail = () => {
  const { t } = useTranslation()
  const { handle } = useParams()
  const { data, error } = useApplications()
  const { collections } = useCollections()
  const app = data?.items.find((a) => a.handle === handle)

  if (error) {
    throw error
  }
  if (!data || !collections) {
    return <Skeleton className="h-96" />
  }
  if (!app) {
    return <NoMatch />
  }

  return <Detail key={`${app.id}/${app.installation?.id}/${app.installation?.updated}`} app={app} collections={collections} superuserIPs={data.superuserIPsRestricted} title={t("Apps")} />
}

type DetailProps = { app: Application; collections: Collection[]; superuserIPs: boolean; title: string }

const Detail = ({ app, collections, superuserIPs, title }: DetailProps) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const permissions = usePermissions()
  const { data: catalog } = useApplicationCatalog()
  const [credentials, setCredentials] = useState<ApplicationCredentials>()
  const [isUpdating, setIsUpdating] = useState(false)

  const { installation } = app
  const version = app.versions?.find((v: any) => v.id === installation?.versionRef) ?? app.latestVersion
  const manifest = version?.manifest ?? {}
  const canWrite = permissions.can("applications", "write")
  // an installation can be managed only by a staff member with all of its permissions
  const canManage = canWrite && (!installation || holdsAll(permissions, installation.permissions))
  const update = installation && catalog?.items.find((i) => i.applicationId === app.id && i.updateAvailable)

  const initialGrant = normalizePermissions(installation?.permissions ?? scopesToPermissions(manifest.access?.scopes ?? [], collections))
  const [grant, setGrant] = useState<PermissionsValue>(initialGrant)
  const isGrantDirty = JSON.stringify(grant) !== JSON.stringify(initialGrant)

  const { mutateAsync: run, isPending } = useApplicationMutation((action: () => Promise<any>) => action())
  const api = sdk.admin.applications

  const execute = async (action: () => Promise<any>, message: string) => {
    try {
      const result = await run(action)
      toast.success(message)
      return result ?? true
    } catch (error) {
      toastError(error)
    }
  }

  const onInstall = async () => {
    const result = await execute(() => api.install(app.id, grant), t("App installed"))
    if (result) {
      setCredentials(result)
    }
  }

  const onRotate = async () => {
    const confirmed = await prompt({
      title: t("Rotate the client secret?"),
      description: t("The current secret and the tokens issued with it stop working immediately."),
      confirmText: t("Rotate"),
      destructive: true,
    })
    const result = confirmed && (await execute(() => api.rotateSecret(installation.id), t("Secret rotated")))
    if (result) {
      setCredentials(result)
    }
  }

  const onUninstall = async () => {
    const confirmed = await prompt({
      title: t("Uninstall {{name}}?", { name: app.name }),
      description: t("Its credentials, tokens and webhooks are deleted."),
      confirmText: t("Uninstall"),
      destructive: true,
      verificationText: app.handle,
    })
    if (confirmed) {
      await execute(() => api.uninstall(installation.id), t("App uninstalled"))
    }
  }

  const onDelete = async () => {
    const confirmed = await prompt({
      title: t("Delete {{name}}?", { name: app.name }),
      description: t("All its versions are deleted."),
      confirmText: t("Delete"),
      destructive: true,
    })
    if (confirmed && (await execute(() => api.delete(app.id), t("App deleted")))) {
      void navigate("/applications", { replace: true })
    }
  }

  return (
    <>
      <TwoColumnPage
        title={app.name}
        breadcrumbs={[{ label: title, to: "/applications" }]}
        subtitle={installation && <StatusBadge color={installation.status === "active" ? "success" : "warning"}>{installation.status}</StatusBadge>}
        actions={
          canManage && (
            <>
              <ActionMenu
                groups={[
                  { actions: [installation && { icon: <KeyRound />, label: t("Rotate the client secret"), onClick: onRotate }] },
                  {
                    actions: [
                      installation
                        ? { icon: <Trash2 />, label: t("Uninstall"), destructive: true, onClick: onUninstall }
                        : { icon: <Trash2 />, label: t("Delete"), destructive: true, onClick: onDelete },
                    ],
                  },
                ]}
              />
              {!installation && (
                <Button isLoading={isPending} disabled={!holdsAll(permissions, grant)} onClick={onInstall}>
                  {t("Install")}
                </Button>
              )}
            </>
          )
        }
        sidebar={
          <>
            <Section>
              <SectionHeader title={t("Details")} />
              <SectionRow title={t("Handle")} value={<code className="text-xs">{app.handle}</code>} />
              <SectionRow title={t("Version")} value={installation?.version ?? app.latestVersion?.version} />
              <SectionRow title={t("Source")} value={app.source} />
              {(app.developerName || app.developerURL) && <SectionRow title={t("Developer")} value={<ExternalURL url={app.developerURL} label={app.developerName} />} />}
              {app.applicationURL && <SectionRow title="URL" value={<ExternalURL url={app.applicationURL} />} />}
              {installation && <SectionRow title={t("Installed")} value={<DateDisplay value={installation.created} />} />}
              {installation?.secretRotatedAt && <SectionRow title={t("Secret rotated")} value={<DateDisplay value={installation.secretRotatedAt} />} />}
            </Section>
            <Section>
              <SectionHeader title={t("Versions")} />
              {app.versions?.map((v: any) => (
                <div key={v.id} className="flex items-center justify-between gap-2 border-t px-4 py-2">
                  <div>
                    <span className="font-medium">v{v.version}</span>
                    <div className="text-muted-foreground text-xs" title={v.manifestDigest}>
                      <DateDisplay value={v.created} />
                    </div>
                  </div>
                  {installation?.versionRef === v.id ? (
                    <StatusBadge color="success">{t("Installed")}</StatusBadge>
                  ) : (
                    installation &&
                    canManage && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isPending}
                        onClick={() => execute(() => api.updateInstallation(installation.id, { versionRef: v.id }), t("Version changed"))}
                      >
                        {t("Use")}
                      </Button>
                    )
                  )}
                </div>
              ))}
            </Section>
          </>
        }
      >
        {update && (
          <Callout>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {t("Version {{version}} is available.", { version: update.version })}
              {canManage && (
                <Button size="sm" variant="outline" onClick={() => setIsUpdating(true)}>
                  <ArrowUpCircle /> {t("Review update")}
                </Button>
              )}
            </div>
          </Callout>
        )}
        {superuserIPs && manifest.extensions?.length > 0 && (
          <Callout variant="warning">
            {t("The staff access is restricted by IP. The requests of the app on behalf of the staff are rejected unless the IP of its server is also allowed.")}
          </Callout>
        )}
        {app.description && (
          <Section className="flex items-center gap-4 p-4">
            <ApplicationIcon url={app.iconURL} className="size-14" />
            <p>{app.description}</p>
          </Section>
        )}
        {installation && (
          <Section>
            <SectionHeader title={t("Credentials")} description={t("The app gets its access tokens with the client_credentials grant.")} />
            <SectionBody>
              <div className="space-y-1.5">
                <div className="font-medium">{t("Client ID")}</div>
                <CopyField value={installation.clientId} />
              </div>
              <div className="space-y-1.5">
                <div className="font-medium">{t("Token URL")}</div>
                <CopyField value={installation.tokenURL} />
              </div>
            </SectionBody>
          </Section>
        )}
        <Section>
          <SectionHeader
            title={installation ? t("Permissions") : t("Permissions to grant")}
            description={t("The access tokens of the app are limited to these permissions.")}
          >
            {installation && isGrantDirty && (
              <>
                <Button variant="outline" size="sm" onClick={() => setGrant(initialGrant)}>
                  {t("Discard")}
                </Button>
                <Button
                  size="sm"
                  isLoading={isPending}
                  disabled={!holdsAll(permissions, grant)}
                  onClick={() => execute(() => api.updateInstallation(installation.id, { permissions: grant }), t("Permissions saved"))}
                >
                  {t("Save")}
                </Button>
              </>
            )}
          </SectionHeader>
          <SectionBody>
            {!installation && manifest.access?.scopes?.length > 0 && (
              <p>
                {t("Requested scopes")}: <code className="text-xs">{manifest.access.scopes.join(", ")}</code>
              </p>
            )}
            <GrantEditor value={grant} onChange={setGrant} readOnly={!canManage || isPending} />
          </SectionBody>
        </Section>
        {manifest.extensions?.length > 0 && (
          <Section>
            <SectionHeader title={t("Dashboard extensions")} />
            {manifest.extensions.map((e: any) => (
              <SectionRow
                key={e.handle}
                title={e.label}
                value={e.type === "dashboard.record_action" ? t("Action of the {{collection}} records", { collection: e.collection }) : t("Page")}
                actions={
                  installation &&
                  e.type !== "dashboard.record_action" && (
                    <Link className="text-info hover:underline" to={`/apps/${app.handle}?extension=${encodeURIComponent(e.handle)}`}>
                      {t("Open")}
                    </Link>
                  )
                }
              />
            ))}
          </Section>
        )}
        {manifest.app_proxy && (
          <ProxySection
            manifest={manifest.app_proxy}
            installation={installation}
            canEdit={canManage && !isPending}
            onSave={(values) => execute(() => api.updateInstallation(installation.id, values), t("Path saved"))}
          />
        )}
        {installation?.webhooks?.length > 0 && (
          <Section>
            <SectionHeader title="Webhooks" description={t("They are managed by the manifest of the app.")} />
            {installation.webhooks.map((w: any) => (
              <SectionRow
                key={w.id}
                title={(w.topics ?? []).join(", ")}
                value={w.uri}
                actions={<StatusBadge color={w.active ? "success" : "neutral"}>{w.active ? t("Active") : t("Inactive")}</StatusBadge>}
              />
            ))}
          </Section>
        )}
        {installation && permissions.can("sessions") && (
          <Section>
            <SectionHeader title={t("Sessions")} />
            <SectionBody>
              <RecordSessions collection={{ id: installation.collectionId, name: "_applicationInstallations" }} record={{ id: installation.id }} hideConsents />
            </SectionBody>
          </Section>
        )}
      </TwoColumnPage>
      {credentials && <CredentialsDialog credentials={credentials} onClose={() => setCredentials(undefined)} />}
      {isUpdating && update && <UpdateDialog app={app} entry={update} collections={collections} onClose={() => setIsUpdating(false)} />}
    </>
  )
}

const ExternalURL = ({ url, label }: { url?: string; label?: string }) =>
  url && /^https?:\/\//.test(url) ? (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all hover:underline">
      {label || url} <ExternalLink className="size-3 shrink-0" />
    </a>
  ) : (
    <>{label || url}</>
  )

type ProxyProps = {
  manifest: { url: string; prefix: string; subpath: string }
  installation?: Record<string, any>
  canEdit: boolean
  onSave: (values: { proxyPrefix: string; proxySubpath: string }) => void
}

const ProxySection = ({ manifest, installation, canEdit, onSave }: ProxyProps) => {
  const { t } = useTranslation()
  const [prefix, setPrefix] = useState(installation?.proxyPrefix || manifest.prefix)
  const [subpath, setSubpath] = useState(installation?.proxySubpath || manifest.subpath)
  const isActive = !!installation?.proxySubpath
  const isDirty = isActive && (prefix !== installation?.proxyPrefix || subpath !== installation?.proxySubpath)

  return (
    <Section>
      <SectionHeader
        title={t("App proxy")}
        description={
          <>
            {t("The public requests of this path are signed and forwarded, without the cookies or tokens of the visitors, to")} <code>{manifest.url}</code>
          </>
        }
      />
      <SectionBody>
        {!isActive && <Callout>{t("It isn't active. Grant the App proxy permission to activate it.")}</Callout>}
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            onSave({ proxyPrefix: prefix, proxySubpath: subpath })
          }}
        >
          <Select value={prefix} onValueChange={setPrefix} disabled={!isActive || !canEdit}>
            <SelectTrigger className="w-36" aria-label={t("Prefix")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {["a", "apps", "community", "tools"].map((p) => (
                <SelectItem key={p} value={p}>
                  /{p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          /
          <Input aria-label={t("Subpath")} value={subpath} onChange={(e) => setSubpath(e.target.value)} disabled={!isActive || !canEdit} />
          {isDirty && <Button type="submit">{t("Save")}</Button>}
        </form>
      </SectionBody>
    </Section>
  )
}
