import type { ReactNode } from "react"

import { Page, type PageProps } from "./page"

/** Page with a main column and a side column. */
export const TwoColumnPage = ({ sidebar, children, ...props }: PageProps & { sidebar: ReactNode }) => (
  <Page {...props} className="grid gap-4 space-y-0 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
    <div className="min-w-0 space-y-4">{children}</div>
    <div className="min-w-0 space-y-4">{sidebar}</div>
  </Page>
)
