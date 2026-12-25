import type { NavChild, NavSectionData } from "./types"

const matches = ({ to }: NavChild, pathname: string, search: string) => {
  const [path, query] = to.split("?")
  if (pathname !== path && (path === "/" || !pathname.startsWith(path + "/"))) {
    return false
  }

  // e.g. an app with several pages, each one with its own ?extension=
  const current = new URLSearchParams(search)
  return [...new URLSearchParams(query)].every(([key, value]) => !current.has(key) || current.get(key) === value)
}

const pathLength = (link?: NavChild) => link?.to.split("?")[0].length ?? 0

/** Returns the only active link of the menu, aka. the most specific one of the current location. */
export const findActive = (sections: NavSectionData[], pathname: string, search: string) => {
  let active: NavChild | undefined
  for (const item of sections.flatMap((section) => section.items)) {
    for (const link of [item, ...(item.items ?? [])]) {
      // with the same path a child wins to its parent
      const isBetter = pathLength(link) > pathLength(active) || (active === item && link.to === item.to)
      if (isBetter && !link.isShortcut && matches(link, pathname, search)) {
        active = link
      }
    }
  }
  return active
}
