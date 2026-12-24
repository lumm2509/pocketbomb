import { Bot, RefreshCw, Settings2, Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { toast } from "sonner"

import { ActionMenu } from "@/components/common/action-menu"
import { Callout } from "@/components/common/callout"
import { prompt } from "@/components/common/prompt"
import { Button } from "@/components/ui/button"
import { useTruncateLLMLogs } from "@/hooks/api/llm"
import { useSettings } from "@/hooks/api/settings"
import { toastError } from "@/lib/form-helpers"
import { queryClient } from "@/lib/query-client"
import { usePermissions } from "@/providers/permissions-provider"

export const LLMActions = ({ onRefresh }: { onRefresh?: () => void }) => {
  const { t } = useTranslation()
  const permissions = usePermissions()
  const { mutateAsync: truncate } = useTruncateLLMLogs()

  return (
    <>
      <Button
        variant="outline"
        size="icon"
        aria-label={t("Refresh")}
        onClick={() => {
          onRefresh?.()
          void queryClient.invalidateQueries({ queryKey: ["llm"] })
        }}
      >
        <RefreshCw />
      </Button>
      <ActionMenu
        groups={[
          { actions: [permissions.can("settings") && { icon: <Settings2 />, label: t("LLM settings"), to: "/settings/llm" }] },
          {
            actions: [
              permissions.can("llm", "write") && {
                icon: <Trash2 />,
                label: t("Delete all logs"),
                destructive: true,
                onClick: async () => {
                  const confirmed = await prompt({
                    title: t("Delete all LLM logs?"),
                    description: t("The usage of the profile quotas is also reset."),
                    confirmText: t("Delete"),
                    destructive: true,
                  })
                  if (confirmed) {
                    await truncate().then(() => toast.success(t("Logs deleted")), toastError)
                  }
                },
              },
            ],
          },
        ]}
      />
      <Button asChild>
        <Link to="/llm/playground">
          <Bot /> {t("Playground")}
        </Link>
      </Button>
    </>
  )
}

export const LLMDisabledNotice = () => {
  const { t } = useTranslation()
  const { settings } = useSettings()

  if (!settings || settings.llm?.logs?.enabled) {
    return null
  }

  return (
    <Callout variant="warning">
      {t("The LLM logs are disabled, new calls aren't recorded.")}{" "}
      <Link to="/settings/llm" className="underline">
        {t("LLM settings")}
      </Link>
    </Callout>
  )
}
