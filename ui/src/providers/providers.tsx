import { QueryClientProvider } from "@tanstack/react-query"
import type { PropsWithChildren } from "react"

import { Prompt } from "@/components/common/prompt"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import type { DashboardApp } from "@/dashboard-app"
import { queryClient } from "@/lib/query-client"

import { ExtensionProvider } from "./extension-provider"
import { ThemeProvider } from "./theme-provider"

export const Providers = ({ app, children }: PropsWithChildren<{ app: DashboardApp }>) => (
  <ExtensionProvider app={app}>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider delayDuration={200}>
          {children}
          <Prompt />
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </ExtensionProvider>
)
