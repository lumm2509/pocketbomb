import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { useRestoreWebsite, useWebsiteVersions } from "@/hooks/api/website"
import { errorText } from "@/lib/form-helpers"
import type { WebsiteTheme } from "@/lib/js-sdk"

type Props = { theme: WebsiteTheme; readOnly: boolean; onClose: () => void; onRestored: () => void }

/** Previously published versions. */
export const VersionsDialog = ({ theme, readOnly, onClose, onRestored }: Props) => {
  const { t, i18n } = useTranslation()
  const { data, isPending } = useWebsiteVersions(theme.id)
  const restore = useRestoreWebsite(theme.id)
  const format = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" })

  const onRestore = async (id: string) => {
    try {
      await restore.mutateAsync(id)
      toast.success(theme.published ? t("The version was published again.") : t("The version was restored."))
      onRestored()
    } catch (err) {
      toast.error(errorText(err))
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Version history")}</DialogTitle>
          <DialogDescription>{theme.published ? t("Restoring a version publishes it again and discards the unsaved changes.") : t("Restoring a version discards the unsaved changes.")}</DialogDescription>
        </DialogHeader>
        <ul className="max-h-96 divide-y overflow-y-auto">
          {isPending && <Skeleton className="h-24" />}
          {data?.length === 0 && <li className="text-muted-foreground py-6 text-center text-[13px]">{t("Nothing was saved yet.")}</li>}
          {data?.map((version, i) => (
            <li key={version.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1 text-[13px]">
                <p>{format.format(new Date(version.created.replace(" ", "T")))}</p>
                <p className="text-muted-foreground truncate text-xs" title={version.changed.join("\n")}>
                  {version.changed.length ? version.changed.join(", ") : t("Initial version")}
                </p>
              </div>
              {i === 0 ? (
                <Badge variant="secondary">{t("Current")}</Badge>
              ) : (
                <Button variant="outline" size="sm" disabled={readOnly || restore.isPending} onClick={() => void onRestore(version.id)}>
                  {t("Restore")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
