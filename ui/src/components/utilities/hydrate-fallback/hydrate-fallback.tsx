import { Loader2 } from "lucide-react"

export const HydrateFallback = () => (
  <div className="flex h-full items-center justify-center">
    <Loader2 className="size-5 animate-spin text-neutral-400" />
  </div>
)
