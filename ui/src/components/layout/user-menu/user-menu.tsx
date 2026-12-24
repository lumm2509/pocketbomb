import { BookOpen, Languages, LogOut, Monitor, Moon, Settings, Sun, UserRound } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useSettings } from "@/hooks/api/settings"
import { languages } from "@/i18n/languages"
import { sdk } from "@/lib/client"
import { type ThemeOption, useTheme } from "@/providers/theme-provider"

export const initials = (text: string) =>
  text
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("")

export const UserMenu = () => {
  const { t, i18n } = useTranslation()
  const { theme, setTheme } = useTheme()
  const { settings } = useSettings()
  const navigate = useNavigate()
  const email = sdk.authStore.record?.email ?? ""
  const appName = settings?.meta.appName || "PocketBomb"

  const themes: { value: ThemeOption; label: string; icon: typeof Sun }[] = [
    { value: "light", label: t("Light"), icon: Sun },
    { value: "dark", label: t("Dark"), icon: Moon },
    { value: "system", label: t("System"), icon: Monitor },
  ]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-9 items-center gap-2 rounded-lg px-1.5 text-white outline-none hover:bg-white/10 focus-visible:ring-2">
        <Avatar className="size-7 rounded-lg">
          <AvatarFallback className="rounded-lg bg-teal-300 text-[11px] font-semibold text-teal-950">
            {initials(appName)}
          </AvatarFallback>
        </Avatar>
        <span className="hidden max-w-40 truncate text-xs font-medium md:block">{appName}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="truncate font-normal">{email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate(`/collections/_superusers/${sdk.authStore.record?.id}/edit`)}>
          <UserRound /> {t("My account")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate("/settings")}>
          <Settings /> {t("Settings")}
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href="https://pocketbase.io/docs" target="_blank" rel="noopener noreferrer">
            <BookOpen /> {t("Documentation")}
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Sun /> {t("Theme")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as ThemeOption)}>
              {themes.map(({ value, label, icon: Icon }) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  <Icon /> {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Languages /> {t("Language")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={i18n.resolvedLanguage} onValueChange={(code) => void i18n.changeLanguage(code)}>
              {languages.map((language) => (
                <DropdownMenuRadioItem key={language.code} value={language.code}>
                  {language.displayName}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void sdk.auth.logout()}>
          <LogOut /> {t("Log out")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <div className="text-muted-foreground px-2 py-1 text-xs">PocketBomb {import.meta.env.PB_VERSION}</div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
