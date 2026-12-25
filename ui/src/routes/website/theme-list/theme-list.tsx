import { Code, Copy, Download, ExternalLink, Pencil, Plus, Rocket, Store, Trash2, Upload } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { toast } from "sonner"

import { ActionMenu } from "@/components/common/action-menu"
import { Callout } from "@/components/common/callout"
import { DateDisplay } from "@/components/common/date-display"
import { EmptyState } from "@/components/common/empty-state"
import { prompt } from "@/components/common/prompt"
import { Section, SectionHeader } from "@/components/common/section"
import { StatusBadge } from "@/components/common/status-badge"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { useWebsiteMutation, useWebsiteThemes } from "@/hooks/api/website"
import { sdk } from "@/lib/client"
import { downloadFile } from "@/lib/download"
import { errorText } from "@/lib/form-helpers"
import type { WebsiteTheme } from "@/lib/js-sdk"
import { usePermissions } from "@/providers/permissions-provider"

import { usePublishTheme } from "../common/use-publish-theme"
import { ThemeThumbnail } from "./theme-thumbnail"

type NameDialogState = { title: string; name: string; confirmText: string; run: (name: string) => Promise<unknown> } | null

export const ThemeList = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const canWrite = permissions.can("website", "write")
  const isOwner = permissions.check("owner")
  const { data, isPending, error } = useWebsiteThemes()
  const { publish } = usePublishTheme()
  const run = useWebsiteMutation((action: () => Promise<unknown>) => action())
  const importTheme = useWebsiteMutation((file: File) => sdk.admin.website.importTheme(file))
  const [naming, setNaming] = useState<NameDialogState>(null)
  const [importError, setImportError] = useState("")
  const input = useRef<HTMLInputElement>(null)

  const execute = async (action: () => Promise<unknown>, message: string) => {
    try {
      await run.mutateAsync(action)
      toast.success(message)
      return true
    } catch (err) {
      toast.error(errorText(err))
      return false
    }
  }

  const onImport = async (file: File) => {
    setImportError("")
    try {
      const { theme, ignored } = await importTheme.mutateAsync(file)
      toast.success(t("{{name}} was added to the drafts", { name: theme.name }))
      if (ignored?.length) {
        toast.info(t("Files that aren't part of a theme were ignored: {{files}}", { files: ignored.slice(0, 5).join(", ") + (ignored.length > 5 ? "…" : "") }))
      }
    } catch (err) {
      setImportError(errorText(err))
    }
  }

  const onExport = async (theme: WebsiteTheme) => {
    try {
      downloadFile(await sdk.admin.website.exportTheme(theme.id), `${theme.name}.zip`, "application/zip")
    } catch (err) {
      toast.error(errorText(err))
    }
  }

  const onDelete = async (theme: WebsiteTheme) => {
    const confirmed = await prompt({
      title: t("Delete {{name}}?", { name: theme.name }),
      description: t("Its files and version history are deleted. This can't be undone."),
      confirmText: t("Delete"),
      destructive: true,
    })
    if (confirmed) {
      await execute(() => sdk.admin.website.deleteTheme(theme.id), t("The theme was deleted"))
    }
  }

  const create = () =>
    setNaming({
      title: t("New theme"),
      name: "",
      confirmText: t("Create"),
      run: (name) => sdk.admin.website.createTheme(name),
    })

  const actions = (theme: WebsiteTheme) => (
    <ActionMenu
      groups={[
        {
          actions: [
            canWrite && !theme.published && { icon: <Rocket />, label: t("Publish"), onClick: () => void publish(theme) },
            canWrite && {
              icon: <Pencil />,
              label: t("Rename"),
              onClick: () =>
                setNaming({ title: t("Rename theme"), name: theme.name, confirmText: t("Save"), run: (name) => sdk.admin.website.renameTheme(theme.id, name) }),
            },
            canWrite && {
              icon: <Copy />,
              label: t("Duplicate"),
              onClick: () =>
                setNaming({
                  title: t("Duplicate theme"),
                  name: t("Copy of {{name}}", { name: theme.name }).slice(0, 100),
                  confirmText: t("Duplicate"),
                  run: (name) => sdk.admin.website.createTheme(name, theme.id),
                }),
            },
            { icon: <Download />, label: t("Download"), onClick: () => void onExport(theme) },
            isOwner && { icon: <Code />, label: t("Edit code"), to: `/website/themes/${theme.id}/code` },
          ],
        },
        { actions: [isOwner && !theme.published && { icon: <Trash2 />, label: t("Delete"), destructive: true, onClick: () => void onDelete(theme) }] },
      ]}
    />
  )
  const customize = (theme: WebsiteTheme) => (
    <Button asChild variant={theme.published ? "default" : "outline"}>
      <Link to={`/website/themes/${theme.id}`}>{canWrite ? t("Customize") : t("View")}</Link>
    </Button>
  )

  const published = data?.find((theme) => theme.published)
  const drafts = data?.filter((theme) => !theme.published) ?? []

  return (
    <SingleColumnPage
      narrow
      title={t("Themes")}
      icon={Store}
      actions={
        <>
          <Button variant="outline" asChild>
            <a href="/" target="_blank" rel="noopener noreferrer">
              <ExternalLink /> {t("View website")}
            </a>
          </Button>
          {canWrite && (
            <ActionMenu
              groups={[
                {
                  actions: [
                    isOwner && { icon: <Upload />, label: t("Upload a zip file"), onClick: () => input.current?.click() },
                    { icon: <Plus />, label: t("Start from the default theme"), onClick: create },
                  ],
                },
              ]}
            >
              <Button isLoading={importTheme.isPending}>
                <Plus /> {t("Add theme")}
              </Button>
            </ActionMenu>
          )}
          <input
            ref={input}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            aria-label={t("Upload a zip file")}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (file) {
                void onImport(file)
              }
            }}
          />
        </>
      }
    >
      {error && <Callout variant="critical">{error.message}</Callout>}
      {importError && (
        <Callout variant="critical">
          <strong>{t("The theme wasn't added.")}</strong> {importError}
        </Callout>
      )}
      {isPending && <Skeleton className="h-80" />}

      {published && (
        <Section>
          <div className="bg-muted flex items-end justify-center gap-4 px-6 pt-6">
            <ThemeThumbnail theme={published} width={1280} height={720} className="w-full max-w-2xl rounded-t-lg shadow-lg" />
            <ThemeThumbnail theme={published} width={390} height={760} className="hidden w-40 shrink-0 rounded-t-lg shadow-lg sm:block" />
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t p-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-semibold">{published.name}</h2>
                <StatusBadge color="success" dot>
                  {t("Published")}
                </StatusBadge>
              </div>
              <p className="text-muted-foreground text-xs">
                {t("Last saved")} <DateDisplay value={published.updated} relative />
              </p>
            </div>
            {actions(published)}
            {customize(published)}
          </div>
        </Section>
      )}

      {data && (
        <Section>
          <SectionHeader title={t("Drafts")} description={t("Work on other themes without changing the website. Only one can be published.")} />
          {!drafts.length && <EmptyState title={t("There are no drafts")} description={t("Duplicate the published theme to try changes, or add another one.")} className="border-t py-8" />}
          <ul>
            {drafts.map((theme) => (
              <li key={theme.id} className="flex items-center gap-3 border-t px-4 py-3">
                <ThemeThumbnail theme={theme} width={1280} height={800} className="w-24 shrink-0 rounded-md border" />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-medium">{theme.name}</h3>
                  <p className="text-muted-foreground text-xs">
                    {t("Last saved")} <DateDisplay value={theme.updated} relative />
                  </p>
                </div>
                {actions(theme)}
                {customize(theme)}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {naming && (
        <NameDialog
          state={naming}
          isPending={run.isPending}
          onClose={() => setNaming(null)}
          onSubmit={async (name) => {
            if (await execute(() => naming.run(name), t("The theme was saved"))) {
              setNaming(null)
            }
          }}
        />
      )}
    </SingleColumnPage>
  )
}

type NameDialogProps = { state: NonNullable<NameDialogState>; isPending: boolean; onClose: () => void; onSubmit: (name: string) => void }

const NameDialog = ({ state, isPending, onClose, onSubmit }: NameDialogProps) => {
  const { t } = useTranslation()
  const [name, setName] = useState(state.name)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault()
            onSubmit(name.trim())
          }}
        >
          <DialogHeader>
            <DialogTitle>{state.title}</DialogTitle>
            <DialogDescription className="sr-only">{state.title}</DialogDescription>
          </DialogHeader>
          <Input value={name} onChange={(e) => setName(e.target.value)} aria-label={t("Name")} placeholder={t("Name")} maxLength={100} autoFocus required />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={!name.trim()} isLoading={isPending}>
              {state.confirmText}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
