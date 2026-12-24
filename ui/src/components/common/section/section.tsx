import type { ComponentProps, ReactNode } from "react"

import { cn } from "@/lib/utils"

/** White card used to group the page content. */
export const Section = ({ className, ...props }: ComponentProps<"section">) => (
  <section className={cn("bg-card text-card-foreground shadow-card overflow-hidden rounded-xl", className)} {...props} />
)

type SectionHeaderProps = {
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  className?: string
}

export const SectionHeader = ({ title, description, children, className }: SectionHeaderProps) => (
  <div className={cn("flex items-start justify-between gap-4 p-4", className)}>
    <div className="min-w-0">
      <h2 className="text-[13px] font-semibold">{title}</h2>
      {description && <div className="text-muted-foreground mt-0.5 text-xs text-pretty">{description}</div>}
    </div>
    {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
  </div>
)

export const SectionBody = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("space-y-4 px-4 pb-4", className)} {...props} />
)

export type SectionRowProps = { title: ReactNode; value?: ReactNode; actions?: ReactNode }

export const SectionRow = ({ title, value, actions }: SectionRowProps) => (
  <div className="grid grid-cols-[minmax(100px,2fr)_3fr_auto] items-center gap-3 border-t px-4 py-2.5 first:border-t-0">
    <div className="text-muted-foreground">{title}</div>
    <div className="min-w-0 break-words">{value ?? "–"}</div>
    {actions && <div>{actions}</div>}
  </div>
)
