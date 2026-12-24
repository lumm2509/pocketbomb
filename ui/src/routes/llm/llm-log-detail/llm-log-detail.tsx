import { useTranslation } from "react-i18next"
import { useParams } from "react-router-dom"

import { Callout } from "@/components/common/callout"
import { DateDisplay } from "@/components/common/date-display"
import { JsonView } from "@/components/common/json-view-section"
import { SectionRow } from "@/components/common/section"
import { RouteDrawer } from "@/components/modals"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useLLMLog } from "@/hooks/api/llm"
import type { LLMLog } from "@/lib/js-sdk"

import { LLMMessage } from "../common/llm-message"
import { formatDuration, LLMStatus } from "../common/llm-status"

const TRUNCATED_KEY = "__pb_truncated__"

export const LLMLogDetail = () => {
  const { t } = useTranslation()
  const { id = "" } = useParams()
  const { data: log, error } = useLLMLog(id)

  if (error) {
    throw error
  }

  return (
    <RouteDrawer className="max-w-3xl">
      <RouteDrawer.Header title={log ? `${log.profile} · ${log.model}` : t("LLM call")} description={id} />
      <RouteDrawer.Body>
        {!log && <Skeleton className="h-64" />}
        {log && (
          <>
            {log.error && <Callout variant="critical">{log.error}</Callout>}
            <div className="rounded-lg border">
              <SectionRow title={t("Status")} value={<LLMStatus status={log.status} />} />
              <SectionRow title={t("Date")} value={<DateDisplay value={log.created} />} />
              <SectionRow title={t("Provider")} value={log.provider} />
              <SectionRow title={t("Duration")} value={formatDuration(log.durationMs)} />
              <SectionRow title={t("Tokens")} value={t("{{input}} input / {{output}} output", { input: log.inputTokens, output: log.outputTokens })} />
              <SectionRow title={t("User")} value={log.authRecord ? `${log.authCollection}/${log.authRecord}` : t("Guest")} />
              <SectionRow title="IP" value={log.ip} />
              <SectionRow title={t("Streamed")} value={log.stream ? t("Yes") : t("No")} />
            </div>
            <Tabs defaultValue="conversation">
              <TabsList>
                <TabsTrigger value="conversation">{t("Conversation")}</TabsTrigger>
                <TabsTrigger value="request">{t("Request")}</TabsTrigger>
                <TabsTrigger value="response">{t("Response")}</TabsTrigger>
                <TabsTrigger value="meta">{t("Metadata")}</TabsTrigger>
              </TabsList>
              <TabsContent value="conversation" className="space-y-3">
                <Conversation log={log} />
              </TabsContent>
              {(["request", "response", "meta"] as const).map((key) => (
                <TabsContent key={key} value={key}>
                  <JsonView data={log[key] ?? {}} maxHeight="none" />
                </TabsContent>
              ))}
            </Tabs>
          </>
        )}
      </RouteDrawer.Body>
    </RouteDrawer>
  )
}

const Conversation = ({ log: { request, response } }: { log: LLMLog }) => {
  const { t } = useTranslation()

  if (request?.[TRUNCATED_KEY] || response?.[TRUNCATED_KEY]) {
    return <Callout variant="warning">{t("The logged content was truncated because it exceeds the max size.")}</Callout>
  }
  if (!request && !response) {
    return <Callout>{t("The content of the calls isn't logged. It can be enabled in the LLM settings.")}</Callout>
  }

  return (
    <>
      {request?.system && <LLMMessage role="system" parts={[{ type: "text", text: request.system }]} />}
      {request?.messages?.map((message: any, i: number) => <LLMMessage key={i} role={message.role} parts={message.parts} />)}
      {request?.tools?.length > 0 && (
        <LLMMessage role="tool">
          <p>
            {t("Available tools")}: {request.tools.map((tool: any) => tool.name).join(", ")}
          </p>
        </LLMMessage>
      )}
      {response?.message && <LLMMessage role="assistant" parts={response.message.parts} meta={response.stopReason} />}
    </>
  )
}
