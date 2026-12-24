import { X } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { type ComponentProps, type PropsWithChildren, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { RouteModalForm } from "../route-modal-form"
import { RouteModalProvider, useModalReturnPath } from "../route-modal-provider"

type RouteFocusModalProps = PropsWithChildren<{ prev?: string }>

/** Full screen modal rendered on its own route (usually to create a resource). */
const Root = ({ prev = "..", children }: RouteFocusModalProps) => {
  const navigate = useNavigate()
  const to = useModalReturnPath(prev)

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && navigate(to, { replace: true, relative: "route" })}>
      <RouteModalProvider prev={to}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="animate-in fade-in-0 fixed inset-0 z-40 bg-black/50" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="bg-background animate-in fade-in-0 slide-in-from-bottom-4 fixed inset-2 z-40 flex flex-col overflow-hidden rounded-xl shadow-2xl outline-none"
          >
            {children}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </RouteModalProvider>
    </DialogPrimitive.Root>
  )
}

const Header = ({ title, children }: { title: ReactNode; children?: ReactNode }) => {
  const { t } = useTranslation()

  return (
    <div className="bg-card flex h-14 shrink-0 items-center gap-3 border-b px-4">
      <DialogPrimitive.Close asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("Close")}>
          <X />
        </Button>
      </DialogPrimitive.Close>
      <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</DialogPrimitive.Title>
      {children}
    </div>
  )
}

const Body = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("min-h-0 flex-1 overflow-y-auto p-4 md:py-8", className)} {...props} />
)

const Footer = ({ className, ...props }: ComponentProps<"div">) => (
  <div className={cn("bg-card flex shrink-0 items-center justify-end gap-2 border-t px-4 py-3", className)} {...props} />
)

export const RouteFocusModal = Object.assign(Root, { Header, Body, Footer, Close: DialogPrimitive.Close, Form: RouteModalForm })
