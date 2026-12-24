import { useMutation } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"

import { CopyField } from "@/components/common/copy-button"
import { JsonView } from "@/components/common/json-view-section"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { backendUrl, sdk } from "@/lib/client"
import { toastError } from "@/lib/form-helpers"
import type { Collection, RecordModel } from "@/lib/js-sdk"

export const ImpersonateDialog = ({ collection, record, onClose }: { collection: Collection; record: RecordModel; onClose: () => void }) => {
  const { t } = useTranslation()
  const { mutate, data, isPending } = useMutation({
    mutationFn: () => sdk.auth.impersonate(collection.name, record.id),
    onError: toastError,
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Impersonate {{name}}", { name: record.email || record.id })}</DialogTitle>
          <DialogDescription>
            {t("Generates a non-renewable access token valid for {{seconds}} seconds. It can be revoked from the sessions of the record.", {
              seconds: collection.authToken?.duration ?? 0,
            })}
          </DialogDescription>
        </DialogHeader>
        {data && (
          <div className="min-w-0 space-y-3">
            <CopyField value={data.access_token} />
            <JsonView data={`curl "${backendUrl}/api/collections/${collection.name}/records/${record.id}" \\\n  -H "Authorization: Bearer TOKEN"`} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("Close")}
          </Button>
          {!data && (
            <Button isLoading={isPending} onClick={() => mutate()}>
              {t("Generate token")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
