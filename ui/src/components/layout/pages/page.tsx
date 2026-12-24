import type { LucideIcon } from "lucide-react"
import { ChevronRight } from "lucide-react"
import type { PropsWithChildren, ReactNode } from "react"
import { Link, Outlet } from "react-router-dom"

import { useDocumentTitle } from "@/hooks/use-document-title"
import { cn } from "@/lib/utils"

export type PageProps = PropsWithChildren<{
  title: string
  icon?: LucideIcon
  /** Small text or badges after the title. */
  subtitle?: ReactNode
  breadcrumbs?: { label: string; to: string }[]
  actions?: ReactNode
  /** Limit the page width (for forms and details). */
  narrow?: boolean
  className?: string
}>

/** Page with title, actions and an outlet for the modals of the child routes. */
export const Page = ({ title, icon: Icon, subtitle, breadcrumbs, actions, narrow, className, children }: PageProps) => {
  useDocumentTitle(title)

  return (
    <div className={cn("mx-auto w-full", narrow && "max-w-[1000px]")}>
      <header className="mb-4 flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {Icon && <Icon className="size-[18px] shrink-0" />}
          {breadcrumbs?.map((crumb) => (
            <span key={crumb.to} className="flex items-center gap-1.5">
              <Link to={crumb.to} className="text-muted-foreground hover:text-foreground text-base font-semibold">
                {crumb.label}
              </Link>
              <ChevronRight className="text-muted-foreground size-3.5" />
            </span>
          ))}
          <h1 className="min-w-0 truncate text-lg font-semibold">{title}</h1>
          {subtitle && <div className="text-muted-foreground flex items-center gap-2">{subtitle}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className={cn("space-y-4", className)}>{children}</div>
      <Outlet />
    </div>
  )
}
