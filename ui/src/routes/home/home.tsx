import { subDays } from "date-fns"
import { ChartNoAxesColumn, Check, Database, House, LayoutGrid, Mail, Plus, Users } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { MetricCard, TimeSeriesChart } from "@/components/charts"
import { EmptyState } from "@/components/common/empty-state"
import { Section, SectionHeader } from "@/components/common/section"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { useAnalyticsInfo, useAnalyticsOverview, useAnalyticsTrends } from "@/hooks/api/analytics"
import { useCollections } from "@/hooks/api/collections"
import { useSettings } from "@/hooks/api/settings"
import { cn } from "@/lib/utils"
import { usePermissions } from "@/providers/permissions-provider"
import { timezone } from "@/components/filtering/date-range"

export const Home = () => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { settings } = useSettings()
  const { collections } = useCollections()
  const { data: analytics } = useAnalyticsInfo()
  const userCollections = collections?.filter((c) => !c.system) ?? []

  const steps = [
    {
      icon: Database,
      title: t("Create your first collection"),
      description: t("Define the data of your app, its API is generated automatically."),
      to: "/collections/create",
      isDone: userCollections.some((c) => c.name !== "users"),
      permission: "collections:write",
    },
    {
      icon: Mail,
      title: t("Configure the mail server"),
      description: t("Needed to deliver the verification and password reset emails."),
      to: "/settings/mail",
      isDone: !!settings?.smtp.enabled,
      permission: "settings:write",
    },
    {
      icon: ChartNoAxesColumn,
      title: t("Enable analytics"),
      description: t("Understand your users with the PostHog SDKs and your own storage."),
      to: "/settings/analytics",
      isDone: !!analytics?.enabled,
      permission: "settings:write",
    },
  ].filter((step) => permissions.check(step.permission))
  const pending = steps.filter((step) => !step.isDone).length

  return (
    <SingleColumnPage title={t("Home")} icon={House} narrow>
      {analytics?.enabled && <AnalyticsSummary />}
      {pending > 0 && settings && collections && (
        <Section>
          <SectionHeader
            title={t("Get started")}
            description={t("{{done}} of {{total}} tasks completed", { done: steps.length - pending, total: steps.length })}
          />
          <ul className="px-2 pb-2">
            {steps.map(({ icon: Icon, title, description, to, isDone }) => (
              <li key={to}>
                <Link to={to} className="hover:bg-muted flex items-center gap-3 rounded-lg p-2">
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full border-2",
                      isDone ? "bg-primary text-primary-foreground border-primary" : "border-dashed"
                    )}
                  >
                    {isDone && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block font-medium", isDone && "text-muted-foreground line-through")}>{title}</span>
                    <span className="text-muted-foreground block text-xs">{description}</span>
                  </span>
                  <Icon className="text-muted-foreground size-4" />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {permissions.hasAnyCollection && (
        <Section>
          <SectionHeader title={t("Collections")}>
            {permissions.can("collections", "write") && (
              <Button asChild variant="outline" size="sm">
                <Link to="/collections/create">
                  <Plus /> {t("Create collection")}
                </Link>
              </Button>
            )}
          </SectionHeader>
          {userCollections.length ? (
            <ul className="grid gap-px px-2 pb-2 sm:grid-cols-2 lg:grid-cols-3">
              {userCollections.map((c) => (
                <li key={c.id}>
                  <Link to={`/collections/${c.name}`} className="hover:bg-muted flex items-center gap-2.5 rounded-lg p-2 font-medium">
                    {c.type === "auth" ? <Users className="size-4" /> : <Database className="size-4" />}
                    <span className="truncate">{c.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            collections && <EmptyState icon={Database} title={t("No collections yet")} />
          )}
        </Section>
      )}
      {permissions.can("applications") && (
        <Section className="flex items-center gap-4 p-4">
          <div className="bg-muted flex size-10 shrink-0 items-center justify-center rounded-lg">
            <LayoutGrid className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">{t("Extend your backend with apps")}</h2>
            <p className="text-muted-foreground text-xs">{t("Install apps that add pages and actions to this dashboard.")}</p>
          </div>
          <Button asChild variant="outline">
            <Link to="/applications">{t("Browse apps")}</Link>
          </Button>
        </Section>
      )}
    </SingleColumnPage>
  )
}

const AnalyticsSummary = () => {
  const { t } = useTranslation()
  const [now] = useState(() => new Date())
  const query = { from: subDays(now, 30).toISOString(), to: now.toISOString() }
  const previousQuery = { from: subDays(now, 60).toISOString(), to: subDays(now, 30).toISOString() }
  const overview = useAnalyticsOverview(query)
  const previous = useAnalyticsOverview(previousQuery)
  const trend = useAnalyticsTrends({ ...query, interval: "day", metric: "users", timezone })

  if (!overview.data?.events) {
    return null
  }

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard title={t("Unique visitors")} value={overview.data.users} previous={previous.data?.users} />
        <MetricCard title={t("Sessions")} value={overview.data.sessions} previous={previous.data?.sessions} />
        <MetricCard title={t("Page views")} value={overview.data.pageviews} previous={previous.data?.pageviews} />
      </div>
      <Section>
        <SectionHeader title={t("Visitors in the last 30 days")}>
          <Button asChild variant="link" size="sm">
            <Link to="/analytics">{t("View analytics")}</Link>
          </Button>
        </SectionHeader>
        <div className="px-4 pb-4">
          <TimeSeriesChart
            height={200}
            interval="day"
            buckets={trend.data?.buckets ?? []}
            series={[{ key: "users", label: t("Unique visitors"), data: trend.data?.series[0]?.data ?? [] }]}
          />
        </div>
      </Section>
    </>
  )
}
