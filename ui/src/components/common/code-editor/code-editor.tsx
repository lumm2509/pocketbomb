import { type ComponentProps, lazy, Suspense } from "react"

import { Skeleton } from "@/components/ui/skeleton"

const Editor = lazy(() => import("./editor"))

/** Lazy loaded code editor. */
export const CodeEditor = (props: ComponentProps<typeof Editor>) => (
  <Suspense fallback={<Skeleton style={{ height: props.minHeight ?? "34px" }} />}>
    <Editor {...props} />
  </Suspense>
)
