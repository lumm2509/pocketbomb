import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { sdk } from "@/lib/client"
import type { WebsiteTheme } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

type Props = { theme: WebsiteTheme; width: number; height: number; className?: string }

/** Scaled home page of a theme, loaded once it is visible. */
export const ThemeThumbnail = ({ theme, width, height, className }: Props) => {
  const { t } = useTranslation()
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(0)
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    const element = ref.current!
    const resize = new ResizeObserver(() => setSize(element.clientWidth))
    const intersection = new IntersectionObserver(([entry]) => entry.isIntersecting && setIsVisible(true), { rootMargin: "100px" })
    resize.observe(element)
    intersection.observe(element)
    return () => {
      resize.disconnect()
      intersection.disconnect()
    }
  }, [])

  // the previews expire
  const { data, error } = useQuery({
    queryKey: ["website-thumbnail", theme.id, theme.updated],
    queryFn: () => sdk.admin.website.preview(theme.id),
    enabled: isVisible,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  })

  return (
    <div ref={ref} className={cn("bg-muted text-muted-foreground relative overflow-hidden", className)} style={{ aspectRatio: `${width}/${height}` }}>
      {error && <p className="absolute inset-0 flex items-center justify-center p-2 text-center text-xs">{t("No preview")}</p>}
      {data && size > 0 && (
        <iframe
          src={data.url}
          title={t("Preview of {{name}}", { name: theme.name })}
          sandbox="allow-scripts"
          tabIndex={-1}
          className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white"
          style={{ width, height, transform: `scale(${size / width})` }}
        />
      )}
    </div>
  )
}
