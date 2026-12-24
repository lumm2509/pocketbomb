import { X } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { type ComponentProps, type PropsWithChildren, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { RouteModalForm } from "../route-modal-form"
import { RouteModalProvider, useModalReturnPath } from "../route-modal-provider"

type DrawerContentProps = PropsWithChildren<{ className?: string }>

const contentClassName =
  "bg-card animate-in slide-in-from-right-8 fade-in-0 fixed inset-y-2 right-2 z-40 flex w-[calc(100%-1rem)] max-w-xl flex-col overflow-hidden rounded-xl shadow-2xl outline-none"

/** Drawer controlled by a state. */
export const Drawer = ({
  open,
  onOpenChange,
  className,
  children,
}: DrawerContentProps & { open: boolean; onOpenChange: (open: boolean) => void }) => (
  <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="animate-in fade-in-0 fixed inset-0 z-40 bg-black/50" />
      <DialogPrimitive.Content aria-describedby={undefined} className={cn(contentClassName, className)}>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
)

/** Side drawer rendered on its own route (usually to edit a resource). */
const Root = ({ prev = "..", className, children }: DrawerContentProps & { prev?: string }) => {
  const navigate = useNavigate()
  const to = useModalReturnPath(prev)

  return (
    <RouteModalProvider prev={to}>
      <Drawer open onOpenChange={(open) => !open && navigate(to, { replace: true, relative: "route" })} className={className}>
        {children}
      </Drawer>
    </RouteModalProvider>
  )
}

const Header = ({ title, description, children }: { title: ReactNode; description?: ReactNode; children?: ReactNode }) => {
  const { t } = useTranslation()

  return (
    <div className="flex shrink-0 items-center gap-2 border-b px-4 py-3">
      <div className="min-w-0 flex-1">
        <DialogPrimitive.Title className="truncate text-sm font-semibold">{title}</DialogPrimitive.Title>
        {description && <div className="text-muted-foreground truncate text-xs">{description}</div>}
      </div>
      {children}
      <DialogPrimitive.Close asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("Close")}>
          <X />
        </Button>
      </DialogPrimitive.Close>
    </div>
  )
}

const Body = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("min-h-0 flex-1 space-y-4 overflow-y-auto p-4", className)} {...props} />
)

const Footer = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("flex shrink-0 items-center justify-end gap-2 border-t px-4 py-3", className)} {...props} />
)

export const RouteDrawer = Object.assign(Root, { Header, Body, Footer, Close: DialogPrimitive.Close, Form: RouteModalForm })
