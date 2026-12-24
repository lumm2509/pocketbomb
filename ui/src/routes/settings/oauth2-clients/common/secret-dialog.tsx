import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Callout } from "@/components/common/callout"
import { CopyField } from "@/components/common/copy-button"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

type Props = { title: string; value: string; children?: ReactNode; onClose: () => void }

/** Secret shown only once. */
export const SecretDialog = ({ title, value, children, onClose }: Props) => {
  const { t } = useTranslation()

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t("Copy it now, it won't be shown again.")}</DialogDescription>
        </DialogHeader>
        <CopyField value={value} />
        <Callout variant="warning">{t("Store it safely and never expose it in client-side code.")}</Callout>
        {children}
        <DialogFooter>
          <Button onClick={onClose}>{t("I copied it")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
