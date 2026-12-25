import { Database } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import { useNavigation } from "@/components/layout/navigation"
import { useSettingsRoutes } from "@/components/layout/settings-layout/use-settings-routes"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { useCollections } from "@/hooks/api/collections"
import { useSearch } from "@/providers/search-provider"

export const Search = () => {
  const { t } = useTranslation()
  const { open, setOpen } = useSearch()
  const navigate = useNavigate()
  const sections = useNavigation()
  const settingsRoutes = useSettingsRoutes()
  const { collections } = useCollections()

  const goTo = (to: string) => {
    setOpen(false)
    void navigate(to)
  }

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title={t("Search")} description={t("Search collections and pages")}>
      <CommandInput placeholder={t("Search collections and pages")} />
      <CommandList>
        <CommandEmpty>{t("No results")}</CommandEmpty>
        {sections.map((section) => (
          <CommandGroup key={section.id} heading={section.label ?? t("Pages")}>
            {section.items.flatMap((item) => [
              <CommandItem key={item.to} value={`${item.label} ${item.to}`} onSelect={() => goTo(item.to)}>
                {item.icon && <item.icon />} {item.label}
              </CommandItem>,
              // the collections have their own group
              ...(item.items ?? [])
                .filter((child) => !child.to.startsWith("/collections"))
                .map((child) => (
                  <CommandItem key={child.to} value={`${item.label} ${child.label}`} onSelect={() => goTo(child.to)}>
                    {item.icon && <item.icon />} {item.label} › {child.label}
                  </CommandItem>
                )),
            ])}
          </CommandGroup>
        ))}
        <CommandGroup heading={t("Collections")}>
          {collections?.map((c) => (
            <CommandItem key={c.id} value={`${c.name} ${c.id}`} onSelect={() => goTo(`/collections/${c.name}`)}>
              <Database /> {c.name}
            </CommandItem>
          ))}
        </CommandGroup>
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
