import { Blocks } from "lucide-react"

import { cn } from "@/lib/utils"

/** The remote icons are inlined by the server so only the data urls are rendered. */
export const ApplicationIcon = ({ url, className }: { url?: string; className?: string }) => (
  <span className={cn("bg-muted text-muted-foreground flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border", className)}>
    {url && /^data:image\/(png|jpeg|webp|gif);base64,/.test(url) ? <img src={url} alt="" className="size-full object-cover" /> : <Blocks className="size-1/2" />}
  </span>
)
