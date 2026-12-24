import { useMutation, useQuery } from "@tanstack/react-query"
import { AppWindow, Globe } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { DateDisplay } from "@/components/common/date-display"
import { prompt } from "@/components/common/prompt"
import { StatusBadge } from "@/components/common/status-badge"
import { Button } from "@/components/ui/button"
import { sdk } from "@/lib/client"
import { toastError } from "@/lib/form-helpers"
import type { Collection, RecordModel } from "@/lib/js-sdk"
import { AUTH_SESSIONS, OAUTH2_CONSENTS } from "@/lib/oauth2"
import { queryClient } from "@/lib/query-client"

const Logo = ({ item }: { item: RecordModel }) => {
  const logo = (item.expand?.client as RecordModel | undefined)?.logo
  const Icon = item.sso ? Globe : AppWindow
  return logo ? <img src={logo} alt="" className="size-8 rounded-lg" /> : <Icon className="text-muted-foreground size-5 shrink-0" />
}

type RecordSessionsProps = { collection: Pick<Collection, "id" | "name">; record: Pick<RecordModel, "id">; hideConsents?: boolean }

/** Active auth sessions and OAuth2 consents of an auth record. */
export const RecordSessions = ({ collection, record, hideConsents }: RecordSessionsProps) => {
  const { t } = useTranslation()
  const queryKey = ["records", AUTH_SESSIONS, "of", record.id]
  const filter = `collectionRef = ${JSON.stringify(collection.id)} && recordRef = ${JSON.stringify(record.id)}`

  const { data, isPending, error } = useQuery({
    queryKey,
    queryFn: async () => {
      const [sessions, consents] = await Promise.all([
        sdk.admin.records(AUTH_SESSIONS).listAll({ filter: `${filter} && status = 'active' && expiresAt > @now`, sort: "-lastUsedAt", expand: "client" }),
        hideConsents ? [] : sdk.admin.records(OAUTH2_CONSENTS).listAll({ filter, sort: "-updated", expand: "client" }),
      ])
      return { sessions, consents }
    },
  })

  const clientName = (item: RecordModel) => (item.sso ? t("Browser session") : ((item.expand?.client as RecordModel)?.name ?? item.client ?? "–"))

  const { mutate } = useMutation({
    mutationFn: async ({ type, id }: { type: "session" | "consent"; id: string }) =>
      type === "session" ? sdk.admin.endSession(id) : sdk.admin.records(OAUTH2_CONSENTS).delete(id),
    onSuccess: () => {
      toast.success(t("Access revoked"))
      return queryClient.invalidateQueries({ queryKey })
    },
    onError: toastError,
  })

  const revoke = async (type: "session" | "consent", item: RecordModel) => {
    const confirmed = await prompt({
      title: type === "session" ? t("Revoke the session?") : t("Forget the consent?"),
      description:
        type === "consent"
          ? t("The user will be asked for consent on the next sign in. The active sessions are not affected.")
          : item.sso
            ? t("The user will be signed out from the hosted login and all the client sessions created through it.")
            : t("The tokens issued for this session will stop working immediately."),
      confirmText: type === "session" ? t("Revoke") : t("Forget"),
      destructive: true,
    })
    if (confirmed) {
      mutate({ type, id: item.id })
    }
  }

  if (error) {
    return <p className="text-destructive">{error.message}</p>
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <h3 className="font-semibold">{t("Active sessions")}</h3>
        {data?.sessions.map((session) => (
          <div key={session.id} className="flex items-center gap-3 rounded-lg border p-3">
            <Logo item={session} />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5 font-medium">
                {clientName(session)}
                {session.impersonator && <StatusBadge color="warning">{t("Impersonated")}</StatusBadge>}
                {(session.amr ?? []).map((m: any, i: number) => (
                  <StatusBadge key={i}>{m.provider ? `${m.method}:${m.provider}` : m.method}</StatusBadge>
                ))}
              </div>
              <div className="text-muted-foreground truncate text-xs">{[session.scope, session.ip, session.userAgent].flat().filter(Boolean).join(" · ")}</div>
              <div className="text-muted-foreground text-xs">
                {t("Last used")} <DateDisplay value={session.lastUsedAt} relative /> · {t("Expires")} <DateDisplay value={session.expiresAt} relative />
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => revoke("session", session)}>
              {t("Revoke")}
            </Button>
          </div>
        ))}
        {!isPending && !data?.sessions.length && <p className="text-muted-foreground">{t("No active sessions")}</p>}
      </div>
      {!hideConsents && (
        <div className="space-y-2">
          <h3 className="font-semibold">{t("Authorized apps")}</h3>
          {data?.consents.map((consent) => (
            <div key={consent.id} className="flex items-center gap-3 rounded-lg border p-3">
              <Logo item={consent} />
              <div className="min-w-0 flex-1">
                <div className="font-medium">{clientName(consent)}</div>
                <div className="text-muted-foreground truncate text-xs">{[consent.scopes ?? consent.scope ?? []].flat().join(", ")}</div>
              </div>
              <Button variant="outline" size="sm" onClick={() => revoke("consent", consent)}>
                {t("Forget")}
              </Button>
            </div>
          ))}
          {!isPending && !data?.consents.length && <p className="text-muted-foreground">{t("No authorized apps")}</p>}
        </div>
      )}
    </div>
  )
}
