import { Check, Copy } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export const CopyButton = ({ content, className }: { content: string; className?: string }) => {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    await navigator.clipboard.writeText(content)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className={cn("text-muted-foreground", className)}
      aria-label={t("Copy")}
      onClick={(e) => {
        e.stopPropagation()
        e.preventDefault()
        void copy()
      }}
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  )
}

/** Read-only value with a copy button. */
export const CopyField = ({ value, className }: { value: string; className?: string }) => (
  <div className={cn("bg-muted flex items-center gap-2 rounded-lg border px-3 py-1.5", className)}>
    <code className="min-w-0 flex-1 text-xs break-all">{value}</code>
    <CopyButton content={value} />
  </div>
)
