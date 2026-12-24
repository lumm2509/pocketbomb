import { useMutation, useQuery } from "@tanstack/react-query"
import { Archive, Download, Plus, RotateCcw, Trash2, Upload } from "lucide-react"
import { useRef, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { ActionMenu } from "@/components/common/action-menu"
import { Callout } from "@/components/common/callout"
import { DateDisplay } from "@/components/common/date-display"
import { EmptyState } from "@/components/common/empty-state"
import { Form, NumberField, TextField } from "@/components/common/form"
import { prompt } from "@/components/common/prompt"
import { Section, SectionBody, SectionHeader } from "@/components/common/section"
import { DataTable } from "@/components/data-table"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useSettingsForm } from "@/hooks/use-setting-form"
import { sdk } from "@/lib/client"
import { handleFormError, toastError } from "@/lib/form-helpers"
import type { Backup, Settings } from "@/lib/js-sdk"
import { queryClient } from "@/lib/query-client"
import { usePermissions } from "@/providers/permissions-provider"

import { S3Fields } from "../common/s3-fields"
import { SettingsForm, SettingsPage } from "../common/settings-page"

const queryKey = ["backups"]
const refresh = () => queryClient.invalidateQueries({ queryKey })

const formatSize = (bytes: number) => {
  const units = ["B", "KB", "MB", "GB", "TB"]
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(Math.max(1, bytes)) / Math.log(1024)))
  return `${(bytes / 1024 ** exponent).toFixed(exponent ? 1 : 0)} ${units[exponent]}`
}

export const BackupsSettings = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const [isCreating, setIsCreating] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const upload = useMutation({
    mutationFn: (f: File) => sdk.admin.backups.upload(f),
    onSuccess: () => {
      toast.success(t("Backup uploaded"))
      void refresh()
    },
    onError: toastError,
  })

  return (
    <SettingsPage
      title={t("Backups")}
      icon={Archive}
      actions={
        permissions.can("backups", "write") && (
          <>
            <input
              ref={file}
              hidden
              type="file"
              accept="application/zip"
              onChange={async (e) => {
                const selected = e.target.files?.[0]
                e.target.value = ""
                if (
                  selected &&
                  (await prompt({
                    title: t("Upload {{name}}?", { name: selected.name }),
                    description: t("Upload only backups that you trust because restoring them replaces everything."),
                    confirmText: t("Upload"),
                  }))
                ) {
                  upload.mutate(selected)
                }
              }}
            />
            <Button variant="outline" isLoading={upload.isPending} onClick={() => file.current?.click()}>
              <Upload /> {t("Upload")}
            </Button>
            <Button onClick={() => setIsCreating(true)}>
              <Plus /> {t("Create backup")}
            </Button>
          </>
        )
      }
    >
      {(settings) => (
        <>
          <BackupsTable />
          <BackupsForm settings={settings} />
          {isCreating && <CreateDialog appName={settings.meta.appName} onClose={() => setIsCreating(false)} />}
        </>
      )}
    </SettingsPage>
  )
}

const BackupsTable = () => {
  const { t } = useTranslation()
  const { data, isPending, error } = useQuery({ queryKey, queryFn: () => sdk.admin.backups.list() })
  // reload as soon as the server is up again
  const restore = useMutation({
    mutationFn: async (key: string) => {
      await sdk.admin.backups.restore(key)
      await new Promise((resolve) => setTimeout(resolve, 3000))
      for (let i = 0; i < 60; i++) {
        try {
          await sdk.admin.health()
          break
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 1000))
        }
      }
    },
    onSuccess: () => window.location.reload(),
    onError: toastError,
  })

  const onDownload = async ({ key }: Backup) => {
    try {
      const link = document.createElement("a")
      link.href = sdk.admin.backups.downloadURL(key, await sdk.admin.files.token())
      link.download = key
      link.click()
    } catch (err) {
      toastError(err)
    }
  }

  const onRestore = async ({ key }: Backup) => {
    const confirmed = await prompt({
      title: t("Restore {{name}}?", { name: key }),
      description: t("It replaces all the current data and files, and restarts the server. Create a backup of the current data first. The server needs free space for about twice the size of the backup."),
      confirmText: t("Restore"),
      destructive: true,
      verificationText: key,
    })
    if (confirmed) {
      restore.mutate(key)
    }
  }

  const onDelete = async ({ key }: Backup) => {
    if (await prompt({ title: t("Delete {{name}}?", { name: key }), confirmText: t("Delete"), destructive: true })) {
      await sdk.admin.backups.delete(key).then(() => toast.success(t("Backup deleted")), toastError)
      void refresh()
    }
  }

  return (
    <Section>
      {restore.isPending && <Callout className="m-4">{t("Restoring the backup, the page reloads when the server is ready.")}</Callout>}
      <DataTable
        data={data}
        isLoading={isPending}
        error={error}
        getRowId={(b) => b.key}
        emptyState={<EmptyState icon={Archive} title={t("There are no backups yet")} description={t("They contain the whole database and the local files.")} />}
        columns={[
          { id: "key", header: t("Name"), cell: ({ row }) => <span className="font-medium">{row.original.key}</span> },
          { id: "size", header: t("Size"), cell: ({ row }) => formatSize(row.original.size) },
          { id: "modified", header: t("Date"), cell: ({ row }) => <DateDisplay value={row.original.modified} /> },
          {
            id: "actions",
            header: "",
            cell: ({ row: { original } }) => (
              <div className="text-right">
                <ActionMenu
                  groups={[
                    {
                      actions: [
                        { icon: <Download />, label: t("Download"), onClick: () => onDownload(original) },
                        { icon: <RotateCcw />, label: t("Restore"), onClick: () => onRestore(original) },
                      ],
                    },
                    { actions: [{ icon: <Trash2 />, label: t("Delete"), destructive: true, onClick: () => onDelete(original) }] },
                  ]}
                />
              </div>
            ),
          },
        ]}
      />
    </Section>
  )
}

const CreateDialog = ({ appName, onClose }: { appName: string; onClose: () => void }) => {
  const { t } = useTranslation()
  const form = useForm({
    defaultValues: {
      name: `${appName.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "_")}_${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "")}.zip`,
    },
  })
  const { mutate, isPending } = useMutation({
    mutationFn: ({ name }: { name: string }) => sdk.admin.backups.create(name),
    onSuccess: () => {
      toast.success(t("Backup created"))
      void refresh()
      onClose()
    },
    onError: (error) => handleFormError(form, error),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && !isPending && onClose()}>
      <DialogContent>
        <Form {...form}>
          <form className="space-y-4" onSubmit={form.handleSubmit((values) => mutate(values))}>
            <DialogHeader>
              <DialogTitle>{t("Create backup")}</DialogTitle>
              <DialogDescription>{t("The changes are blocked while the backup is generated. The files stored in S3 aren't included.")}</DialogDescription>
            </DialogHeader>
            <TextField name="name" label={t("Name")} pattern="^[a-z0-9_\-]+\.zip$" required hint={t("Lowercase letters, digits, _ and - with the .zip extension.")} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
                {t("Cancel")}
              </Button>
              <Button type="submit" isLoading={isPending}>
                {t("Create")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

const BackupsForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation()
  const form = useSettingsForm(settings, ({ backups }) => ({ backups }))
  const cron = form.form.watch("backups.cron")
  const presets = { "0 0 * * *": t("Every day"), "0 0 * * 0": t("Every Sunday"), "0 0 * * 1,3": t("Mondays and Wednesdays"), "0 0 1 * *": t("First day of the month") }

  return (
    <SettingsForm {...form}>
      <Section>
        <SectionHeader title={t("Automatic backups")} />
        <SectionBody>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField name="backups.cron" label={t("Cron expression")} optional placeholder="0 0 * * *" hint={t("UTC time. Leave it empty to disable the automatic backups.")} />
            {cron && <NumberField name="backups.cronMaxKeep" label={t("Backups to keep")} min={1} step={1} required />}
          </div>
          <div className="flex flex-wrap gap-2">
            {Object.entries(presets).map(([expression, label]) => (
              <Button
                key={expression}
                type="button"
                size="sm"
                variant={cron === expression ? "secondary" : "outline"}
                onClick={() => form.form.setValue("backups.cron", expression, { shouldDirty: true })}
              >
                {label}
              </Button>
            ))}
          </div>
        </SectionBody>
      </Section>
      <Section>
        <SectionHeader title={t("Backups storage")} />
        <SectionBody>
          <S3Fields name="backups.s3" filesystem="backups" saved={settings.backups.s3} label={t("Store the backups in an S3 compatible storage")} />
        </SectionBody>
      </Section>
    </SettingsForm>
  )
}
