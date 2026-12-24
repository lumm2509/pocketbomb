import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

type EmptyStateProps = {
  icon?: LucideIcon
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  className?: string
}

export const EmptyState = ({ icon: Icon, title, description, children, className }: EmptyStateProps) => (
  <div className={cn("flex flex-col items-center justify-center gap-1 px-6 py-14 text-center", className)}>
    {Icon && (
      <div className="bg-muted text-muted-foreground mb-3 flex size-12 items-center justify-center rounded-full">
        <Icon className="size-5" />
      </div>
    )}
    <p className="font-semibold">{title}</p>
    {description && <p className="text-muted-foreground max-w-md text-pretty">{description}</p>}
    {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
  </div>
)
