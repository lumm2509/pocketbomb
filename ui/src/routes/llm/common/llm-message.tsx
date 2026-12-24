import { Bot, Settings2, User, Wrench } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { JsonView } from "@/components/common/json-view-section"
import { cn } from "@/lib/utils"

const icons: Record<string, typeof Bot> = { system: Settings2, user: User, assistant: Bot, tool: Wrench }

/** Chat message with the normalized parts of the LLM api. */
export const LLMMessage = ({ role, parts, meta, children }: { role: string; parts?: any[]; meta?: ReactNode; children?: ReactNode }) => {
  const Icon = icons[role] ?? Bot

  return (
    <div className="flex gap-3">
      <div className="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-full">
        <Icon className="size-4" />
      </div>
      <div className={cn("min-w-0 flex-1 space-y-2 rounded-xl border px-3 py-2", role === "user" && "bg-muted")}>
        <div className="text-muted-foreground flex flex-wrap justify-between gap-2 text-xs">
          <span className="font-medium">{role}</span>
          {meta && <span>{meta}</span>}
        </div>
        {parts?.map((part, i) => <LLMPart key={i} part={part} />)}
        {children}
      </div>
    </div>
  )
}

const LLMPart = ({ part }: { part: any }) => {
  const { t } = useTranslation()

  if (part?.type === "text") {
    return <p className="break-words whitespace-pre-wrap">{part.text}</p>
  }
  if (part?.type === "image") {
    const src = part.image?.data ? `data:${part.image.mimeType || "image/png"};base64,${part.image.data}` : part.image?.url

    return src ? <img src={src} alt={t("Image")} className="max-h-60 rounded-lg" /> : <span>[{t("Image")}]</span>
  }
  if (part?.type === "tool_call") {
    return (
      <div className="space-y-1">
        <p className="text-muted-foreground text-xs">
          {t("Tool call")} <code>{part.toolCall?.name}</code>
        </p>
        <JsonView data={part.toolCall?.arguments ?? {}} />
      </div>
    )
  }
  if (part?.type === "tool_result") {
    return (
      <div className="space-y-1">
        <p className={cn("text-xs", part.toolResult?.isError ? "text-critical" : "text-muted-foreground")}>
          {t("Tool result")} <code>{part.toolResult?.name}</code>
        </p>
        <p className="break-words whitespace-pre-wrap">{part.toolResult?.content}</p>
      </div>
    )
  }

  return <JsonView data={part} />
}
