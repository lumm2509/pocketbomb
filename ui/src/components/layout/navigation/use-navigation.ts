import { usePermissions } from "@/providers/permissions-provider"

import { useAppsSection } from "./sections/use-apps-section"
import { useChannelsSection } from "./sections/use-channels-section"
import { useDevelopersSection } from "./sections/use-developers-section"
import { useMainSection } from "./sections/use-main-section"
import type { NavSectionData } from "./types"

/** Sections of the main menu accessible by the current staff member (it's also the source of the search). */
export const useNavigation = (): NavSectionData[] => {
  const permissions = usePermissions()
  const sections = [useMainSection(), useChannelsSection(), useDevelopersSection(), useAppsSection()]

  return sections
    .map((section) => ({
      ...section,
      items: section.items
        .filter((item) => permissions.check(item.permission))
        .map((item) => ({ ...item, items: item.items?.filter((child) => permissions.check(child.permission)) })),
    }))
    .filter((section) => section.items.length > 0)
}
