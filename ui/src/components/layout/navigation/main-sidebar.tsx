import { Settings } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useLocation } from "react-router-dom"

import { findActive } from "./find-active"
import { NavItem } from "./nav-item"
import { NavSection } from "./nav-section"
import { useNavigation } from "./use-navigation"

export const MainSidebar = () => {
  const { t } = useTranslation()
  const { pathname, search } = useLocation()
  const sections = useNavigation()
  const active = findActive(sections, pathname, search)

  return (
    <nav aria-label={t("Main menu")} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2.5 py-3">
        {sections.map((section) => (
          <NavSection key={section.id} section={section} active={active} />
        ))}
      </div>
      <ul className="border-t px-2.5 py-2.5">
        <NavItem item={{ icon: Settings, label: t("Settings"), to: "/settings" }} />
      </ul>
    </nav>
  )
}
