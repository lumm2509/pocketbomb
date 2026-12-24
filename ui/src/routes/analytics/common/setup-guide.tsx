import { ChartNoAxesColumn } from "lucide-react"
import type { PropsWithChildren } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { CopyButton } from "@/components/common/copy-button"
import { EmptyState } from "@/components/common/empty-state"
import { Section, SectionHeader } from "@/components/common/section"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useAnalyticsInfo } from "@/hooks/api/analytics"
import { backendUrl } from "@/lib/client"
import { usePermissions } from "@/providers/permissions-provider"

/** Snippets to send events with the official PostHog SDKs. */
export const SetupSnippets = ({ token }: { token: string }) => {
  const host = `${backendUrl}/api/analytics`
  const key = token || "PROJECT_TOKEN"

  const snippets: Record<string, string> = {
    Web: `npm install posthog-js

import posthog from "posthog-js"

posthog.init("${key}", {
  api_host: "${host}",
  defaults: "2025-05-24",
})

posthog.capture("purchase", { amount: 25 })`,
    Node: `npm install posthog-node

import { PostHog } from "posthog-node"

const posthog = new PostHog("${key}", { host: "${host}" })

posthog.capture({ distinctId: "USER_ID", event: "purchase", properties: { amount: 25 } })
await posthog.shutdown()`,
    Python: `pip install posthog

from posthog import Posthog

posthog = Posthog("${key}", host="${host}")
posthog.capture("purchase", distinct_id="USER_ID", properties={"amount": 25})`,
    cURL: `curl -X POST "${host}/capture/" \\
  -H "Content-Type: application/json" \\
  -d '{"api_key": "${key}", "event": "purchase", "distinct_id": "USER_ID", "properties": {"amount": 25}}'`,
    "Go / JSVM": `// Go
app.Analytics().Track("USER_ID", "purchase", map[string]any{"amount": 25})

// pb_hooks
$app.analytics().track("USER_ID", "purchase", { amount: 25 })`,
  }

  return (
    <Tabs defaultValue="Web">
      <TabsList className="max-w-full overflow-x-auto">
        {Object.keys(snippets).map((name) => (
          <TabsTrigger key={name} value={name}>
            {name}
          </TabsTrigger>
        ))}
      </TabsList>
      {Object.entries(snippets).map(([name, code]) => (
        <TabsContent key={name} value={name} className="relative">
          <pre className="bg-muted overflow-x-auto rounded-lg border p-3 font-mono text-xs leading-5">{code}</pre>
          <CopyButton content={code} className="bg-card absolute top-2 right-2" />
        </TabsContent>
      ))}
    </Tabs>
  )
}

/** Renders the analytics pages only when the analytics are enabled. */
export const AnalyticsGuard = ({ children }: PropsWithChildren) => {
  const { t } = useTranslation()
  const { data: info, isPending, error } = useAnalyticsInfo()
  const permissions = usePermissions()

  if (error) {
    throw error
  }
  if (isPending) {
    return <Skeleton className="h-64 rounded-xl" />
  }
  if (!info.enabled) {
    return (
      <Section>
        <EmptyState
          icon={ChartNoAxesColumn}
          title={t("Understand how your app is used")}
          description={t("Collect events with the PostHog SDKs and store them in your own server or S3 bucket.")}
        >
          {permissions.can("settings", "write") && (
            <Button asChild>
              <Link to="/settings/analytics">{t("Enable analytics")}</Link>
            </Button>
          )}
        </EmptyState>
      </Section>
    )
  }

  return children
}

export const WaitingForEvents = () => {
  const { t } = useTranslation()
  const { data: info } = useAnalyticsInfo()

  return (
    <Section>
      <SectionHeader
        title={t("Send your first event")}
        description={t("No events were received in this period. Install one of the PostHog SDKs to start:")}
      />
      <div className="px-4 pb-4">
        <SetupSnippets token={info?.projectToken ?? ""} />
      </div>
    </Section>
  )
}
