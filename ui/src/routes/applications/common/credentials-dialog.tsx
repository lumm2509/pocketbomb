import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { CopyField } from "@/components/common/copy-button"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

export type ApplicationCredentials = { clientId: string; clientSecret: string; webhookSecret: string; tokenURL: string; notified: boolean }

/** Credentials of an installation (the secrets are returned only once). */
export const CredentialsDialog = ({ credentials, onClose }: { credentials: ApplicationCredentials; onClose: () => void }) => {
  const { t } = useTranslation()
  const { clientId, clientSecret, webhookSecret, tokenURL, notified } = credentials
  const fields = [
    [t("Client ID"), clientId],
    [t("Client secret"), clientSecret],
    [t("Webhooks secret"), webhookSecret],
    [t("Token URL"), tokenURL],
  ].filter(([, value]) => value)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t("Application credentials")}</DialogTitle>
          <DialogDescription>{t("The application exchanges them for access tokens with the client_credentials grant.")}</DialogDescription>
        </DialogHeader>
        {notified ? (
          <Callout>{t("The credentials were delivered directly to the application.")}</Callout>
        ) : (
          <Callout variant="warning">{t("Copy the secrets now, they won't be shown again.")}</Callout>
        )}
        {fields.map(([label, value]) => (
          <div key={label} className="space-y-1.5">
            <div className="font-medium">{label}</div>
            <CopyField value={value} />
          </div>
        ))}
        <DialogFooter>
          <Button onClick={onClose}>{t("Done")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
