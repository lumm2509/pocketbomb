import { CircleAlert, Info, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

const variants = {
  info: { icon: Info, className: "bg-info-surface text-info" },
  warning: { icon: TriangleAlert, className: "bg-warning-surface text-warning" },
  critical: { icon: CircleAlert, className: "bg-critical-surface text-critical" },
}

type CalloutProps = { variant?: keyof typeof variants; children: ReactNode; className?: string }

export const Callout = ({ variant = "info", children, className }: CalloutProps) => {
  const { icon: Icon, className: variantClassName } = variants[variant]

  return (
    <div className={cn("flex gap-2 rounded-lg px-3 py-2.5", variantClassName, className)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  )
}
