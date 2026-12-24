import { Database, LayoutGrid } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import { useCoreRoutes } from "@/components/layout/main-layout/use-core-routes"
import { useSettingsRoutes } from "@/components/layout/settings-layout/use-settings-routes"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { useApplicationExtensions } from "@/hooks/api/applications"
import { useCollections } from "@/hooks/api/collections"
import { useSearch } from "@/providers/search-provider"

export const Search = () => {
  const { t } = useTranslation()
  const { open, setOpen } = useSearch()
  const navigate = useNavigate()
  const coreRoutes = useCoreRoutes()
  const settingsRoutes = useSettingsRoutes()
  const { collections } = useCollections()
  const { data: extensions } = useApplicationExtensions()

  const goTo = (to: string) => {
    setOpen(false)
    void navigate(to)
  }

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title={t("Search")} description={t("Search collections and pages")}>
      <CommandInput placeholder={t("Search collections and pages")} />
      <CommandList>
        <CommandEmpty>{t("No results")}</CommandEmpty>
        <CommandGroup heading={t("Pages")}>
          {coreRoutes.flatMap((route) => [
            <CommandItem key={route.to} value={route.label} onSelect={() => goTo(route.to)}>
              {route.icon && <route.icon />} {route.label}
            </CommandItem>,
            ...(route.to === "/collections" ? [] : (route.items ?? [])).map((item) => (
              <CommandItem key={item.to} value={`${route.label} ${item.label}`} onSelect={() => goTo(item.to)}>
                {route.icon && <route.icon />} {route.label} › {item.label}
              </CommandItem>
            )),
          ])}
        </CommandGroup>
        <CommandGroup heading={t("Collections")}>
          {collections?.map((c) => (
            <CommandItem key={c.id} value={`${c.name} ${c.id}`} onSelect={() => goTo(`/collections/${c.name}`)}>
              <Database /> {c.name}
            </CommandItem>
          ))}
        </CommandGroup>
        {!!extensions?.length && (
          <CommandGroup heading={t("Apps")}>
            {extensions
              .filter((e) => e.type === "dashboard.navigation")
              .map((e) => (
                <CommandItem
                  key={`${e.applicationHandle}/${e.handle}`}
                  value={`${e.label} ${e.applicationName}`}
                  onSelect={() => goTo(`/apps/${encodeURIComponent(e.applicationHandle)}?extension=${encodeURIComponent(e.handle)}`)}
                >
                  <LayoutGrid /> {e.label}
                </CommandItem>
              ))}
          </CommandGroup>
        )}
        <CommandGroup heading={t("Settings")}>
          {settingsRoutes
            .flatMap((group) => group.items)
            .map(({ to, label, icon: Icon }) => (
              <CommandItem key={to} value={`${t("Settings")} ${label}`} onSelect={() => goTo(to)}>
                <Icon /> {label}
              </CommandItem>
            ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
