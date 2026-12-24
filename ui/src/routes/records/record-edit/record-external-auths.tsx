import { useQuery } from "@tanstack/react-query"
import { Unlink } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { EmptyState } from "@/components/common/empty-state"
import { prompt } from "@/components/common/prompt"
import { RouteDrawer } from "@/components/modals"
import { Button } from "@/components/ui/button"
import { useOAuth2Providers } from "@/hooks/api/collections"
import { recordsQueryKeys, useDeleteRecords } from "@/hooks/api/records"
import { sdk } from "@/lib/client"
import { toastError } from "@/lib/form-helpers"
import type { Collection, RecordModel } from "@/lib/js-sdk"
import { ProviderLogo } from "@/routes/collections/common/collection-form/oauth2-providers-panel"

export const RecordExternalAuths = ({ collection, record }: { collection: Collection; record: RecordModel }) => {
  const { t } = useTranslation()
  const { data: providers } = useOAuth2Providers()
  const { mutateAsync } = useDeleteRecords("_externalAuths")
  const { data, isPending } = useQuery({
    queryKey: [...recordsQueryKeys.all("_externalAuths"), record.id],
    queryFn: () =>
      sdk.admin.records("_externalAuths").listAll({
        filter: `collectionRef = ${JSON.stringify(collection.id)} && recordRef = ${JSON.stringify(record.id)}`,
      }),
  })

  return (
    <RouteDrawer.Body>
      {data?.map((auth) => {
        const provider = providers?.find((p) => p.name === auth.provider)
        const name = provider?.displayName ?? (auth.provider === "external" ? t("External issuer") : auth.provider)
        return (
          <div key={auth.id} className="flex items-center gap-3 rounded-lg border p-3">
            <ProviderLogo provider={provider} />
            <div className="min-w-0 flex-1">
              <div className="font-medium">{name}</div>
              <div className="text-muted-foreground truncate text-xs">ID: {auth.providerId}</div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                if (await prompt({ title: t("Unlink {{name}}?", { name }), confirmText: t("Unlink"), destructive: true })) {
                  await mutateAsync([auth.id]).then(() => toast.success(t("Provider unlinked")), toastError)
                }
              }}
            >
              <Unlink /> {t("Unlink")}
            </Button>
          </div>
        )
      })}
      {!isPending && !data?.length && <EmptyState title={t("No linked auth providers")} />}
    </RouteDrawer.Body>
  )
}
