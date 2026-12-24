import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { CopyField } from "@/components/common/copy-button"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

export const WebhookSecretDialog = ({ secret, onClose }: { secret: string; onClose: () => void }) => {
  const { t } = useTranslation()

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Signing secret")}</DialogTitle>
          <DialogDescription>{t("Use it to verify the X-PB-Hmac-Sha256 signature of the requests.")}</DialogDescription>
        </DialogHeader>
        <CopyField value={secret} />
        <Callout variant="warning">{t("Store it safely and never expose it in client-side code.")}</Callout>
        <DialogFooter>
          <Button onClick={onClose}>{t("Done")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
