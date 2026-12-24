import { Menu, Search } from "lucide-react"
import type { PropsWithChildren, ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link, useNavigation } from "react-router-dom"

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { useSettings } from "@/hooks/api/settings"
import { cn } from "@/lib/utils"
import { useSearch } from "@/providers/search-provider"
import { useSidebar } from "@/providers/sidebar-provider"

import { UserMenu } from "../user-menu"

const isMac = /mac|iphone|ipad/i.test(navigator.userAgent)

/** Top bar, optional sidebar and scrollable content. */
export const Shell = ({ sidebar, children }: PropsWithChildren<{ sidebar?: ReactNode }>) => {
  const { t } = useTranslation()
  const { mobile, setMobile } = useSidebar()
  const { setOpen } = useSearch()
  const { settings } = useSettings()
  const navigation = useNavigation()

  return (
    <div className="bg-topbar flex h-full flex-col">
      <header className="grid h-14 shrink-0 grid-cols-[auto_1fr_auto] items-center gap-3 px-3 md:grid-cols-[1fr_minmax(0,640px)_1fr] md:px-4">
        <div className="flex items-center gap-1">
          {sidebar && (
            <button
              type="button"
              className="rounded-lg p-2 text-white hover:bg-white/10 md:hidden"
              aria-label={t("Menu")}
              onClick={() => setMobile(true)}
            >
              <Menu className="size-4" />
            </button>
          )}
          <Link to="/" className="flex min-w-0 items-center gap-2 rounded-lg text-white outline-none focus-visible:ring-2">
            <img src="./images/logo_white.svg" alt="" className="h-6" />
            <span className="hidden truncate text-[15px] font-bold tracking-tight md:block">PocketBomb</span>
          </Link>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-9 w-full items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 text-neutral-300 outline-none hover:bg-white/15 focus-visible:ring-2"
        >
          <Search className="size-4" />
          <span className="flex-1 truncate text-left">{t("Search")}</span>
          <kbd className="hidden rounded bg-white/10 px-1.5 text-[11px] md:block">{isMac ? "⌘" : "Ctrl"} K</kbd>
        </button>
        <div className="flex items-center justify-end">
          <UserMenu />
        </div>
      </header>
      <div className="bg-background relative flex min-h-0 flex-1 overflow-hidden rounded-t-xl">
        <div
          className={cn(
            "bg-link absolute inset-x-0 top-0 z-30 h-0.5 origin-left opacity-0 transition-all",
            navigation.state === "loading" ? "scale-x-75 opacity-100 duration-1000" : "scale-x-0"
          )}
        />
        {sidebar && (
          <aside className="bg-sidebar text-sidebar-foreground hidden w-60 shrink-0 md:flex md:flex-col">{sidebar}</aside>
        )}
        {sidebar && (
          <Sheet open={mobile} onOpenChange={setMobile}>
            <SheetContent side="left" className="bg-sidebar w-64 gap-0 p-0" aria-describedby={undefined}>
              <SheetTitle className="p-3">{settings?.meta.appName || "PocketBomb"}</SheetTitle>
              {sidebar}
            </SheetContent>
          </Sheet>
        )}
        <main className="min-w-0 flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  )
}
