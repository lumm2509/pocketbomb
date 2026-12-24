import { type ComponentProps, lazy, Suspense } from "react"

import { Skeleton } from "@/components/ui/skeleton"

const Editor = lazy(() => import("./editor"))

/** Lazy loaded HTML editor. */
export const RichEditor = (props: ComponentProps<typeof Editor>) => (
  <Suspense fallback={<Skeleton className="h-52" />}>
    <Editor {...props} />
  </Suspense>
)
