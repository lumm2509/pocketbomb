import { ArrowUp, Sparkles, Square } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { sdk } from "@/lib/client"
import { errorText } from "@/lib/form-helpers"
import type { WebsiteChanges } from "@/lib/js-sdk"
import { cn } from "@/lib/utils"

export type AIMessage = { role: "user" | "assistant" | "error"; text: string }

type Props = {
  theme: string
  hasAI: boolean
  readOnly: boolean
  template: string
  selected: string
  changes: WebsiteChanges
  messages: AIMessage[]
  onMessages: (update: (messages: AIMessage[]) => AIMessage[]) => void
  onApply: (files: WebsiteChanges) => void
}

/** Changes the page with natural language (the result is a regular unsaved change). */
export const AIPanel = ({ theme, hasAI, readOnly, template, selected, changes, messages, onMessages, onApply }: Props) => {
  const { t } = useTranslation()
  const [prompt, setPrompt] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const abort = useRef<AbortController>(null)
  const latest = useRef(changes)
  latest.current = changes

  if (!hasAI) {
    return (
      <div className="text-[13px]">
        <p className="mb-3">{t("Configure an LLM provider in the settings to use the assistant.")}</p>
        <Button asChild variant="outline">
          <Link to="/settings/llm">{t("Open the settings")}</Link>
        </Button>
      </div>
    )
  }

  const send = async (text: string) => {
    const history = messages.filter((m) => m.role === "user").map((m) => m.text).slice(-5)
    const add = (message: AIMessage) => onMessages((list) => [...list, message])
    add({ role: "user", text })
    setPrompt("")
    setIsLoading(true)
    abort.current = new AbortController()
    try {
      const result = await sdk.admin.website.ai(theme, { prompt: text, template, files: changes, selected, history }, abort.current.signal)
      if (latest.current !== changes && Object.keys(result.files).some((path) => latest.current[path] !== changes[path])) {
        add({ role: "error", text: t("The page was changed in the meantime. Send the request again.") })
        return
      }
      onApply(result.files)
      add({ role: "assistant", text: result.message || t("Done.") })
    } catch (err) {
      if (!abort.current?.signal.aborted) {
        add({ role: "error", text: errorText(err) })
      }
    } finally {
      setIsLoading(false)
    }
  }

  const examples = [t("Create a home page for my store"), t("Add a section with customer reviews"), t("Make the design darker and more elegant")]

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto" aria-live="polite">
        {!messages.length && (
          <>
            <p className="mb-3 text-[13px]">{t("Describe the change and review it before saving.")}</p>
            {examples.map((text) => (
              <button key={text} type="button" disabled={readOnly || isLoading} className="hover:bg-foreground/5 block w-full rounded-lg border p-2.5 text-left text-[13px]" onClick={() => void send(text)}>
                {text}
              </button>
            ))}
          </>
        )}
        {messages.map((m, i) => (
          <p key={i} className={cn("rounded-lg p-2.5 text-[13px] break-words whitespace-pre-wrap", m.role === "user" && "bg-foreground/8 ml-6", m.role === "error" && "text-destructive")}>
            {m.text}
          </p>
        ))}
        {isLoading && (
          <p className="text-muted-foreground flex animate-pulse items-center gap-2 p-2.5 text-[13px]">
            <Sparkles className="size-4" /> {t("Designing…")}
          </p>
        )}
      </div>
      <form
        className="relative"
        onSubmit={(e) => {
          e.preventDefault()
          if (prompt.trim() && !isLoading) {
            void send(prompt.trim())
          }
        }}
      >
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
          maxLength={5000}
          rows={3}
          disabled={readOnly}
          placeholder={t("What do you want to change?")}
          aria-label={t("What do you want to change?")}
          className="pr-10"
        />
        {isLoading ? (
          <Button type="button" size="icon-sm" className="absolute right-1.5 bottom-1.5" aria-label={t("Stop")} onClick={() => abort.current?.abort()}>
            <Square />
          </Button>
        ) : (
          <Button type="submit" size="icon-sm" className="absolute right-1.5 bottom-1.5" disabled={!prompt.trim() || readOnly} aria-label={t("Send")}>
            <ArrowUp />
          </Button>
        )}
      </form>
    </div>
  )
}
