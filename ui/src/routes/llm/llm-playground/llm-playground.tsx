import { Bot, Send, Square, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { Callout } from "@/components/common/callout"
import { EmptyState } from "@/components/common/empty-state"
import { Section } from "@/components/common/section"
import { SingleColumnPage } from "@/components/layout/pages"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { useSettings } from "@/hooks/api/settings"
import { useQueryParams } from "@/hooks/use-query-params"
import { sdk } from "@/lib/client"
import { errorText } from "@/lib/form-helpers"
import { queryClient } from "@/lib/query-client"

import { LLMMessage } from "../common/llm-message"
import { formatDuration } from "../common/llm-status"

type Message = { role: "user" | "assistant"; content: string; parts?: any[]; error?: string; isPending?: boolean; meta?: string }

/** Chat with the configured profiles. */
export const LLMPlayground = () => {
  const { t } = useTranslation()
  const { settings, isLoading, error } = useSettings()
  const [params, setParams] = useQueryParams(["profile"] as const)
  const [model, setModel] = useState("")
  const [temperature, setTemperature] = useState("")
  const [maxTokens, setMaxTokens] = useState("")
  const [input, setInput] = useState("")
  const [messages, setMessages] = useState<Message[]>([])
  const abort = useRef<AbortController>(undefined)
  const bottom = useRef<HTMLDivElement>(null)

  const profiles: any[] = settings?.llm?.profiles ?? []
  const profile = profiles.find((p) => p.name === params.profile) ?? profiles[0]
  const models: string[] = [profile?.model, ...(profile?.allowedModels ?? [])].filter(Boolean)
  const isSending = messages.at(-1)?.isPending ?? false

  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" })
  }, [messages])

  const updateLast = (change: (message: Message) => Partial<Message>) =>
    setMessages((prev) => (prev.length ? [...prev.slice(0, -1), { ...prev.at(-1)!, ...change(prev.at(-1)!) }] : prev))

  const send = async () => {
    const content = input.trim()
    if (!content || isSending || !profile) {
      return
    }

    // the failed answers (and their questions) aren't part of the conversation
    const history = messages.filter((m, i) => !m.error && !(m.role === "user" && messages[i + 1]?.error))
    const next: Message[] = [...history, { role: "user", content }]
    setInput("")
    setMessages([...messages, { role: "user", content }, { role: "assistant", content: "", isPending: true }])

    const controller = new AbortController()
    abort.current = controller
    const start = performance.now()

    try {
      const result = await sdk.admin.llm.chat(
        profile.name,
        {
          messages: next.map((m) => (m.parts ? { role: m.role, parts: m.parts } : { role: m.role, content: m.content })),
          ...(model && { model }),
          ...(temperature && { temperature: Number(temperature) }),
          ...(maxTokens && { maxTokens: Math.trunc(Number(maxTokens)) }),
        },
        (delta) => delta.type === "text_delta" && updateLast((m) => ({ content: m.content + delta.text })),
        controller.signal
      )
      updateLast((m) => ({
        isPending: false,
        content: result.text || m.content,
        parts: result.message?.parts,
        meta: [
          result.model,
          result.usage && `${result.usage.inputTokens} / ${result.usage.outputTokens} tokens`,
          formatDuration(performance.now() - start),
          result.stopReason,
        ]
          .filter(Boolean)
          .join(" · "),
      }))
    } catch (err) {
      if (abort.current === controller) {
        updateLast(() => ({ isPending: false, error: controller.signal.aborted ? t("Stopped") : errorText(err) }))
      }
    }

    void queryClient.invalidateQueries({ queryKey: ["llm"] })
  }

  if (error) {
    throw error
  }

  return (
    <SingleColumnPage
      title={t("Playground")}
      icon={Bot}
      actions={
        messages.length > 0 && (
          <Button
            variant="outline"
            onClick={() => {
              abort.current?.abort()
              abort.current = undefined
              setMessages([])
            }}
          >
            <Trash2 /> {t("Clear")}
          </Button>
        )
      }
    >
      {isLoading ? (
        <Skeleton className="h-96" />
      ) : !profile ? (
        <Section>
          <EmptyState icon={Bot} title={t("No LLM profiles")} description={t("Add a provider and a profile to start chatting.")}>
            <Button asChild>
              <Link to="/settings/llm">{t("LLM settings")}</Link>
            </Button>
          </EmptyState>
        </Section>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <Section className="space-y-4 p-4">
            <div className="space-y-1.5">
              <Label htmlFor="profile">{t("Profile")}</Label>
              <Select
                value={profile.name}
                onValueChange={(name) => {
                  setParams({ profile: name })
                  setModel("")
                }}
              >
                <SelectTrigger id="profile" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {profiles.map((p) => (
                    <SelectItem key={p.name} value={p.name}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {profile.systemPrompt && <p className="text-muted-foreground line-clamp-4 text-xs">{profile.systemPrompt}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="model">{t("Model")}</Label>
              <Input id="model" list="models" placeholder={profile.model || t("Provider default")} value={model} onChange={(e) => setModel(e.target.value.trim())} />
              <datalist id="models">
                {models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="temperature">{t("Temperature")}</Label>
                <Input id="temperature" type="number" min={0} max={2} step={0.1} value={temperature} onChange={(e) => setTemperature(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="maxTokens">{t("Max tokens")}</Label>
                <Input id="maxTokens" type="number" min={1} step={1} value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} />
              </div>
            </div>
          </Section>
          <Section className="flex h-[calc(100vh-150px)] min-h-96 flex-col">
            <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
              {!messages.length && <EmptyState icon={Bot} title={t("Start a conversation")} description={t("The messages use the same rules, limits and logs as your app.")} />}
              {messages.map((message, i) => (
                <LLMMessage
                  key={i}
                  role={message.role}
                  meta={message.meta}
                  parts={message.parts ?? (message.content ? [{ type: "text", text: message.content }] : [])}
                >
                  {message.isPending && !message.content && <span className="bg-muted-foreground inline-block size-2 animate-pulse rounded-full" />}
                  {message.error && <Callout variant="critical">{message.error}</Callout>}
                </LLMMessage>
              ))}
              <div ref={bottom} />
            </div>
            <form
              className="flex items-end gap-2 border-t p-3"
              onSubmit={(e) => {
                e.preventDefault()
                void send()
              }}
            >
              <Textarea
                className="max-h-48 min-h-9 flex-1 resize-none"
                rows={1}
                aria-label={t("Message")}
                placeholder={t("Write a message")}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void send()
                  }
                }}
              />
              {isSending ? (
                <Button type="button" variant="outline" onClick={() => abort.current?.abort()}>
                  <Square /> {t("Stop")}
                </Button>
              ) : (
                <Button type="submit" disabled={!input.trim()}>
                  <Send /> {t("Send")}
                </Button>
              )}
            </form>
          </Section>
        </div>
      )}
    </SingleColumnPage>
  )
}
