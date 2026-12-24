import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

export type StatusColor = "neutral" | "success" | "warning" | "critical" | "info"

const colors: Record<StatusColor, string> = {
  neutral: "bg-secondary text-secondary-foreground",
  success: "bg-success-surface text-success",
  warning: "bg-warning-surface text-warning",
  critical: "bg-critical-surface text-critical",
  info: "bg-info-surface text-info",
}

type StatusBadgeProps = { color?: StatusColor; children: ReactNode; className?: string; dot?: boolean }

export const StatusBadge = ({ color = "neutral", children, className, dot }: StatusBadgeProps) => (
  <span
    className={cn(
      "inline-flex max-w-full items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap",
      colors[color],
      className
    )}
  >
    {dot && <span className="size-1.5 rounded-full bg-current" />}
    {children}
  </span>
)
